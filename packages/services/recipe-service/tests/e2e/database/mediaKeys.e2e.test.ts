/**
 * The media keys (migrations 0105 and 0106) against a real PostgreSQL: every recipe and every cook with a recipe has
 * its own random version 4 key, filled for the rows that already exist and made by the database for new ones.
 */
import { mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { DATABASE_ROLES, NO_TABLE_POLICY, applyMigrations, readMigrationManifest } from '@kitchensink/db-schema-guard';
import { parseMediaKey } from '@kitchensink/recipe-core';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ensureDatabaseExists, runMigrations } from '../../../src/lambdas/migrate/handler.js';
import { recipeDb } from '../../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const roleDb = recipeDb();
const DATABASE = 'kitchensink_recipes_media_keys';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

const COOK_A = '01J0000000000000000MEDIAKA';
const COOK_B = '01J0000000000000000MEDIAKB';
const CLONER = '01J0000000000000000MEDIAKC';

/** A recipe as the service writes it today: no `media_key` named. */
const INSERT_RECIPE = `
    INSERT INTO recipes (owner_id, title, description, prep_time_minutes, cook_time_minutes, total_time_minutes,
                         servings, visibility, status)
    VALUES ($1, 'A recipe', '', 1, 1, 2, 4, 'public', 'published')
    RETURNING id`;

describe('the media keys over recipes that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    let beforeDir: string;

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

        // The database as it stood before the media keys.
        beforeDir = mkdtempSync(join(tmpdir(), 'mediaKeys-'));

        for (const file of readdirSync(sourceMigrationsDir).filter((name) => name.endsWith('.sql') && name < '0105')) {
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

        for (const owner of [COOK_A, COOK_A, COOK_B]) {
            await pool.query(INSERT_RECIPE, [owner]);
        }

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

    it('gives each recipe its own version 4 key and each cook one row', async () => {
        const recipeKeys = await pool.query<{ media_key: string }>('SELECT media_key FROM recipes');
        const owners = await pool.query<{ owner_id: string; media_key: string }>(
            'SELECT owner_id, media_key FROM owner_media_keys ORDER BY owner_id',
        );

        expect(new Set(recipeKeys.rows.map((row) => parseMediaKey(row.media_key))).size).toBe(3);
        expect(owners.rows.map((row) => row.owner_id)).toEqual([COOK_A, COOK_B]);
        expect(new Set(owners.rows.map((row) => parseMediaKey(row.media_key))).size).toBe(2);
    });
});

describe('the media keys of new recipes, as the service role', () => {
    let booted: BootedRecipeApp;
    let pool: pg.Pool;

    const owners = [COOK_A, COOK_B, CLONER];

    const insertRecipe = async (owner: string): Promise<string> => {
        const { rows } = await pool.query<{ id: string }>(INSERT_RECIPE, [owner]);

        return rows[0].id;
    };

    const ownerKeys = async (owner: string): Promise<string[]> => {
        const { rows } = await pool.query<{ media_key: string }>(
            'SELECT media_key FROM owner_media_keys WHERE owner_id = $1',
            [owner],
        );

        return rows.map((row) => row.media_key);
    };

    const recipeKey = async (id: string): Promise<string> => {
        const { rows } = await pool.query<{ media_key: string }>('SELECT media_key FROM recipes WHERE id = $1', [id]);

        return rows[0].media_key;
    };

    beforeAll(async () => {
        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: CLONER });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 3 });
    });

    afterAll(async () => {
        await pool.query('DELETE FROM recipes WHERE owner_id = ANY($1)', [owners]);
        await pool.query('DELETE FROM owner_media_keys WHERE owner_id = ANY($1)', [owners]);
        await pool.end();
        await booted?.close();
    });

    it("makes the cook's row with the first recipe and leaves it alone on the second", async () => {
        await insertRecipe(COOK_A);
        const first = await ownerKeys(COOK_A);
        await insertRecipe(COOK_A);

        expect(first).toHaveLength(1);
        expect(await ownerKeys(COOK_A)).toEqual(first);
    });

    it('lets two first recipes of one cook, both open, commit with one row', async () => {
        const one = await pool.connect();
        const two = await pool.connect();

        try {
            const { rows } = await two.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
            await one.query('BEGIN');
            await two.query('BEGIN');
            await one.query(INSERT_RECIPE, [COOK_B]);
            const second = two.query(INSERT_RECIPE, [COOK_B]);

            await expect
                .poll(async () => {
                    const blocked = await pool.query<{ blocked: boolean }>(
                        'SELECT cardinality(pg_blocking_pids($1)) > 0 AS blocked',
                        [rows[0].pid],
                    );

                    return blocked.rows[0].blocked;
                })
                .toBe(true);
            await one.query('COMMIT');
            await second;
            await two.query('COMMIT');
        } finally {
            one.release();
            two.release();
        }

        expect(await ownerKeys(COOK_B)).toHaveLength(1);
    });

    it('gives a copy saved through the service a key of its own', async () => {
        const sourceId = await insertRecipe(COOK_A);

        const response = await fetch(`${booted.baseUrl}/api/v1/recipes/${sourceId}/clone`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
        });
        const copy = (await response.json()) as { id: string };

        expect(response.status).toBe(201);
        expect(await recipeKey(copy.id)).not.toBe(await recipeKey(sourceId));
    });

    it('refuses a second recipe with a key that exists already', async () => {
        const id = await insertRecipe(COOK_A);
        const key = await recipeKey(id);

        await expect(
            pool.query('UPDATE recipes SET media_key = $1 WHERE id = $2', [key, await insertRecipe(COOK_A)]),
        ).rejects.toMatchObject({ code: '23505' });
    });

    it('holds exactly an owner id and a key', async () => {
        const { rows } = await pool.query<{ column_name: string }>(
            `SELECT column_name FROM information_schema.columns WHERE table_name = 'owner_media_keys'
             ORDER BY column_name`,
        );

        expect(rows.map((row) => row.column_name)).toEqual(['media_key', 'owner_id']);
    });

    it('refuses an erasure job whose media keys are not an object', async () => {
        await expect(
            roleDb.asOwner((client) =>
                client.query(
                    `INSERT INTO account_erasure_jobs (owner_id, removed_media_keys) VALUES ($1, '[]'::jsonb)`,
                    [COOK_A],
                ),
            ),
        ).rejects.toMatchObject({ constraint: 'erasure_jobs_removed_media_keys_check' });
    });
});
