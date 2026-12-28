/**
 * `recipe_photos.large_key` (migrations 0107 and 0108) against a real PostgreSQL: a row written before the column
 * stays as it was, the rule "a large copy has a small one beside it" is validated, and the database holds it.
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

const DATABASE = 'kitchensink_recipes_photo_large_key';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

const INSERT_PHOTO = `
    INSERT INTO recipe_photos (recipe_id, s3_key, content_type) VALUES ($1, $2, 'image/png') RETURNING id`;

describe('the large copy column over photos that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    let beforeDir: string;
    let recipeId: string;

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

        // The database as it stood before the column.
        beforeDir = mkdtempSync(join(tmpdir(), 'photoLargeKey-'));

        for (const file of readdirSync(sourceMigrationsDir).filter((name) => name.endsWith('.sql') && name < '0107')) {
            symlinkSync(join(sourceMigrationsDir, file), join(beforeDir, file));
        }

        await applyMigrations({
            pool,
            migrationsDir: beforeDir,
            label: 'recipe',
            expectedTables: ['recipe_photos'],
            expectManifestSha: readMigrationManifest(beforeDir).sha,
            database: DATABASE,
            roles: DATABASE_ROLES.recipe,
            tablePolicy: NO_TABLE_POLICY,
        });

        const { rows } = await pool.query<{ id: string }>(`
            INSERT INTO recipes (owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                 total_time_minutes, servings, visibility, status)
            VALUES ('01J000000000000000000PHOTO', 'A recipe', '', 1, 1, 2, 4, 'private', 'published')
            RETURNING id`);
        recipeId = rows[0]!.id;
        await pool.query(INSERT_PHOTO, [recipeId, 'old-photo']);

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

    it('keeps a row that has neither copy', async () => {
        const { rows } = await pool.query('SELECT s3_key, thumbnail_key, large_key FROM recipe_photos');

        expect(rows).toEqual([{ s3_key: 'old-photo', thumbnail_key: null, large_key: null }]);
    });

    it('has validated the rule', async () => {
        const { rows } = await pool.query(
            `SELECT convalidated FROM pg_constraint WHERE conname = 'recipe_photos_large_needs_small'`,
        );

        expect(rows).toEqual([{ convalidated: true }]);
    });

    it('refuses a large copy without a small one', async () => {
        await expect(
            pool.query(
                `INSERT INTO recipe_photos (recipe_id, s3_key, content_type, large_key) VALUES ($1, 'new', 'image/png', 'new.large.jpg')`,
                [recipeId],
            ),
        ).rejects.toThrow('recipe_photos_large_needs_small');
    });
});
