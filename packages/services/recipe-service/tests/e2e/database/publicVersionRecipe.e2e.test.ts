/**
 * The recipe's columns for a public version against a real PostgreSQL: recipes written before the columns keep their
 * answers from the read rule, each new rule binds a new row before it is validated, and one page has one public version.
 *
 * Each refusal row breaks one rule only and asserts that rule's name.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { DATABASE_ROLES, NO_TABLE_POLICY, applyMigrations, readMigrationManifest } from '@kitchensink/db-schema-guard';
import { PRIVATE_ONLY_SOURCE_KEYS } from '@kitchensink/recipe-core';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ensureDatabaseExists, runMigrations } from '../../../src/lambdas/migrate/handler.js';
import { insertRow } from '../../support/insertRow.js';
import { insertSourceRecord, type SourceRecordRow } from '../../support/insertSourceRecord.js';

const DATABASE = 'kitchensink_recipes_public_version_recipe';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** The last file before this change, and the one that adds the columns and rules; the file after it validates them. */
const BEFORE = '0111_public_version_tables.sql';
const EXPAND = '0112_public_version_recipe.sql';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const PAGE_INDEX = 'recipes_public_version_page_key_idx';
const USER = '01JPUBLICVERSIONRECIPE0001';
const KEYS = JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS);
const RULES = [
    'recipes_commise_written_not_clone',
    'recipes_engine_version_public_version',
    'recipes_page_key_only_public_version',
    'recipes_public_attempts_check',
    'recipes_public_credit_iff_record',
    'recipes_public_credit_value',
    'recipes_public_version_has_page_key',
    'recipes_public_version_has_record',
    'recipes_record_origins',
    'recipes_source_record_id_fkey',
    'recipes_source_record_page_fkey',
    'recipes_wording_hold_public_version',
];
/** What a recipe written without naming the new columns reads. */
const DEFAULTS = {
    source_record_id: null,
    source_page_key: null,
    public_credit: null,
    engine_version: null,
    public_attempts: 0,
    wording_hold: false,
};

type Columns = Record<string, unknown>;

interface RecipeRow {
    readonly id: string;
}

/** The origins the service can write before this change, one for each way a recipe is held, and whether it is held. */
const SEEDED: readonly (readonly [name: string, columns: Columns, evidence: Columns | null, held: boolean])[] = [
    ['unstated', { origin: 'unstated' }, null, false],
    ['own', { origin: 'own' }, null, false],
    ['publicDomain', { origin: 'publicDomain' }, null, false],
    [
        'webPage',
        { origin: 'webPage', source_url: 'https://example.com/r' },
        {
            capture: 'staffCorrection',
            source_kind: 'public_web',
            source_url: 'https://example.com/r',
            source_key: 'example.com/r',
            source_domain: 'example.com',
        },
        true,
    ],
    ['paidSite', { origin: 'paidSite' }, { capture: 'staffCorrection', source_kind: 'paid_site', citation: 'P' }, true],
    [
        'book, held by its label',
        { origin: 'book' },
        { capture: 'staffCorrection', source_kind: 'book', citation: 'B' },
        true,
    ],
    ['person, held as from a person', { origin: 'person' }, null, true],
    ['a correction hold', { origin: 'unstated', source_correction_hold: true }, null, true],
    ['cook evidence', { origin: 'unstated' }, { capture: 'editorCitation', source_kind: 'book', citation: 'B' }, true],
];

