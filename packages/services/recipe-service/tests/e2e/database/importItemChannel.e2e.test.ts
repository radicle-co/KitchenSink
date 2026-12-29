/**
 * The import item's channel and public-version counters against a real PostgreSQL: items written before the columns
 * keep working, each new rule binds a new row before it is validated, and the channel of an item never changes.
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

const DATABASE = 'kitchensink_recipes_import_item_channel';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** The migration that adds the columns and rules; the file after it validates them. */
const EXPAND = '0109_import_item_channel.sql';

const CHECK_VIOLATION = '23514';
const RULES = [
    'recipe_import_items_channel_check',
    'recipe_import_items_job_needs_payment',
    'recipe_import_items_paste_at_zero',
    'recipe_import_items_public_attempts_check',
];
const CHANNEL_FIXED = 'recipe_import_items.channel never changes';
const USER = '01JIMPORTCHANNELE2E00001';
/** What an item written without naming the new columns reads. `bigint` arrives as a string. */
const DEFAULTS = {
    channel: 'bulk',
    public_attempts: 0,
    public_writer_calls: 0,
    public_writer_cost_micro_usd: '0',
};

type Columns = Record<string, unknown>;

describe('the import item channel over items that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    const stopDirs: string[] = [];
    let paidItem: string;
    let unpaidItem: string;

    /** Applies the migrations up to and including `last`, as the database stood after that file. */
    async function migrateThrough(last: string): Promise<void> {
        const migrationsDir = mkdtempSync(join(tmpdir(), 'importItemChannel-'));
        stopDirs.push(migrationsDir);

        for (const file of readdirSync(sourceMigrationsDir).filter(
            (name) => name.endsWith('.sql') && name.localeCompare(last) <= 0,
        )) {
            symlinkSync(join(sourceMigrationsDir, file), join(migrationsDir, file));
        }

        await applyMigrations({
            pool,
            migrationsDir,
            label: 'recipe',
            expectedTables: ['recipe_import_items'],
            expectManifestSha: readMigrationManifest(migrationsDir).sha,
            database: DATABASE,
            roles: DATABASE_ROLES.recipe,
            tablePolicy: NO_TABLE_POLICY,
        });
    }

    async function insert(table: string, columns: Columns): Promise<Record<string, unknown>> {
        const names = Object.keys(columns);
        const marks = names.map((_name, index) => `$${String(index + 1)}`);
        const { rows } = await pool.query<Record<string, unknown>>(
            `INSERT INTO ${table} (${names.join(', ')}) VALUES (${marks.join(', ')}) RETURNING *`,
            Object.values(columns),
        );

        return rows[0] ?? {};
    }

    /** A received item in an import of its own, naming only the columns today's code names unless `extra` says more. */
    async function insertItem(extra: Columns = {}): Promise<Record<string, unknown>> {
        const { id } = await insert('recipe_imports', {
            user_id: USER,
            expected_total: 5,
            match_mode: 'review',
            visibility: 'private',
        });

        return insert('recipe_import_items', { import_id: id, ordinal: 0, title: 'Soup', payload: '{}', ...extra });
    }

    /** What an item holding a parse job of its own names; `paid` says whether its unit was spent. */
    async function withJob(paid: boolean): Promise<Columns> {
        const { id } = await insert('recipe_parse_jobs', {
            owner_id: USER,
            status: 'running',
            expires_at: new Date(Date.now() + 86_400_000),
        });

        return { stage: 'parsing', parse_job_id: id, allowance_spent_at: paid ? new Date() : null };
    }

    const update = (importId: unknown, set: string, values: unknown[] = []) =>
        pool.query(`UPDATE recipe_import_items SET ${set} WHERE import_id = $1 RETURNING *`, [importId, ...values]);

    const itemOf = async (importId: string) =>
        (await pool.query<Columns>('SELECT * FROM recipe_import_items WHERE import_id = $1', [importId])).rows;

    const refusedBy = (promise: Promise<unknown>, constraint: string) =>
        expect(promise).rejects.toMatchObject({ code: CHECK_VIOLATION, constraint });

    const validated = async () => {
        const { rows } = await pool.query<{ conname: string; convalidated: boolean }>(
            `SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1) ORDER BY conname`,
            [RULES],
        );

        return rows.map((row) => [row.conname, row.convalidated]);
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

        await migrateThrough('0108_recipe_photo_large_key_validate.sql');

        paidItem = String((await insertItem(await withJob(true))).import_id);
        unpaidItem = String((await insertItem()).import_id);
    });

    afterAll(async () => {
        for (const dir of stopDirs) {
            rmSync(dir, { recursive: true, force: true });
        }

        await pool.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();
    });

    describe('after the first file, before the second', () => {
        beforeAll(async () => {
            await migrateThrough(EXPAND);
        });

        it('reads each item written before as a bulk item with nothing counted', async () => {
            expect([...(await itemOf(paidItem)), ...(await itemOf(unpaidItem))]).toMatchObject([DEFAULTS, DEFAULTS]);
        });

        it('lets an item written before take an update', async () => {
            await expect(update(paidItem, "title = 'Stew'")).resolves.toMatchObject({ rowCount: 1 });
        });

        it('takes an insert that names none of the new columns', async () => {
            expect(await insertItem()).toMatchObject(DEFAULTS);
        });

        it('has not yet validated the rules', async () => {
            expect(await validated()).toEqual(RULES.map((name) => [name, false]));
        });

        it.each([
            ['recipe_import_items_channel_check', { channel: 'link' }],
            ['recipe_import_items_paste_at_zero', { channel: 'paste', ordinal: 1 }],
            ['recipe_import_items_public_attempts_check', { public_attempts: 4 }],
        ])('already binds a new row by %s', async (constraint, extra) => {
            await refusedBy(insertItem(extra), constraint);
        });

        it('already binds a new row by recipe_import_items_job_needs_payment', async () => {
            await refusedBy(insertItem(await withJob(false)), 'recipe_import_items_job_needs_payment');
        });
    });

    describe('after both files', () => {
        beforeAll(async () => {
            await runMigrations({
                pool,
                migrationsDir: sourceMigrationsDir,
                expectManifestSha: readMigrationManifest(sourceMigrationsDir).sha,
                database: DATABASE,
            });
        });

        it('has validated the rules', async () => {
            expect(await validated()).toEqual(RULES.map((name) => [name, true]));
        });

        it('takes a pasted item at place 0 and refuses one at place 1', async () => {
            await expect(insertItem({ channel: 'paste' })).resolves.toMatchObject({ channel: 'paste' });
            await refusedBy(insertItem({ channel: 'paste', ordinal: 1 }), 'recipe_import_items_paste_at_zero');
        });

        it('refuses a channel outside the list', async () => {
            await refusedBy(insertItem({ channel: 'link' }), 'recipe_import_items_channel_check');
        });

        it.each([
            ['bulk', 'paste'],
            ['paste', 'bulk'],
        ])('refuses to change an item from %s to %s', async (from, to) => {
            const { import_id: importId } = await insertItem({ channel: from, ...(await withJob(true)) });

            await expect(update(importId, 'channel = $2', [to])).rejects.toMatchObject({
                code: CHECK_VIOLATION,
                message: CHANNEL_FIXED,
            });
        });

        it('lets an update write the channel an item already has', async () => {
            const { import_id: importId } = await insertItem({ channel: 'paste' });

            await expect(update(importId, "channel = 'paste'")).resolves.toMatchObject({ rowCount: 1 });
        });

        it('takes a parse job on a pasted item that has not paid', async () => {
            const item = await insertItem({ channel: 'paste', ...(await withJob(false)) });

            expect(item).toMatchObject({ allowance_spent_at: null });
            await expect(update(item.import_id, "stage = 'matched', matched_at = now()")).resolves.toMatchObject({
                rowCount: 1,
            });
        });

        it('refuses a parse job on a bulk item that has not paid, at the insert', async () => {
            await refusedBy(insertItem(await withJob(false)), 'recipe_import_items_job_needs_payment');
        });

        it('refuses a parse job on a bulk item that has not paid, at an update', async () => {
            const { import_id: importId } = await insertItem();
            const { parse_job_id: jobId } = await withJob(false);

            await refusedBy(update(importId, 'parse_job_id = $2', [jobId]), 'recipe_import_items_job_needs_payment');
        });

        it.each(['bulk', 'paste'])('takes a paid %s item with a parse job', async (channel) => {
            await expect(insertItem({ channel, ...(await withJob(true)) })).resolves.toMatchObject({ channel });
        });

        it.each([0, 3])('counts %i attempts', async (attempts) => {
            await expect(insertItem({ public_attempts: attempts })).resolves.toMatchObject({
                public_attempts: attempts,
            });
        });

        it.each([-1, 4])('refuses %i attempts', async (attempts) => {
            await refusedBy(insertItem({ public_attempts: attempts }), 'recipe_import_items_public_attempts_check');
        });
    });
});
