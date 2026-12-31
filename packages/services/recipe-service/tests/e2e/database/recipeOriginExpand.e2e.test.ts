/**
 * Migration 0103 (the origin expand, ADR-0104 Decision 2) applied OVER A DATABASE THAT ALREADY HOLDS RECIPES, asserted against a
 * real PostgreSQL.
 *
 * ⛔ WHY THIS TIER IS MANDATORY: a migration that backfills and adds CHECKs behaves differently on rows than on an empty table.
 * Every other suite here migrates an empty database. This one migrates to 0102, seeds a row for every shape the product can store
 * (and the shapes it never produces), records what the functions answer, applies 0103, and compares.
 *
 * The expected values below are the plan's KTD1 table written out by hand, never read from the code under test.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { z } from 'zod';

import { DATABASE_ROLES, NO_TABLE_POLICY, applyMigrations, readMigrationManifest } from '@kitchensink/db-schema-guard';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ORIGIN_STORED_SOURCE, Origin } from '@kitchensink/recipe-core/recipe-state';

import { ensureDatabaseExists, runMigrations } from '../../../src/lambdas/migrate/handler.js';
import { insertSourceRecord } from '../../support/insertSourceRecord.js';

const MIGRATION = '0103_recipe_origin';
/** The Docker binary: a developer's machine puts it in different places (WSL, macOS). */
const DOCKER = process.env['DOCKER_BIN'] ?? 'docker';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** `PRIVATE_ONLY_SOURCE_KEYS_JSON` as main holds it (KTD6), pasted: never imported, so a change to the real list fails here. */
const MAIN_PRIVATE_ONLY_KEYS = JSON.stringify([
    'imported_public:public_web',
    'imported_physical:public_web',
    'imported_physical:book',
    'imported_physical:paid_site',
    'imported_physical:',
    'imported_paid:public_web',
    'imported_paid:book',
    'imported_paid:paid_site',
    'imported_paid:',
]);

interface Triple {
    readonly type: string;
    readonly kind: string | null;
    readonly stmt: string | null;
}

/** KTD1, row for row: the seven triples the product produces, and the origin each maps to. */
const PRODUCIBLE: readonly (readonly [Triple, string])[] = [
    [{ type: 'user_created', kind: null, stmt: null }, 'unstated'],
    [{ type: 'user_created', kind: null, stmt: 'authored' }, 'own'],
    [{ type: 'user_created', kind: null, stmt: 'fromPerson' }, 'person'],
    [{ type: 'imported_public', kind: null, stmt: null }, 'publicDomain'],
    [{ type: 'imported_public', kind: 'public_web', stmt: 'source' }, 'webPage'],
    [{ type: 'imported_physical', kind: 'book', stmt: 'source' }, 'book'],
    [{ type: 'imported_paid', kind: 'paid_site', stmt: 'source' }, 'paidSite'],
];

/** The two legacy shapes SQL maps and nothing produces. */
const LEGACY: readonly (readonly [Triple, string])[] = [
    [{ type: 'imported_physical', kind: null, stmt: null }, 'book'],
    [{ type: 'imported_paid', kind: null, stmt: null }, 'paidSite'],
];

const tripleKey = (t: Triple): string => `${t.type}|${t.kind ?? ''}|${t.stmt ?? ''}`;

interface Stage {
    readonly provisioned: RdsLikeDatabase;
    readonly master: pg.Pool;
    readonly maintenancePool: pg.Pool;
    readonly pool: pg.Pool;
    readonly database: string;
}

/** A fresh database under the production role model, with nothing applied. */
async function openStage(database: string): Promise<Stage> {
    const provisioned = await provisionRdsLikeDatabase({
        roles: DATABASE_ROLES.recipe,
        database,
        createDatabase: false,
    });
    const master = new pg.Pool({ connectionString: provisioned.masterUrl, max: 1 });

    await master.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);

    const maintenancePool = new pg.Pool({ connectionString: provisioned.migratorMaintenanceUrl, max: 1 });

    await ensureDatabaseExists({ maintenancePool, databaseName: database });

    return {
        provisioned,
        master,
        maintenancePool,
        pool: poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.migrator, database)),
        database,
    };
}

async function closeStage(stage: Stage): Promise<void> {
    await stage.pool.end();
    await stage.maintenancePool.end();
    await stage.master.query(`DROP DATABASE IF EXISTS "${stage.database}" WITH (FORCE)`);
    await stage.master.end();
}

