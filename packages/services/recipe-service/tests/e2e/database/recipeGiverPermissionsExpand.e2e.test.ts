/**
 * Migrations 0122 and 0123 over recipes that already exist, against a real PostgreSQL: every row and every answer of the read
 * rule stays as it was, and a migration that cannot take its lock on `recipes` leaves nothing behind.
 */
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';

import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import { PRIVATE_ONLY_SOURCE_KEYS } from '@kitchensink/recipe-core';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ensureDatabaseExists } from '../../../src/lambdas/migrate/handler.js';
import { insertRow } from '../../support/insertRow.js';
import { migrateThrough } from '../../support/migrateThrough.js';

const DATABASE = 'kitchensink_recipes_giver_permission';
const files = readdirSync(join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));
const EXPAND = '0122_recipe_giver_permissions.sql';
const VALIDATE = '0123_recipe_giver_permissions_validate.sql';
/** Whatever stands just before this change, so that a file that lands in between changes nothing here. */
const BEFORE = files[files.indexOf(EXPAND) - 1];
const USER = '01JGIVERPERMISSIONEXPAND01';
const KEYS = JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS);

type Columns = Record<string, unknown>;

interface Seed {
    readonly name: string;
    readonly columns: Columns;
    readonly attested?: boolean;
    readonly evidence?: Columns;
    readonly held: boolean;
}

const SEEDS: readonly Seed[] = [
    { name: 'unstated', columns: {}, held: false },
    { name: 'own', columns: { origin: 'own' }, held: false },
    { name: 'public domain', columns: { origin: 'publicDomain' }, held: false },
    { name: 'stated from a person', columns: { statement_kind: 'fromPerson' }, attested: true, held: true },
    { name: 'from a person, by a past attestation only', columns: {}, attested: true, held: true },
    { name: 'a correction hold', columns: { source_correction_hold: true }, held: true },
    {
        name: 'cook evidence',
        columns: {},
        evidence: { capture: 'editorCitation', source_kind: 'book', citation: 'B' },
        held: true,
    },
];

describe('the giver’s permission migrations over recipes that already exist', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let pool: pg.Pool;
    const ids: string[] = [];
    let before: Columns[];

    async function seed({ columns, attested, evidence }: Omit<Seed, 'held' | 'name'>): Promise<string> {
        const client = await pool.connect();

        try {
            await client.query('BEGIN');
            const { id } = await insertRow<{ id: string }>(client, 'recipes', {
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

            if (evidence !== undefined) {
                await insertRow(client, 'recipe_source_evidence', { recipe_id: id, ...evidence });
            }

            if (attested === true) {
                await insertRow(client, 'recipe_statement_attestations', {
                    recipe_id: id,
                    recipe_ref: id,
                    account_id: USER,
                    mode: 'explicit',
                    choice: 'fromPerson',
                    wording_version: 'statementFromPerson.v1',
                    locale: 'en',
                    action: 'update',
                });
            }

            await client.query('COMMIT');

            return id;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /** Each seeded row without the new column, and what the read rule answers for it. */
    async function state(): Promise<Columns[]> {
        const { rows } = await pool.query<Columns>(
            `SELECT to_jsonb(r) - 'giver_name' AS row, recipe_held_from_readers(r, $2::jsonb) AS held
               FROM recipes r WHERE r.id = ANY($1::uuid[]) ORDER BY r.id`,
            [ids, KEYS],
        );

        return rows;
    }

    const migrate = (last: string): Promise<void> =>
        migrateThrough({ pool, database: DATABASE, last, expectedTables: ['recipes'] });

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
        await migrate(BEFORE);

        for (const each of SEEDS) {
            ids.push(await seed(each));
        }

        // A cook's own copy of a recipe stated as from a person.
        ids.push(await seed({ columns: { cloned_from_id: ids[3], statement_kind: 'fromPerson' } }));
        before = await state();
    });

    afterAll(async () => {
        await pool.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();
    });

    it('answers each recipe as the read rule does before the change', async () => {
        const held = new Map(before.map((row) => [(row['row'] as Columns)['id'], row['held']]));

        expect(ids.map((id) => held.get(id))).toStrictEqual([...SEEDS.map((each) => each.held), true]);
    });

    it('ends with a lock timeout while a writer holds recipes, and leaves nothing', async () => {
        const writer = await pool.connect();

        try {
            await writer.query('BEGIN');
            await writer.query('LOCK TABLE recipes IN ROW EXCLUSIVE MODE');

            // 55P03 is `lock_not_available`, what an expired `lock_timeout` raises.
            await expect(migrate(EXPAND)).rejects.toMatchObject({ cause: { code: '55P03' } });
        } finally {
            await writer.query('ROLLBACK');
            writer.release();
        }

        const { rows } = await pool.query(
            `SELECT to_regclass('recipe_giver_permissions') AS "table",
                    (SELECT count(*)::int FROM information_schema.columns
                      WHERE table_name = 'recipes' AND column_name = 'giver_name') AS columns`,
        );

        expect(rows).toStrictEqual([{ table: null, columns: 0 }]);
    }, 30_000);

    it('takes its lock on recipes first, so a save that holds its row can still write it', async () => {
        const writer = await pool.connect();

        try {
            await writer.query('BEGIN');
            await writer.query('SELECT 1 FROM recipes WHERE id = $1 FOR UPDATE', [ids[0]]);

            const migrating = expect(migrate(EXPAND)).rejects.toMatchObject({ cause: { code: '55P03' } });

            await vi.waitFor(
                async () => {
                    const { rows } = await pool.query(
                        `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
                    );

                    expect(rows).toHaveLength(1);
                },
                { timeout: 4000 },
            );
            await expect(
                writer.query('UPDATE recipes SET title = title WHERE id = $1', [ids[0]]),
            ).resolves.toBeDefined();
            await migrating;
        } finally {
            await writer.query('ROLLBACK');
            writer.release();
        }
    }, 30_000);

    it('keeps every row and every answer, with no name on any recipe', async () => {
        await migrate(VALIDATE);

        await expect(state()).resolves.toStrictEqual(before);
        const { rows } = await pool.query('SELECT count(*)::int AS named FROM recipes WHERE giver_name IS NOT NULL');

        expect(rows).toStrictEqual([{ named: 0 }]);
    });
});
