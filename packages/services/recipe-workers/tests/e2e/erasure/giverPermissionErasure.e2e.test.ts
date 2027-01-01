/**
 * Account erasure, the test-account reset and the giver's permission (migration 0122, ADR-0109), with the real worker against a
 * real Postgres as `recipe_app`.
 *
 * What only the database can decide: that the name goes and the recipe stays readable, that the acts carry the erasure's token,
 * that a family stays together when the copy links are cut, and that a grant made at the same moment ends cleaned or refused.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import { PRIVATE_ONLY_SOURCE_KEYS } from '@kitchensink/recipe-core';

import { eraseRecipeRows, purgeTestPrincipalRows } from '../../../src/handlers/accountErasureWorker.js';
import { recipeWorkersDb } from '../roleDb.js';

const roleDb = recipeWorkersDb();
const KEYS = JSON.stringify(PRIVATE_ONLY_SOURCE_KEYS);
const COOK = '01JGIVERERASECOOK00000000A';
const STAFF = '01JGIVERERASESTAFF0000000S';
const TOKEN = /^erased_[0-9a-f]{32}$/;

describe('erasure and the giver’s permission (migration 0122)', () => {
    let pool: pg.Pool;
    let db: NodePgDatabase<Record<string, never>>;

    beforeAll(() => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 5 });
        db = drizzle(pool);
    });

    beforeEach(async () => {
        await pool.query('DELETE FROM author_handles WHERE user_id = ANY($1)', [[COOK, STAFF]]);
    });

    afterEach(async () => {
        await pool.query('UPDATE recipes SET cloned_from_id = NULL WHERE owner_id = $1', [COOK]);
        await pool.query('DELETE FROM recipes WHERE owner_id = $1', [COOK]);
        await pool.query('DELETE FROM account_erasure_jobs WHERE owner_id = ANY($1)', [[COOK, STAFF]]);
        await pool.query('DELETE FROM test_reset_jobs WHERE user_id = $1', [COOK]);
        await pool.query('DELETE FROM test_principals WHERE user_id = $1', [COOK]);
    });

    afterAll(async () => {
        await pool.end();
    });

    interface RecipeOptions {
        readonly clonedFrom?: string;
        readonly visibility?: 'public' | 'private';
    }

    /** A recipe the cook says is from another person, with her statement row (a copy takes its row from its source). */
    async function recipe(options: RecipeOptions = {}): Promise<string> {
        const id = randomUUID();

        await pool.query(
            `INSERT INTO recipes (id, owner_id, title, description, servings, prep_time_minutes, cook_time_minutes,
                                  total_time_minutes, visibility, status, statement_kind, cloned_from_id)
             VALUES ($1, $2, 'Giver erasure probe', 'probe', 2, 5, 5, 10, $3, 'published', 'fromPerson', $4)`,
            [id, COOK, options.visibility ?? 'private', options.clonedFrom ?? null],
        );

        if (options.clonedFrom === undefined) {
            await pool.query(
                `INSERT INTO recipe_statement_attestations (recipe_id, recipe_ref, account_id, mode, choice, wording_version,
                     locale, action)
                 VALUES ($1, $1, $2, 'explicit', 'fromPerson', 'statementFromPerson.v1', 'en', 'create')`,
                [id, COOK],
            );
        }

        return id;
    }

    async function grant(client: pg.Pool | pg.PoolClient, id: string): Promise<void> {
        await client.query(
            `INSERT INTO recipe_giver_permissions (recipe_ref, recipe_id, family_ref, act, actor_account_id, wording_version,
                 locale, terms_version, names_giver)
             VALUES ($1, $1, $1, 'granted', $2, 'giverPermission.v1', 'en', 'terms.v1', true)`,
            [id, COOK],
        );
        await client.query(`UPDATE recipes SET giver_name = 'Ruth Bell' WHERE id = $1`, [id]);
    }

    /** A granted, public, named recipe of the cook. */
    async function granted(options: RecipeOptions = {}): Promise<string> {
        const id = await recipe({ ...options, visibility: 'public' });

        await grant(pool, id);

        return id;
    }

    async function startErasure(): Promise<void> {
        await pool.query(`INSERT INTO account_erasure_jobs (owner_id, status) VALUES ($1, 'running')`, [COOK]);
    }

    async function withdraw(id: string): Promise<void> {
        await pool.query(
            `INSERT INTO recipe_giver_permissions (recipe_ref, recipe_id, family_ref, act, actor_account_id, revoke_reason)
             VALUES ($1, $1, $1, 'revoked', $2, 'notice')`,
            [id, STAFF],
        );
    }

    async function held(id: string): Promise<boolean> {
        const { rows } = await pool.query<{ held: boolean }>(
            'SELECT recipe_held_from_readers(r, $2::jsonb) AS held FROM recipes r WHERE r.id = $1',
            [id, KEYS],
        );

        return rows[0].held;
    }

    async function family(id: string): Promise<string[]> {
        const { rows } = await pool.query<{ id: string }>('SELECT recipe_giver_family($1) AS id', [id]);

        return rows.map((row) => row.id).sort((a, b) => a.localeCompare(b));
    }

    async function storedFor(id: string): Promise<{ name: string | null; link: string | null; actors: string[] }> {
        const { rows } = await pool.query<{ name: string | null; link: string | null }>(
            'SELECT giver_name AS name, cloned_from_id AS link FROM recipes WHERE id = $1',
            [id],
        );
        const acts = await pool.query<{ actor: string }>(
            'SELECT actor_account_id AS actor FROM recipe_giver_permissions WHERE recipe_ref = $1',
            [id],
        );

        return { name: rows[0].name, link: rows[0].link, actors: acts.rows.map((row) => row.actor) };
    }

    it('keeps a granted recipe readable, without the name or the cook’s id, and staff can still withdraw it', async () => {
        const id = await granted();

        await startErasure();
        await eraseRecipeRows(db, COOK, []);

        const stored = await storedFor(id);
        const { rows } = await pool.query<{ account: string }>(
            'SELECT account_id AS account FROM recipe_statement_attestations WHERE recipe_ref = $1',
            [id],
        );

        expect(stored.name).toBeNull();
        expect(stored.actors).toStrictEqual([expect.stringMatching(TOKEN)]);
        expect(rows.map((row) => row.account)).toStrictEqual(stored.actors);
        expect(await held(id)).toBe(false);

        await withdraw(id);

        expect(await held(id)).toBe(true);
    });

    it('keeps two public copies in one family when the recipe they came from is removed', async () => {
        const original = await recipe();
        const first = await recipe({ clonedFrom: original });
        const second = await recipe({ clonedFrom: original });

        for (const id of [first, second]) {
            await pool.query(`UPDATE recipes SET visibility = 'public' WHERE id = $1`, [id]);
            await grant(pool, id);
        }

        const unrelated = await granted();

        await startErasure();
        await eraseRecipeRows(db, COOK, []);

        expect((await storedFor(first)).link).toBeNull();
        expect((await storedFor(second)).link).toBeNull();
        expect(await family(first)).toStrictEqual([first, second].sort((a, b) => a.localeCompare(b)));
        expect(await family(unrelated)).toStrictEqual([unrelated]);
    });

    it('keeps the top and the bottom of a chain in one family when the private recipe between them is removed', async () => {
        const original = await granted();
        const middle = await recipe({ clonedFrom: original });
        const last = await recipe({ clonedFrom: middle });

        await pool.query(`UPDATE recipes SET visibility = 'public' WHERE id = $1`, [last]);
        await grant(pool, last);
        await startErasure();
        await eraseRecipeRows(db, COOK, []);

        expect((await storedFor(last)).link).toBeNull();
        expect(await family(original)).toStrictEqual([original, last].sort((a, b) => a.localeCompare(b)));
    });

    /** Waits until some backend of this database waits on a lock. */
    async function someoneWaits(): Promise<void> {
        const deadline = Date.now() + 15_000;

        for (;;) {
            const { rows } = await pool.query(
                `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
            );

            if (rows.length > 0) {
                return;
            }

            if (Date.now() > deadline) {
                throw new Error('no backend started waiting on a lock');
            }

            await new Promise((resolve) => setTimeout(resolve, 50));
        }
    }

    it('waits for a grant that holds the recipe, then leaves no name and no id behind', async () => {
        const id = await recipe({ visibility: 'public' });
        const grantor = await pool.connect();

        try {
            await grantor.query('BEGIN');
            await grantor.query('SELECT 1 FROM recipes WHERE id = $1 FOR UPDATE', [id]);
            await grant(grantor, id);
            await startErasure();

            const erasing = eraseRecipeRows(db, COOK, []);

            await someoneWaits();
            await grantor.query('COMMIT');
            await erasing;
        } finally {
            grantor.release(true);
        }

        const stored = await storedFor(id);

        expect(stored.name).toBeNull();
        expect(stored.actors).toStrictEqual([expect.stringMatching(TOKEN)]);
    }, 30_000);

    /** Waits until this backend waits on a lock. */
    async function waits(pid: number): Promise<void> {
        await vi.waitFor(
            async () => {
                const { rows } = await pool.query<{ waiting: string | null }>(
                    'SELECT wait_event_type AS waiting FROM pg_stat_activity WHERE pid = $1',
                    [pid],
                );

                expect(rows[0]?.waiting).toBe('Lock');
            },
            { timeout: 15_000 },
        );
    }

    it.each([
        ['locks the recipe first', true],
        ['takes no lock of its own', false],
    ])(
        'makes a grant that %s wait for the erasure, and then refuses it',
        async (_label, locks) => {
            const id = await recipe({ visibility: 'public' });
            const blocker = await pool.connect();
            const grantor = await pool.connect();

            try {
                await blocker.query('BEGIN');
                await blocker.query('SELECT 1 FROM recipe_statement_attestations WHERE recipe_ref = $1 FOR UPDATE', [
                    id,
                ]);
                await startErasure();

                const erasing = eraseRecipeRows(db, COOK, []);

                await someoneWaits();

                const { rows } = await grantor.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');

                await grantor.query('BEGIN');

                const granting = (async () => {
                    if (locks) {
                        await grantor.query('SELECT 1 FROM recipes WHERE id = $1 FOR UPDATE', [id]);
                    }

                    await grant(grantor, id);
                })();
                const refused = expect(granting).rejects.toThrow('the account is being erased');

                await waits(rows[0].pid);
                await blocker.query('COMMIT');
                await erasing;
                await refused;
                await grantor.query('ROLLBACK');
            } finally {
                blocker.release(true);
                grantor.release(true);
            }
        },
        30_000,
    );

    it('gives the act of an erased staff account the token, on another cook’s recipe', async () => {
        const id = await granted();

        // A withdrawal cannot leave a name behind, so the name goes first.
        await pool.query('UPDATE recipes SET giver_name = NULL WHERE id = $1', [id]);
        await withdraw(id);
        await pool.query(`INSERT INTO account_erasure_jobs (owner_id, status) VALUES ($1, 'running')`, [STAFF]);
        await eraseRecipeRows(db, STAFF, []);

        const { rows } = await pool.query<{ actor: string }>(
            `SELECT actor_account_id AS actor FROM recipe_giver_permissions WHERE recipe_ref = $1 AND act = 'revoked'`,
            [id],
        );

        expect(rows).toStrictEqual([{ actor: expect.stringMatching(TOKEN) }]);
    });

    it('relabels the acts of a test account that is reset, and deletes its recipes', async () => {
        const id = await granted();

        await pool.query('INSERT INTO test_principals (user_id) VALUES ($1)', [COOK]);
        await pool.query(`INSERT INTO test_reset_jobs (user_id, status) VALUES ($1, 'running')`, [COOK]);
        await purgeTestPrincipalRows(db, COOK);

        const acts = await pool.query<{ actor: string; recipe: string | null }>(
            'SELECT actor_account_id AS actor, recipe_id AS recipe FROM recipe_giver_permissions WHERE recipe_ref = $1',
            [id],
        );

        expect(acts.rows).toStrictEqual([{ actor: expect.stringMatching(TOKEN), recipe: null }]);
    });
});