/** A directory holding every migration BEFORE this one: the state of a database that predates the origin column. */
function linkMigrationsBefore(): string {
    const dir = mkdtempSync(join(tmpdir(), 'recipeOrigin-'));

    for (const file of readdirSync(sourceMigrationsDir).filter((name) => name.endsWith('.sql') && name < '0103')) {
        symlinkSync(join(sourceMigrationsDir, file), join(dir, file));
    }

    return dir;
}

async function applyBefore(stage: Stage, beforeDir: string): Promise<void> {
    await applyMigrations({
        pool: stage.pool,
        migrationsDir: beforeDir,
        label: 'recipe',
        expectedTables: [
            'recipes',
            'recipe_source_corrections',
            'recipe_source_evidence',
            'recipe_statement_attestations',
        ],
        expectManifestSha: readMigrationManifest(beforeDir).sha,
        database: stage.database,
        roles: DATABASE_ROLES.recipe,
        tablePolicy: NO_TABLE_POLICY,
    });
}

function applyAll(stage: Stage): ReturnType<typeof runMigrations> {
    return runMigrations({
        pool: stage.pool,
        migrationsDir: sourceMigrationsDir,
        expectManifestSha: readMigrationManifest(sourceMigrationsDir).sha,
        database: stage.database,
    });
}

/** Runs `work` as the table owner, which is who a migration-era seed is. */
async function asOwner<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();

    try {
        await client.query(`SET ROLE "${DATABASE_ROLES.recipe.owner}"`);

        return await work(client);
    } finally {
        await client.query('RESET ROLE');
        client.release();
    }
}

const uuid = (n: number): string => `77777777-7777-4777-8777-${String(n).padStart(12, '0')}`;

/** Inserts a recipe as the pre-0103 schema takes it (the triple only), with the evidence row a stated source needs. */
async function seedRecipe(
    client: pg.PoolClient,
    id: string,
    t: Triple,
    extras: { pasted?: boolean } = {},
): Promise<void> {
    await client.query('BEGIN');
    await client.query(
        `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes, total_time_minutes,
                              servings, visibility, status, source_type, source_kind, statement_kind, source_url,
                              content_pasted_at)
         VALUES ($1, 'origin-owner', 'A recipe', '', 1, 1, 2, 4, 'private', 'draft', $2, $3, $4, $5, $6)`,
        [
            id,
            t.type,
            t.kind,
            t.stmt,
            t.kind === 'public_web' ? 'https://example.com/r' : null,
            extras.pasted ? new Date() : null,
        ],
    );

    if (t.kind === 'public_web') {
        await client.query(
            `INSERT INTO recipe_source_evidence (recipe_id, capture, source_kind, source_url, source_key, source_domain)
             VALUES ($1, 'editorLink', 'public_web', 'https://example.com/r', 'example.com/r', 'example.com')`,
            [id],
        );
    } else if (t.kind === 'book' || t.kind === 'paid_site') {
        await client.query(
            `INSERT INTO recipe_source_evidence (recipe_id, capture, source_kind, citation)
             VALUES ($1, 'editorCitation', $2, 'A cited book')`,
            [id, t.kind],
        );
    }

    await client.query('COMMIT');
}