describe('the recipe columns for a public version over recipes that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    let record: SourceRecordRow;
    let ownRecipe: string;
    const stopDirs: string[] = [];
    const seeded: string[] = [];

    /** Applies the migrations up to and including `last`, as the database stood after that file. */
    async function migrateThrough(last: string): Promise<void> {
        const migrationsDir = mkdtempSync(join(tmpdir(), 'publicVersionRecipe-'));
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
            expectedTables: ['recipes'],
            expectManifestSha: readMigrationManifest(migrationsDir).sha,
            database: DATABASE,
            roles: DATABASE_ROLES.recipe,
            tablePolicy: NO_TABLE_POLICY,
        });
    }

    /** One recipe naming only `columns`, with its evidence in the same transaction. */
    async function insertRecipe(columns: Columns = {}, evidence: Columns | null = null): Promise<RecipeRow> {
        const client = await pool.connect();

        try {
            await client.query('BEGIN');
            const recipe = await insertRow<RecipeRow>(client, 'recipes', {
                owner_id: USER,
                title: 'Soup',
                description: '',
                prep_time_minutes: 1,
                cook_time_minutes: 1,
                total_time_minutes: 2,
                servings: 4,
                visibility: 'private',
                status: 'draft',
                ...columns,
            });

            if (evidence !== null) {
                await insertRow(client, 'recipe_source_evidence', { recipe_id: recipe.id, ...evidence });
            }

            await client.query('COMMIT');

            return recipe;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    const publicVersion = (of: SourceRecordRow, extra: Columns = {}): Columns => ({
        origin: 'commiseWritten',
        source_record_id: of.id,
        source_page_key: of.page_key,
        public_credit: 'free',
        ...extra,
    });

    const copyOf = (of: SourceRecordRow, extra: Columns = {}): Columns => ({
        origin: 'unstated',
        source_record_id: of.id,
        public_credit: 'free',
        ...extra,
    });

    async function heldOf(id: string): Promise<boolean | undefined> {
        const { rows } = await pool.query<{ held: boolean }>(
            'SELECT recipe_held_from_readers(r, $2::jsonb) AS held FROM recipes r WHERE r.id = $1',
            [id, KEYS],
        );

        return rows.at(0)?.held;
    }

    async function validated(): Promise<[string, boolean][]> {
        const { rows } = await pool.query<{ conname: string; convalidated: boolean }>(
            'SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1) ORDER BY conname',
            [RULES],
        );

        return rows.map((row) => [row.conname, row.convalidated]);
    }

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
        await migrateThrough(BEFORE);

        for (const [, columns, evidence] of SEEDED) {
            seeded.push((await insertRecipe(columns, evidence)).id);
        }
    });

    afterAll(async () => {
        await pool.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();

        for (const dir of stopDirs) {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    const answers = (): Promise<(boolean | undefined)[]> => Promise.all(seeded.map((id) => heldOf(id)));
    const expectedAnswers = SEEDED.map(([, , , held]) => held);

    it('answers each recipe as the read rule does before the change', async () => {
        await expect(answers()).resolves.toEqual(expectedAnswers);
    });

    describe('after the first file, before the second', () => {
        beforeAll(async () => {
            await migrateThrough(EXPAND);
            record = await insertSourceRecord(pool);
            ownRecipe = (await insertRecipe()).id;
        });

        it('keeps each recipe, with the new columns at their defaults and the same answer', async () => {
            const { rows } = await pool.query('SELECT * FROM recipes WHERE id = ANY($1::uuid[])', [seeded]);

            expect(rows).toHaveLength(SEEDED.length);
            expect(rows).toEqual(rows.map(() => expect.objectContaining(DEFAULTS) as unknown));
            await expect(answers()).resolves.toEqual(expectedAnswers);
        });

        it('takes an insert that names none of the new columns', async () => {
            expect(await insertRecipe()).toMatchObject(DEFAULTS);
        });

        it('has not yet validated the rules', async () => {
            await expect(validated()).resolves.toEqual(RULES.map((name) => [name, false]));
        });

        it.each<[string, string, string, () => Columns]>([
            [
                'a public version with no record',
                CHECK_VIOLATION,
                'recipes_public_version_has_record',
                () => publicVersion(record, { source_record_id: null, public_credit: null }),
            ],
            [
                'a public version with no page key',
                CHECK_VIOLATION,
                'recipes_public_version_has_page_key',
                () => publicVersion(record, { source_page_key: null }),
            ],
            [
                'a copy with a page key',
                CHECK_VIOLATION,
                'recipes_page_key_only_public_version',
                () => copyOf(record, { source_page_key: record.page_key }),
            ],
            [
                "a cook's own recipe with a record",
                CHECK_VIOLATION,
                'recipes_record_origins',
                () => copyOf(record, { origin: 'own' }),
            ],
            [
                'a public version that is a clone',
                CHECK_VIOLATION,
                'recipes_commise_written_not_clone',
                () => publicVersion(record, { cloned_from_id: ownRecipe }),
            ],
            [
                'a copy with the wording hold',
                CHECK_VIOLATION,
                'recipes_wording_hold_public_version',
                () => copyOf(record, { wording_hold: true }),
            ],
            [
                'a copy with an engine version',
                CHECK_VIOLATION,
                'recipes_engine_version_public_version',
                () => copyOf(record, { engine_version: 'model#abc' }),
            ],
            [
                'the credit gift',
                CHECK_VIOLATION,
                'recipes_public_credit_value',
                () => publicVersion(record, { public_credit: 'gift' }),
            ],
            [
                'a credit with no record',
                CHECK_VIOLATION,
                'recipes_public_credit_iff_record',
                () => ({ public_credit: 'free' }),
            ],
            [
                'a copy with a record and no credit',
                CHECK_VIOLATION,
                'recipes_public_credit_iff_record',
                () => copyOf(record, { public_credit: null }),
            ],
            ['-1 attempts', CHECK_VIOLATION, 'recipes_public_attempts_check', () => ({ public_attempts: -1 })],
            ['4 attempts', CHECK_VIOLATION, 'recipes_public_attempts_check', () => ({ public_attempts: 4 })],
            [
                'a copy with an unknown record',
                FOREIGN_KEY_VIOLATION,
                'recipes_source_record_id_fkey',
                () => copyOf(record, { source_record_id: randomUUID() }),
            ],
            [
                "a public version whose page key is another spelling of its record's",
                FOREIGN_KEY_VIOLATION,
                'recipes_source_record_page_fkey',
                () => publicVersion(record, { source_page_key: `${record.page_key}/` }),
            ],
        ])('already refuses %s', async (_name, code, constraint, columns) => {
            await expect(insertRecipe(columns())).rejects.toMatchObject({ code, constraint });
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

        it('has validated the rules and keeps each answer', async () => {
            await expect(validated()).resolves.toEqual(RULES.map((name) => [name, true]));
            await expect(answers()).resolves.toEqual(expectedAnswers);
        });

        it("accepts a cook's copy, with its record and no page key", async () => {
            await expect(insertRecipe(copyOf(record))).resolves.toMatchObject({ source_page_key: null });
        });

        it('keeps the engine version of a public version', async () => {
            const page = await insertSourceRecord(pool);
            const written = insertRecipe(publicVersion(page, { engine_version: 'model#abc' }));

            await expect(written).resolves.toMatchObject({ engine_version: 'model#abc' });
        });

        it.each([0, 3])('counts %i attempts', async (attempts) => {
            await expect(insertRecipe({ public_attempts: attempts })).resolves.toMatchObject({
                public_attempts: attempts,
            });
        });

        it.each([
            ['made private', "visibility = 'private'"],
            ['held by a staff correction', 'source_correction_hold = true'],
            ['held for its wording', 'wording_hold = true'],
        ])('keeps the page of a public version that is %s', async (_name, change) => {
            const page = await insertSourceRecord(pool);
            const first = await insertRecipe(publicVersion(page, { visibility: 'public' }));
            await pool.query(`UPDATE recipes SET ${change} WHERE id = $1`, [first.id]);

            await expect(insertRecipe(publicVersion(page))).rejects.toMatchObject({
                code: UNIQUE_VIOLATION,
                constraint: PAGE_INDEX,
            });
        });

        it.each([
            ['in the app', 'UPDATE recipes SET deleted_at = now() WHERE id = $1'],
            ['from the database', 'DELETE FROM recipes WHERE id = $1'],
        ])('frees the page of a public version deleted %s, and keeps the record', async (_name, statement) => {
            const page = await insertSourceRecord(pool);
            const first = await insertRecipe(publicVersion(page));
            await pool.query(statement, [first.id]);

            await expect(insertRecipe(publicVersion(page))).resolves.toMatchObject({
                source_page_key: page.page_key,
            });
            const { rows } = await pool.query('SELECT 1 FROM recipe_source_records WHERE id = $1', [page.id]);
            expect(rows).toHaveLength(1);
        });

        it('keys a page on its public versions that are not deleted', async () => {
            const { rows } = await pool.query<{ indexdef: string }>(
                'SELECT indexdef FROM pg_indexes WHERE indexname = $1',
                [PAGE_INDEX],
            );

            expect(rows.map((row) => row.indexdef)).toEqual([
                `CREATE UNIQUE INDEX ${PAGE_INDEX} ON public.recipes USING btree (source_page_key) ` +
                    'WHERE ((source_page_key IS NOT NULL) AND (deleted_at IS NULL))',
            ]);
        });
    });
});
