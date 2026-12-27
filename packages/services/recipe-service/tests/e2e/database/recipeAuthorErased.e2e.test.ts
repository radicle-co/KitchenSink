/**
 * Migration 0104 (the erasure marker, `recipes.author_erased`) applied OVER A DATABASE THAT ALREADY HOLDS RECIPES, asserted
 * against a real PostgreSQL: every existing row reads false, and the CHECK refuses a marked row that still names its author.
 */
import { mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { DATABASE_ROLES, NO_TABLE_POLICY, applyMigrations, readMigrationManifest } from '@kitchensink/db-schema-guard';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ensureDatabaseExists, runMigrations } from '../../../src/lambdas/migrate/handler.js';

const DATABASE = 'kitchensink_recipes_author_erased';
const CONSTRAINT = 'recipes_author_erased_is_anonymous';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** 32 lower-case hex characters, the tail of an erased cook's owner token. */
const HEX = '0123456789abcdef0123456789abcdef';
const ERASED_OWNER = `erased_${HEX}`;

/** A recipe as a writer that does not know the new column inserts it. */
const OLD_INSERT = `INSERT INTO recipes (owner_id, author_handle, author_username, title, description, prep_time_minutes,
                                         cook_time_minutes, total_time_minutes, servings, visibility, status)
                    VALUES ($1, $2, $3, 'A recipe', '', 1, 1, 2, 4, 'private', 'draft')
                    RETURNING id`;

const MARKED_INSERT = `INSERT INTO recipes (owner_id, author_handle, author_username, title, description, prep_time_minutes,
                                            cook_time_minutes, total_time_minutes, servings, visibility, status, author_erased)
                       VALUES ($1, $2, $3, 'A recipe', '', 1, 1, 2, 4, 'private', 'draft', true)
                       RETURNING author_erased`;

describe('migration 0104 over recipes that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    let beforeDir: string;
    const seeded: string[] = [];

    const insertOld = async (owner: string, handle: string | null, username: string | null): Promise<string> => {
        const { rows } = await pool.query<{ id: string }>(OLD_INSERT, [owner, handle, username]);

        return rows[0].id;
    };

    const authorErasedOf = async (ids: readonly string[]): Promise<boolean[]> => {
        const { rows } = await pool.query<{ author_erased: boolean }>(
            'SELECT author_erased FROM recipes WHERE id = ANY($1)',
            [ids],
        );

        return rows.map((row) => row.author_erased);
    };

    beforeAll(async () => {
        provisioned = await provisionRdsLikeDatabase({
            roles: DATABASE_ROLES.recipe,
            database: DATABASE,
            createDatabase: false,
        });
        master = new pg.Pool({ connectionString: provisioned.masterUrl, max: 1 });
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        maintenancePool = new pg.Pool({ connectionString: provisioned.migratorMaintenanceUrl, max: 1 });
        await ensureDatabaseExists({ maintenancePool, databaseName: DATABASE });
        pool = poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.migrator, DATABASE));

        // The database as it stood before this migration.
        beforeDir = mkdtempSync(join(tmpdir(), 'recipeAuthorErased-'));

        for (const file of readdirSync(sourceMigrationsDir).filter((name) => name.endsWith('.sql') && name < '0104')) {
            symlinkSync(join(sourceMigrationsDir, file), join(beforeDir, file));
        }

        await applyMigrations({
            pool,
            migrationsDir: beforeDir,
            label: 'recipe',
            expectedTables: ['recipes'],
            expectManifestSha: readMigrationManifest(beforeDir).sha,
            database: DATABASE,
            roles: DATABASE_ROLES.recipe,
            tablePolicy: NO_TABLE_POLICY,
        });

        seeded.push(await insertOld('01J000000000000000000FREE0', 'Chef Anna', 'chef_anna'));
        seeded.push(await insertOld('01J000000000000000000FREE1', null, null));
        seeded.push(await insertOld(ERASED_OWNER, null, null));

        await runMigrations({
            pool,
            migrationsDir: sourceMigrationsDir,
            expectManifestSha: readMigrationManifest(sourceMigrationsDir).sha,
            database: DATABASE,
        });
    });

    afterAll(async () => {
        rmSync(beforeDir, { recursive: true, force: true });
        await pool.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();
    });

    it('reads false on every recipe that was there, and on one the old column list inserts', async () => {
        const added = await insertOld('01J000000000000000000FREE2', 'Chef Bo', 'chef_bo');

        expect(await authorErasedOf([...seeded, added])).toEqual([false, false, false, false]);
    });

    it('accepts a marked recipe owned by an erasure token with neither name', async () => {
        const { rows } = await pool.query(MARKED_INSERT, [ERASED_OWNER, null, null]);

        expect(rows).toEqual([{ author_erased: true }]);
    });

    it.each([
        ['a real owner id', '01J000000000000000000FREE0', null, null],
        ['an author handle', ERASED_OWNER, 'Chef Anna', null],
        ['an author username', ERASED_OWNER, null, 'chef_anna'],
        ['an owner with no underscore', `erasedX${HEX}`, null, null],
        ['31 hex characters', `erased_${HEX.slice(1)}`, null, null],
        ['33 hex characters', `erased_${HEX}0`, null, null],
        ['an upper-case hex letter', `erased_${HEX.slice(0, -1)}F`, null, null],
        ['a trailing line break', `${ERASED_OWNER}\n`, null, null],
    ])('refuses a marked recipe with %s', async (_label, owner, handle, username) => {
        await expect(pool.query(MARKED_INSERT, [owner, handle, username])).rejects.toMatchObject({
            constraint: CONSTRAINT,
        });
    });
});