describe('migration 0103 over recipes that already exist', () => {
    let stage: Stage;
    let beforeDir: string;
    /** Every seeded recipe: its id and what its functions answered BEFORE the migration. */
    const seeded: { id: string; triple: Triple; answers: Record<string, unknown> }[] = [];
    const correctionIds: { id: string; legacy: boolean }[] = [];

    const answersOf = async (id: string): Promise<Record<string, unknown>> => {
        const { rows } = await stage.pool.query<Record<string, unknown>>(
            `SELECT recipe_needs_statement(r.id) AS needs_statement,
                    recipe_is_from_person(r.id) AS is_from_person,
                    recipe_has_cook_source_evidence(r.id) AS has_cook_evidence,
                    recipe_holds_third_party_source(r.id) AS holds_third_party,
                    recipe_held_from_readers(r, $2::jsonb) AS held
               FROM recipes r WHERE r.id = $1`,
            [id, MAIN_PRIVATE_ONLY_KEYS],
        );

        return rows[0] ?? {};
    };

    beforeAll(async () => {
        stage = await openStage('kitchensink_recipes_origin_a');
        beforeDir = linkMigrationsBefore();
        await applyBefore(stage, beforeDir);

        // AE6: every producible triple x content pasted x (a fromPerson attestation or none).
        let n = 1;

        await asOwner(stage.pool, async (client) => {
            for (const [triple] of PRODUCIBLE) {
                for (const pasted of [false, true]) {
                    for (const attested of [false, true]) {
                        const id = uuid(n++);

                        await seedRecipe(client, id, triple, { pasted });

                        if (attested) {
                            await client.query(
                                `INSERT INTO recipe_statement_attestations
                                     (recipe_id, recipe_ref, account_id, mode, choice, wording_version, locale, action)
                                 VALUES ($1, $1, 'origin-owner', 'explicit', 'fromPerson', 'statement.v1', 'en', 'create')`,
                                [id],
                            );
                        }

                        seeded.push({ id, triple, answers: {} });
                    }
                }
            }

            // Legacy correction rows: the triple columns have no value CHECK, so these shapes can exist on a stage.
            const host = uuid(n++);

            await seedRecipe(client, host, PRODUCIBLE[0][0]);

            for (const [legacy] of LEGACY) {
                const { rows } = await client.query<{ id: string }>(
                    `INSERT INTO recipe_source_corrections
                         (recipe_id, actor_account_id, old_source_type, new_source_type, old_source_kind, new_source_kind,
                          old_statement_kind, new_statement_kind, ground, reason)
                     VALUES ($1, 'staff-1', $2, 'user_created', $3, NULL, $4, NULL, 'ownerConfirmedByAccountEmail', 'a legacy row')
                     RETURNING id`,
                    [host, legacy.type, legacy.kind, legacy.stmt],
                );

                correctionIds.push({ id: rows[0].id, legacy: true });
            }
        });

        for (const row of seeded) {
            row.answers = await answersOf(row.id);
        }
    });

    afterAll(async () => {
        rmSync(beforeDir, { recursive: true, force: true });
        await closeStage(stage);
    });

    it('AE1 completeness: before the migration the CHECKs accept exactly the nine triples KTD1 names', async () => {
        const accepted = new Set<string>();
        const types = ['user_created', 'imported_public', 'imported_physical', 'imported_paid'];
        const kinds = [null, 'public_web', 'book', 'paid_site'];
        const stmts = [null, 'authored', 'source', 'fromPerson'];

        await asOwner(stage.pool, async (client) => {
            await client.query('BEGIN');

            for (const type of types) {
                for (const kind of kinds) {
                    for (const stmt of stmts) {
                        for (const url of [null, 'https://example.com/x']) {
                            await client.query('SAVEPOINT attempt');

                            try {
                                await client.query(
                                    `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                                          total_time_minutes, servings, visibility, status, source_type,
                                                          source_kind, statement_kind, source_url)
                                     VALUES (gen_random_uuid(), 'o', 't', '', 1, 1, 2, 1, 'private', 'draft', $1, $2, $3, $4)`,
                                    [type, kind, stmt, url],
                                );
                                accepted.add(tripleKey({ type, kind, stmt }));
                            } catch {
                                // Refused by a CHECK: not a stored shape.
                            }

                            await client.query('ROLLBACK TO SAVEPOINT attempt');
                        }
                    }
                }
            }

            await client.query('ROLLBACK');
        });

        expect([...accepted].sort((a, b) => a.localeCompare(b))).toEqual(
            [...PRODUCIBLE, ...LEGACY].map(([t]) => tripleKey(t)).sort((a, b) => a.localeCompare(b)),
        );
    });

    describe('after applying 0103', () => {
        beforeAll(async () => {
            const result = await applyAll(stage);

            expect(result.applied).toContain(MIGRATION);
        });

        it('the SQL inverse recipe_origin_triple agrees with the TypeScript codec for all eight origins', async () => {
            for (const key of Object.keys(Origin) as (keyof typeof Origin)[]) {
                const { rows } = await stage.pool.query<{
                    source_type: string;
                    source_kind: string | null;
                    statement_kind: string | null;
                }>(`SELECT source_type, source_kind, statement_kind FROM recipe_origin_triple($1)`, [Origin[key]]);
                const expected = ORIGIN_STORED_SOURCE[key];

                expect(rows[0], key).toEqual({
                    source_type: expected.sourceType,
                    source_kind: expected.sourceKind,
                    statement_kind: expected.statementKind,
                });
            }
        });

        it('AE1: every seeded recipe gets the origin KTD1 names', async () => {
            const expected = new Map(PRODUCIBLE.map(([t, origin]) => [tripleKey(t), origin]));
            const { rows } = await stage.pool.query<{ id: string; origin: string }>(
                `SELECT id, origin FROM recipes WHERE id = ANY($1::uuid[])`,
                [seeded.map((row) => row.id)],
            );
            const byId = new Map(rows.map((row) => [row.id, row.origin]));

            for (const row of seeded) {
                expect(byId.get(row.id), tripleKey(row.triple)).toBe(expected.get(tripleKey(row.triple)));
            }
        });

        it('the legacy arms: a legacy correction row backfills to the origin KTD1 names, and the function agrees', async () => {
            const { rows } = await stage.pool.query<{ id: string; old_origin: string }>(
                `SELECT id, old_origin FROM recipe_source_corrections WHERE id = ANY($1::uuid[]) ORDER BY old_source_type`,
                [correctionIds.map((row) => row.id)],
            );

            expect(rows.map((row) => row.old_origin)).toEqual(['paidSite', 'book']);

            for (const [legacy, origin] of LEGACY) {
                const { rows: called } = await stage.pool.query<{ origin: string }>(
                    `SELECT recipe_origin_of($1, $2, $3) AS origin`,
                    [legacy.type, legacy.kind, legacy.stmt],
                );

                expect(called[0]?.origin).toBe(origin);
            }
        });

        it('AE6: every function answers what it answered before, for every seeded combination', async () => {
            for (const row of seeded) {
                expect(await answersOf(row.id), tripleKey(row.triple)).toEqual(row.answers);
            }
        });

        it('AE6 after-only rows: a commiseWritten recipe answers the literals 003B depends on', async () => {
            const id = uuid(900);

            await asOwner(stage.pool, async (client) => {
                // A public version names its source record, holds its page and carries its credit (migration 0112).
                const record = await insertSourceRecord(client);
                await client.query(
                    `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                          total_time_minutes, servings, visibility, status, origin, content_pasted_at,
                                          source_record_id, source_page_key, public_credit)
                     VALUES ($1, 'origin-owner', 'Written by Commise', '', 1, 1, 2, 4, 'private', 'draft',
                             'commiseWritten', now(), $2, $3, 'free')`,
                    [id, record.id, record.page_key],
                );
                await client.query(
                    `INSERT INTO recipe_source_evidence (recipe_id, capture, source_kind, citation)
                     VALUES ($1, 'editorCitation', 'book', 'x')`,
                    [id],
                );
            });

            // Content pasted AND evidence present, and still false: only `unstated` needs a statement.
            expect((await answersOf(id))['needs_statement']).toBe(false);
            expect((await answersOf(id))['is_from_person']).toBe(false);

            await asOwner(stage.pool, (client) =>
                client.query(
                    `INSERT INTO recipe_statement_attestations
                         (recipe_id, recipe_ref, account_id, mode, choice, wording_version, locale, action)
                     VALUES ($1, $1, 'origin-owner', 'explicit', 'fromPerson', 'statement.v1', 'en', 'create')`,
                    [id],
                ),
            );

            expect((await answersOf(id))['is_from_person']).toBe(true);
        });

        it("AE10 and AE15: the read rule still follows the triple, under main's keys, for every seeded row and a public row per key", async () => {
            for (const row of seeded) {
                expect((await answersOf(row.id))['held'], tripleKey(row.triple)).toBe(row.answers['held']);
            }

            const keys = z.array(z.string()).parse(JSON.parse(MAIN_PRIVATE_ONLY_KEYS));

            for (const [i, key] of keys.entries()) {
                const [type = '', kind = ''] = key.split(':');
                // A real `recipes` record with only the columns the read rule reads: the function takes the table's row type, so
                // an anonymous record would be a type error and prove nothing.
                const { rows } = await stage.pool.query<{ held: boolean }>(
                    `SELECT recipe_held_from_readers(json_populate_record(NULL::recipes, $2::json), $1::jsonb) AS held`,
                    [
                        MAIN_PRIVATE_ONLY_KEYS,
                        JSON.stringify({
                            id: uuid(2000 + i),
                            source_type: type,
                            source_kind: kind === '' ? null : kind,
                            source_correction_hold: false,
                        }),
                    ],
                );

                expect(rows[0]?.held, key).toBe(true);
            }
        });

        it('AE7: backfilled correction rows refuse UPDATE and DELETE on every column, the new ones included', async () => {
            for (const column of ['old_origin', 'new_origin', 'reason', 'old_source_type']) {
                await expect(
                    asOwner(stage.pool, (client) =>
                        client.query(`UPDATE recipe_source_corrections SET ${column} = ${column} WHERE id = $1`, [
                            correctionIds[0].id,
                        ]),
                    ),
                    column,
                ).rejects.toThrow(/append-only/);
            }

            await expect(
                asOwner(stage.pool, (client) =>
                    client.query(`DELETE FROM recipe_source_corrections WHERE id = $1`, [correctionIds[0].id]),
                ),
            ).rejects.toThrow(/append-only/);
        });

        it('AE12: the migrated database and a fresh one have equal schemas', async () => {
            const fresh = await openStage('kitchensink_recipes_origin_fresh');

            try {
                await applyAll(fresh);

                expect(schemaDump(stage)).toBe(schemaDump(fresh));
            } finally {
                await closeStage(fresh);
            }
        });
    });
});

