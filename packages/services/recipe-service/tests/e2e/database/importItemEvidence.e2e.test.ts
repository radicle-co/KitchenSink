/**
 * The page's facts and the statement's wording on an import item, against a real PostgreSQL: items written before the
 * columns keep working, and each new rule binds a new row before it is validated.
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
import { insertRow } from '../../support/insertRow.js';

const DATABASE = 'kitchensink_recipes_import_item_evidence';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** The last file before the one that adds the columns, and the one that adds them. */
const BEFORE = '0113_public_version_recipe_validate.sql';
const EXPAND = '0115_import_item_evidence.sql';

const CHECK_VIOLATION = '23514';
const RULES = [
    'recipe_import_items_evidence_paste',
    'recipe_import_items_statement_wording_pair',
    'recipe_import_items_statement_wording_stated',
];
const USER = '01JIMPORTEVIDENCEE2E0001';
const NOTHING = { evidence: null, statement_wording_version: null, statement_wording_locale: null };
const FACTS = { pasteDigest: 'a'.repeat(64) };

describe('the import item evidence over items that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    let statedItem: string;
    let savedItem: string;

    /** An item in an import of its own: a received paste with a stated recipe, unless `extra` says more. */
    async function insertItem(extra: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
        const { id } = await insertRow(pool, 'recipe_imports', {
            user_id: USER,
            expected_total: 1,
            match_mode: 'review',
            visibility: 'private',
        });

        return insertRow(pool, 'recipe_import_items', {
            import_id: id,
            ordinal: 0,
            title: 'Soup',
            payload: '{}',
            ...extra,
        });
    }

    const paste = (extra: Record<string, unknown> = {}) => insertItem({ channel: 'paste', ...extra });
    const saved = { payload: null, stage: 'saved', saved_at: new Date(), matched_at: new Date() };
    const stated = { statement_kind: 'authored' };
    const wording = { statement_wording_version: 'authored.v1', statement_wording_locale: 'en' };

    const itemOf = async (importId: string) =>
        (
            await pool.query<Record<string, unknown>>('SELECT * FROM recipe_import_items WHERE import_id = $1', [
                importId,
            ])
        ).rows;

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

        await migrateThrough({ pool, database: DATABASE, last: BEFORE, expectedTables: ['recipe_import_items'] });

        statedItem = String((await insertItem(stated)).import_id);
        savedItem = String((await insertItem({ ...stated, ...saved })).import_id);
    });

    afterAll(async () => {
        await pool.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();
    });

    describe('after the first file, before the second', () => {
        beforeAll(async () => {
            await migrateThrough({ pool, database: DATABASE, last: EXPAND, expectedTables: ['recipe_import_items'] });
        });

        it('reads each item written before with no evidence and no wording', async () => {
            expect([...(await itemOf(statedItem)), ...(await itemOf(savedItem))]).toMatchObject([NOTHING, NOTHING]);
        });

        it('takes an insert that names none of the new columns', async () => {
            expect(await insertItem()).toMatchObject(NOTHING);
        });

        it('has not yet validated the rules', async () => {
            expect(await validated()).toEqual(RULES.map((name) => [name, false]));
        });

        it('already binds a new row by recipe_import_items_evidence_paste', async () => {
            await refusedBy(insertItem({ evidence: FACTS }), 'recipe_import_items_evidence_paste');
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

        it('takes evidence on a pasted item that holds its recipe', async () => {
            await expect(paste({ evidence: FACTS })).resolves.toMatchObject({ evidence: FACTS });
        });

        it.each([
            ['a bulk item', () => insertItem({ evidence: FACTS })],
            ['a pasted item whose recipe is gone', () => paste({ ...stated, ...saved, evidence: FACTS })],
        ])('refuses evidence on %s', async (_name, insert) => {
            await refusedBy(insert(), 'recipe_import_items_evidence_paste');
        });

        it('takes a wording beside a statement', async () => {
            await expect(insertItem({ ...stated, ...wording })).resolves.toMatchObject(wording);
        });

        it.each([{ statement_wording_version: 'authored.v1' }, { statement_wording_locale: 'en' }])(
            'refuses half a wording: %o',
            async (half) => {
                await refusedBy(insertItem({ ...stated, ...half }), 'recipe_import_items_statement_wording_pair');
            },
        );

        it('refuses a wording without a statement', async () => {
            await refusedBy(insertItem(wording), 'recipe_import_items_statement_wording_stated');
        });
    });
});
