/**
 * The rule that a saved removed recipe has a media-key entry, against a real PostgreSQL: the jobs written before the
 * rule are filled, a key that was there is kept, and the service role cannot save an id without its entry.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { DATABASE_ROLES, readMigrationManifest } from '@kitchensink/db-schema-guard';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ensureDatabaseExists, runMigrations } from '../../../src/lambdas/migrate/handler.js';
import { migrateThrough } from '../../support/migrateThrough.js';

const DATABASE = 'kitchensink_recipes_erasure_job_keys';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** The last migration before the rule. */
const BEFORE = '0113_public_version_recipe_validate.sql';
const RULE = 'erasure_jobs_removed_recipes_keyed_check';

const FIRST = '00000000-0000-4000-8000-0000000000a1';
const SECOND = '00000000-0000-4000-8000-0000000000a2';
const KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';

/** Each job written before the rule: the ids it saved and the map it saved. */
const JOBS = {
    idsWithNoMap: { ids: [FIRST, SECOND], keys: null },
    idsWithAMap: { ids: [FIRST], keys: { [FIRST]: KEY } },
    idsWithHalfAMap: { ids: [FIRST, SECOND], keys: { [SECOND]: KEY } },
    noIds: { ids: null, keys: null },
    emptyIds: { ids: [], keys: null },
} as const;

/** A job's owner: one owner for each job, as only one job of an owner may be in flight. */
const ownerOf = (name: string): string => `01JKEYSREQUIRED${name}`.toUpperCase().slice(0, 26);

/** A value for a `jsonb` column, with a JavaScript `null` as SQL NULL. Pure. */
const jsonb = (value: unknown): string | null => (value === null ? null : JSON.stringify(value));

describe('the rule that a saved removed recipe has a media-key entry', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    let app: pg.Pool;

    const mapOf = async (name: string): Promise<unknown> => {
        const { rows } = await pool.query<{ removed_media_keys: unknown }>(
            'SELECT removed_media_keys FROM account_erasure_jobs WHERE owner_id = $1',
            [ownerOf(name)],
        );

        return rows[0]?.removed_media_keys;
    };

    const insertJob = (database: pg.Pool, owner: string, ids: unknown, keys: unknown) =>
        database.query(
            `INSERT INTO account_erasure_jobs (owner_id, status, removed_recipe_ids, removed_media_keys)
             VALUES ($1, 'completed', $2::jsonb, $3::jsonb)`,
            [owner, jsonb(ids), jsonb(keys)],
        );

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

        await migrateThrough({ pool, database: DATABASE, last: BEFORE, expectedTables: ['account_erasure_jobs'] });

        for (const [name, job] of Object.entries(JOBS)) {
            await insertJob(pool, ownerOf(name), job.ids, job.keys);
        }

        await runMigrations({
            pool,
            migrationsDir: sourceMigrationsDir,
            expectManifestSha: readMigrationManifest(sourceMigrationsDir).sha,
            database: DATABASE,
        });
        app = poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.app, DATABASE));
    });

    afterAll(async () => {
        await app.end();
        await pool.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();
    });

    it.each([
        ['idsWithNoMap', { [FIRST]: null, [SECOND]: null }],
        ['idsWithAMap', { [FIRST]: KEY }],
        ['idsWithHalfAMap', { [FIRST]: null, [SECOND]: KEY }],
        ['noIds', null],
        ['emptyIds', null],
    ])('leaves the job %s with the map it should have', async (name, map) => {
        expect(await mapOf(name)).toEqual(map);
    });

    it.each([
        ['no map', null],
        ['an empty map', {}],
        ['a map that lacks one id', { [FIRST]: null }],
    ])('refuses the service role a job with saved ids and %s', async (_what, keys) => {
        await expect(insertJob(app, ownerOf('refused'), [FIRST, SECOND], keys)).rejects.toMatchObject({
            code: '23514',
            constraint: RULE,
        });
    });

    it('takes from the service role a job with an entry for each id', async () => {
        await expect(
            insertJob(app, ownerOf('complete'), [FIRST, SECOND], { [FIRST]: KEY, [SECOND]: null }),
        ).resolves.toMatchObject({ rowCount: 1 });
    });
});