/** Every message and SQLSTATE along an error's `cause` chain: the runner wraps the database error. */
function causeText(error: unknown): string {
    const parts: string[] = [];

    for (let current: unknown = error; current instanceof Error; current = current.cause) {
        const { code } = current as { code?: unknown };

        parts.push(current.message, typeof code === 'string' ? code : '');
    }

    return parts.join(' | ');
}

/** `pg_dump --schema-only --no-owner`, run inside the server's own container so client and server versions match. */
function schemaDump(stage: Stage): string {
    const port = new URL(stage.provisioned.masterUrl).port;
    const container = execFileSync(DOCKER, ['ps', '--filter', `publish=${port}`, '--format', '{{.Names}}'], {
        encoding: 'utf8',
    })
        .trim()
        .split('\n')[0];

    if (!container) {
        throw new Error(`No Docker container publishes port ${port}`);
    }

    const dump = execFileSync(
        DOCKER,
        ['exec', container, 'pg_dump', '-U', 'postgres', '--schema-only', '--no-owner', stage.database],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
    );

    // pg_dump 18 writes a random key on these two lines.
    return dump
        .split('\n')
        .filter((line) => !line.startsWith('\\restrict') && !line.startsWith('\\unrestrict'))
        .join('\n');
}

describe('migration 0103 refuses a legacy recipe row (AE5)', () => {
    let stage: Stage;
    let beforeDir: string;

    beforeAll(async () => {
        stage = await openStage('kitchensink_recipes_origin_b');
        beforeDir = linkMigrationsBefore();
        await applyBefore(stage, beforeDir);
    });

    afterAll(async () => {
        rmSync(beforeDir, { recursive: true, force: true });
        await closeStage(stage);
    });

    it('fails on recipes_imported_states_its_source, adds no origin column and writes no ledger entry', async () => {
        await asOwner(stage.pool, async (client) => {
            await seedRecipe(client, uuid(1), { type: 'imported_physical', kind: null, stmt: null });
        });

        const failure: unknown = await applyAll(stage).then(
            () => undefined,
            (error: unknown) => error,
        );

        expect(causeText(failure)).toMatch(/recipes_imported_states_its_source/);
        expect(causeText(failure)).toMatch(/23514/);

        const { rows: columns } = await stage.pool.query(
            `SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'origin'`,
        );
        const { rows: ledger } = await stage.pool.query(`SELECT 1 FROM schema_migrations WHERE name = $1`, [MIGRATION]);

        expect(columns).toEqual([]);
        expect(ledger).toEqual([]);
    });
});

describe('migration 0103 fails closed on a triple outside KTD1 (AE14)', () => {
    let stage: Stage;
    let beforeDir: string;

    beforeAll(async () => {
        stage = await openStage('kitchensink_recipes_origin_c');
        beforeDir = linkMigrationsBefore();
        await applyBefore(stage, beforeDir);
    });

    afterAll(async () => {
        rmSync(beforeDir, { recursive: true, force: true });
        await closeStage(stage);
    });

    it('aborts with SQLSTATE 20000 and applies nothing, where an ELSE branch would have named a web page', async () => {
        await asOwner(stage.pool, async (client) => {
            // The link makes an `ELSE 'webPage'` mapping pass the link CHECK, so only a fail-closed CASE survives.
            await client.query('ALTER TABLE recipes DROP CONSTRAINT recipes_statement_kind_pairs_source_kind');
            await client.query('BEGIN');
            await client.query(
                `INSERT INTO recipes (id, owner_id, title, description, prep_time_minutes, cook_time_minutes,
                                      total_time_minutes, servings, visibility, status, source_type, source_kind,
                                      statement_kind, source_url)
                 VALUES ($1, 'o', 't', '', 1, 1, 2, 1, 'private', 'draft', 'user_created', NULL, 'source',
                         'https://example.com/x')`,
                [uuid(1)],
            );
            await client.query('COMMIT');
        });

        const failure: unknown = await applyAll(stage).then(
            () => undefined,
            (error: unknown) => error,
        );

        expect(failure).toBeDefined();
        expect(causeText(failure)).toMatch(/20000/);

        const { rows } = await stage.pool.query(
            `SELECT 1 FROM information_schema.columns WHERE table_name = 'recipes' AND column_name = 'origin'`,
        );

        expect(rows).toEqual([]);
    });
});
