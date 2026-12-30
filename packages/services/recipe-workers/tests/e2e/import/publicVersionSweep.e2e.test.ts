/**
 * The public version job sweep against a REAL Postgres, as the SERVICE role (`recipe_app`, ADR-0039).
 *
 * Other files' rows can stand in the same database, so each check looks only at the ids this file made. The expected
 * states, windows and counts are written by hand: a test that took them from the rule would agree with any rule.
 */
import { randomUUID } from 'node:crypto';
import { inspect } from 'node:util';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';

import {
    PUBLIC_VERSION_JOB_PATHS,
    PUBLIC_VERSION_JOB_STATES,
    expiredJobState,
    type PublicVersionJobPath,
    type PublicVersionJobState,
} from '@kitchensink/recipe-core/public-version/job-expiry';

import { logger } from '../../../src/common/logger.js';
import { endExpiredJob, readExpiredJobs, runPublicVersionSweep } from '../../../src/import/publicVersionSweep.js';
import { insertPublicVersionJob, type PublicVersionJobSeed } from '../insertPublicVersionJob.js';
import { recipeWorkersDb } from '../roleDb.js';

const roleDb = recipeWorkersDb();
const USER = '01JJOBSWEEPE2E0000000000A0';
const OTHER = '01JJOBSWEEPE2E0000000000B0';
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;

interface JobRow {
    state: PublicVersionJobState;
    refusal: string | null;
    source_steps: unknown;
    facts_snapshot: unknown;
    output: unknown;
    finished_at: Date | null;
    created_at: Date;
    state_changed_at: Date;
}

describe('public version job sweep (LOCAL e2e)', () => {
    let pool: pg.Pool;
    let db: NodePgDatabase;

    beforeAll(() => {
        // A statement that waits on a lock fails here instead of hanging the suite.
        pool = new pg.Pool({ connectionString: roleDb.appUrl, options: '-c statement_timeout=5000' });
        db = drizzle(pool);
    });

    afterEach(async () => {
        await db.execute(sql`DELETE FROM public_version_jobs WHERE user_id IN (${USER}, ${OTHER})`);
        await db.execute(sql`DELETE FROM recipe_imports WHERE user_id IN (${USER}, ${OTHER})`);
        await db.execute(sql`DELETE FROM recipes WHERE owner_id IN (${USER}, ${OTHER})`);
    });

    afterAll(async () => {
        await pool.end();
    });

    const sweep = () => runPublicVersionSweep({ pool, stage: 'local', emit: () => undefined });

    /** An import with one paste item, and a private recipe, each with a count of attempts used. */
    async function holders(itemAttempts = 0, recipeAttempts = 0) {
        const { rows: imports } = await db.execute<{ id: string }>(sql`
            INSERT INTO recipe_imports (user_id, expected_total, match_mode, visibility)
            VALUES (${USER}, 1, 'review', 'private') RETURNING id
        `);
        const importId = imports.at(0)?.id ?? '';

        await db.execute(sql`
            INSERT INTO recipe_import_items (import_id, ordinal, title, payload, channel, public_attempts)
            VALUES (${importId}, 0, 'Soup', '{"steps":["Boil"]}', 'paste', ${itemAttempts})
        `);
        const { rows: recipes } = await db.execute<{ id: string }>(sql`
            INSERT INTO recipes (owner_id, title, description, prep_time_minutes, cook_time_minutes, total_time_minutes,
                                 servings, visibility, source_type, status, public_attempts)
            VALUES (${USER}, 'Private copy', '', 1, 1, 2, 1, 'private', 'user_created', 'draft', ${recipeAttempts})
            RETURNING id
        `);

        return { item: { importId, ordinal: 0 }, recipeId: recipes.at(0)?.id ?? '' };
    }

    /** The holder links of a job on `path`: none when it has no holder. */
    function links(path: PublicVersionJobPath, held: Awaited<ReturnType<typeof holders>>, holder: boolean) {
        return {
            item: path === 'later' || (path === 'public' && !holder) ? undefined : held.item,
            privateRecipeId: path === 'public' || !holder ? undefined : held.recipeId,
        };
    }

    const job = (seed: Omit<PublicVersionJobSeed, 'userId'> & { userId?: string }) =>
        insertPublicVersionJob(db, { userId: USER, ...seed });

    async function rowOf(id: string): Promise<JobRow> {
        const { rows } = await pool.query<JobRow>(`SELECT * FROM public_version_jobs WHERE id = $1`, [id]);
        const row = rows.at(0);

        if (row === undefined) {
            throw new Error('the job is gone');
        }

        return row;
    }

    async function countsOf(held: Awaited<ReturnType<typeof holders>>) {
        const { rows } = await db.execute<{ item: number; recipe: number }>(sql`
            SELECT (SELECT public_attempts FROM recipe_import_items WHERE import_id = ${held.item.importId}) AS item,
                   (SELECT public_attempts FROM recipes WHERE id = ${held.recipeId}) AS recipe
        `);

        return rows.at(0);
    }

    /** What of the job a sweep may change, read as facts. */
    function factsOf(row: JobRow) {
        return {
            state: row.state,
            refusal: row.refusal,
            texts: [row.source_steps, row.facts_snapshot, row.output].map((value) => value !== null),
            ended: row.finished_at !== null,
            changedAfterMs: row.state_changed_at.getTime() - row.created_at.getTime(),
        };
    }

    /** Move a job's clock back, as if that much more time had passed since its last change. */
    const age = (id: string, by: string) =>
        db.execute(
            sql`UPDATE public_version_jobs SET state_changed_at = state_changed_at - ${by}::interval WHERE id = ${id}`,
        );

    const KEPT = [true, true, true];
    const GONE = [false, false, false];

    /** R3: stored state, attempts held (none: the job has no holder), attempts after, and whether it ends for good. */
    const ROWS = [
        ['a', 'pending', 0, 1, false],
        ['a', 'pending', 1, 2, false],
        ['b', 'pending', 2, 3, true],
        ['c', 'pending', 3, 3, true],
        ['d', 'writing', 1, 1, false],
        ['e', 'writing', 3, 3, true],
        ['f', 'pending', undefined, undefined, false],
        ['f', 'writing', undefined, undefined, false],
        ['g', 'ready', 1, 1, true],
        ['g', 'checkRefused', 1, 1, true],
        ['g', 'failed', 1, 1, true],
        ['g', 'ready', undefined, undefined, true],
        ['g', 'checkRefused', undefined, undefined, true],
        ['g', 'failed', undefined, undefined, true],
    ] as const;
    const CASES = PUBLIC_VERSION_JOB_PATHS.flatMap((path) =>
        ROWS.map(([row, from, held, after, isFinal]) => ({ path, row, from, held, after, isFinal })),
    );

    it.each(CASES)('⛔ row $row, $path $from, $held attempts', async ({ path, from, held, after, isFinal }) => {
        const resting = from !== 'pending' && from !== 'writing';
        const seeded = await holders(path === 'public' ? (held ?? 0) : 0, path === 'public' ? 0 : (held ?? 0));
        const { id } = await job({
            state: from,
            path,
            ...links(path, seeded, held !== undefined),
            text: 'words',
            age: resting ? '25 hours' : '11 minutes',
        });

        await sweep();

        expect(factsOf(await rowOf(id))).toStrictEqual({
            state: resting ? 'cancelled' : 'failed',
            refusal: null,
            texts: isFinal ? GONE : KEPT,
            ended: isFinal,
            changedAfterMs: resting ? 24 * HOUR_MS : 10 * MINUTE_MS,
        });
        // Only the holder's count moves: a `both` job leaves its item alone.
        const holderCount = after ?? 0;

        expect(await countsOf(seeded)).toStrictEqual({
            item: path === 'public' ? holderCount : 0,
            recipe: path === 'public' ? 0 : holderCount,
        });
    });

    it('row g keeps the end time a failed job already has', async () => {
        const { id } = await job({
            state: 'failed',
            path: 'public',
            text: 'words',
            finishedAgo: '2 days',
            age: '2 days',
        });
        const before = (await rowOf(id)).finished_at;

        await sweep();

        const row = await rowOf(id);

        expect(row.finished_at).toStrictEqual(before);
        expect(factsOf(row).texts).toStrictEqual(GONE);
    });

    it('⛔ lists a job exactly when the rule changes it, a second before and after each bound', async () => {
        const client = await pool.connect();

        try {
            // One transaction, so `now()` is the same for every insert and for the list.
            await client.query('BEGIN');
            const inside = drizzle(client);
            const bounds: Record<PublicVersionJobState, number> = {
                pending: 10 * 60,
                writing: 10 * 60,
                ready: 24 * 3600,
                checkRefused: 24 * 3600,
                failed: 24 * 3600,
                budgetSpent: 48 * 3600,
                cancelled: 48 * 3600,
                published: 48 * 3600,
            };
            const made: { id: string; expires: boolean }[] = [];

            for (const state of PUBLIC_VERSION_JOB_STATES) {
                for (const seconds of [bounds[state] - 1, bounds[state] + 1]) {
                    const ended = state === 'budgetSpent' || state === 'cancelled' || state === 'published';
                    const { id } = await insertPublicVersionJob(inside, {
                        userId: USER,
                        state,
                        path: 'public',
                        age: `${String(seconds)} seconds`,
                        finishedAgo: ended ? '1 day' : undefined,
                    });
                    const { rows } = await client.query<{ state_changed_at: Date; now: Date }>(
                        `SELECT state_changed_at, now() AS now FROM public_version_jobs WHERE id = $1`,
                        [id],
                    );
                    const stored = rows.at(0);

                    if (stored === undefined) {
                        throw new Error('the job is gone');
                    }

                    made.push({
                        id,
                        expires: expiredJobState(state, stored.state_changed_at, stored.now).state !== state,
                    });
                }
            }

            const listed = new Set((await readExpiredJobs(client)).map((entry) => entry.id));

            expect(made.map((one) => listed.has(one.id))).toStrictEqual(made.map((one) => one.expires));
            expect(made.filter((one) => one.expires)).toHaveLength(5);
        } finally {
            await client.query('ROLLBACK');
            client.release();
        }
    });

    it('⛔ lists the longest overdue job first, with how long it is past its bound', async () => {
        const soon = await job({ state: 'pending', path: 'public', age: '15 minutes' });
        const late = await job({ state: 'ready', path: 'public', age: '26 hours' });

        const mine = (await readExpiredJobs(pool)).filter((entry) => entry.id === soon.id || entry.id === late.id);

        expect(mine.map((entry) => entry.id)).toStrictEqual([late.id, soon.id]);
        expect(Math.abs(Number(mine.at(0)?.overdue_seconds) - 7_200)).toBeLessThan(10);
    });

    it('⛔ frees the page a day’s queue outage held, and leaves the cook’s import as it was', async () => {
        const held = await holders();
        const pageKey = `https://example.org/${randomUUID()}`;
        const { id } = await job({
            state: 'pending',
            path: 'public',
            item: held.item,
            text: 'words',
            pageKey,
            age: '10 minutes 1 second',
        });
        const secondJob = () => job({ state: 'pending', path: 'public', userId: OTHER, pageKey });

        const around = async () => {
            const { rows } = await db.execute<{ updated_at: Date; item: unknown }>(sql`
                SELECT i.updated_at, to_jsonb(it) - 'public_attempts' AS item
                  FROM recipe_imports i JOIN recipe_import_items it ON it.import_id = i.id
                 WHERE i.id = ${held.item.importId}
            `);

            return rows;
        };

        const before = await around();

        await expect(secondJob()).rejects.toThrow();
        await sweep();

        expect(factsOf(await rowOf(id))).toMatchObject({ state: 'failed', texts: KEPT, ended: false });
        expect((await countsOf(held))?.item).toBe(1);
        await expect(secondJob()).resolves.toBeDefined();

        await age(id, '24 hours 1 second');
        await sweep();

        expect(factsOf(await rowOf(id))).toMatchObject({ state: 'cancelled', texts: GONE, ended: true });
        expect(await around()).toStrictEqual(before);
    });

    it('⛔ ends a third attempt for good at once, and keeps that end time when it cancels a day later', async () => {
        const held = await holders(2);
        const { id } = await job({
            state: 'pending',
            path: 'public',
            item: held.item,
            text: 'words',
            age: '11 minutes',
        });

        await sweep();
        const first = await rowOf(id);

        expect(factsOf(first)).toMatchObject({ state: 'failed', texts: GONE, ended: true });
        expect((await countsOf(held))?.item).toBe(3);

        await age(id, '25 hours');
        await sweep();
        const second = await rowOf(id);

        expect(second.state).toBe('cancelled');
        expect(second.finished_at).toStrictEqual(first.finished_at);
    });

    it('⛔ takes two ticks for a job that nobody swept for three days, and counts its attempt once', async () => {
        const held = await holders();
        const { id } = await job({ state: 'pending', path: 'public', item: held.item, text: 'words', age: '3 days' });

        await sweep();

        expect(factsOf(await rowOf(id))).toMatchObject({ state: 'failed', changedAfterMs: 10 * MINUTE_MS });

        await sweep();

        expect(factsOf(await rowOf(id))).toMatchObject({
            state: 'cancelled',
            texts: GONE,
            changedAfterMs: 10 * MINUTE_MS + 24 * HOUR_MS,
        });
        expect((await countsOf(held))?.item).toBe(1);
    });

    it.each([
        [
            'deleted in the app',
            (recipeId: string) => sql`UPDATE recipes SET deleted_at = now() WHERE id = ${recipeId}`,
            0,
        ],
        ['deleted in the database', (recipeId: string) => sql`DELETE FROM recipes WHERE id = ${recipeId}`, null],
    ])(
        '⛔ counts nothing, on the item neither, for a both job whose recipe was %s',
        async (_how, remove, recipeCount) => {
            const held = await holders();
            const { id } = await job({
                state: 'pending',
                path: 'both',
                ...links('both', held, true),
                age: '11 minutes',
            });

            await db.execute(remove(held.recipeId));
            await sweep();

            expect((await rowOf(id)).state).toBe('failed');
            expect(await countsOf(held)).toStrictEqual({ item: 0, recipe: recipeCount });
        },
    );

    it('⛔ ends a job whose import is gone, first failed and then cancelled and empty', async () => {
        const held = await holders();
        const { id } = await job({ state: 'pending', path: 'public', item: held.item, text: 'words', age: '3 days' });

        await db.execute(sql`DELETE FROM recipe_imports WHERE id = ${held.item.importId}`);
        await sweep();
        await sweep();

        expect(factsOf(await rowOf(id))).toMatchObject({ state: 'cancelled', texts: GONE });
    });

    /** Run `during` while a second connection holds the rows `lock` selects. */
    async function whileHeld(lock: string, values: unknown[], during: () => Promise<void>): Promise<void> {
        const holder = await pool.connect();

        try {
            await holder.query('BEGIN');
            await holder.query(lock, values);
            await during();
        } finally {
            await holder.query('ROLLBACK');
            holder.release();
        }
    }

    it.each([
        ['the item', 'public', 'SELECT 1 FROM recipe_import_items WHERE import_id = $1 FOR UPDATE', 'item'],
        ['the job', 'public', 'SELECT 1 FROM public_version_jobs WHERE id = $1 FOR UPDATE', 'job'],
        ['a deleted recipe', 'both', 'SELECT 1 FROM recipes WHERE id = $1 FOR UPDATE', 'recipe'],
    ] as const)('⛔ skips a job while %s is held, without failing, and ends it next time', async (...row) => {
        const [, path, lock, which] = row;
        const held = await holders();
        const { id } = await job({ state: 'pending', path, ...links(path, held, true), age: '11 minutes' });
        const key = { item: held.item.importId, job: id, recipe: held.recipeId }[which];

        if (which === 'recipe') {
            await db.execute(sql`UPDATE recipes SET deleted_at = now() WHERE id = ${held.recipeId}`);
        }

        await whileHeld(lock, [key], async () => {
            await expect(sweep()).resolves.toBeUndefined();
            expect((await rowOf(id)).state).toBe('pending');
        });
        await sweep();

        expect((await rowOf(id)).state).toBe('failed');
    });

    it('⛔ leaves a job that was tried again after the list was read', async () => {
        const held = await holders();
        const { id } = await job({ state: 'failed', path: 'public', item: held.item, text: 'words', age: '25 hours' });
        const entry = (await readExpiredJobs(pool)).find((listed) => listed.id === id);

        await db.execute(
            sql`UPDATE public_version_jobs SET state = 'pending', state_changed_at = now() WHERE id = ${id}`,
        );
        const client = await pool.connect();

        try {
            if (entry === undefined) {
                throw new Error('the job was not listed');
            }

            await endExpiredJob(client, entry);
        } finally {
            client.release();
        }

        expect(factsOf(await rowOf(id))).toMatchObject({ state: 'pending', texts: KEPT });
        expect((await countsOf(held))?.item).toBe(0);
    });

    /** While `during` runs, the database refuses the `failed` state for jobs of one page. */
    async function refusingPage(pageKey: string, during: () => Promise<void>): Promise<void> {
        await roleDb.asOwner(async (owner) => {
            await owner.query(
                `ALTER TABLE public_version_jobs ADD CONSTRAINT sweep_e2e_refusal
                     CHECK (page_key <> ${pg.escapeLiteral(pageKey)} OR state <> 'failed') NOT VALID`,
            );
        });

        try {
            await during();
        } finally {
            await roleDb.asOwner(async (owner) => {
                await owner.query('ALTER TABLE public_version_jobs DROP CONSTRAINT sweep_e2e_refusal');
            });
        }
    }

    it('⛔ ends the others when the longest overdue job is refused, and says one failed, each tick', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
        const pageKey = `https://example.org/PLANTEDPAGE-${randomUUID()}`;
        const held = await holders();
        const bad = await job({
            state: 'pending',
            path: 'public',
            userId: 'PLANTEDCOOK',
            item: held.item,
            text: 'PLANTEDTEXT',
            pageKey,
            age: '2 hours',
        });
        const others = [
            await job({ state: 'pending', path: 'public', age: '1 hour' }),
            await job({ state: 'pending', path: 'public', age: '30 minutes' }),
        ];

        try {
            await refusingPage(pageKey, async () => {
                for (const tick of [1, 2]) {
                    const failure: unknown = await sweep().then(
                        () => undefined,
                        (error: unknown) => error,
                    );
                    const said = inspect([failure, warn.mock.calls], { depth: null, showHidden: true });

                    expect([tick, failure]).toMatchObject([
                        tick,
                        { failed: 1, kinds: { '23514 sweep_e2e_refusal': 1 } },
                    ]);
                    expect(said).not.toMatch(/PLANTED/u);
                    // The control: the words a refusal carries are found when they are there.
                    expect(said).toContain('sweep_e2e_refusal');
                }

                // Control for the planted words: the database's own error does hold them.
                await expect(
                    db.execute(sql`UPDATE public_version_jobs SET state = 'failed' WHERE id = ${bad.id}`),
                ).rejects.toSatisfy((error: unknown) => inspect(error, { depth: null }).includes('PLANTEDTEXT'));
            });

            expect((await rowOf(bad.id)).state).toBe('pending');
            expect((await countsOf(held))?.item).toBe(0);

            for (const { id } of others) {
                expect((await rowOf(id)).state).not.toBe('pending');
            }
        } finally {
            warn.mockRestore();
            await db.execute(sql`DELETE FROM public_version_jobs WHERE id = ${bad.id}`);
        }
    });

    it('⛔ changes only the count on a recipe: its updated time and version stay', async () => {
        const held = await holders();
        const wholeRecipe = async () =>
            (
                await db.execute<{ row: unknown }>(
                    sql`SELECT to_jsonb(r) AS row FROM recipes r WHERE id = ${held.recipeId}`,
                )
            ).rows.at(0)?.row;
        const before = await wholeRecipe();

        await job({ state: 'pending', path: 'later', privateRecipeId: held.recipeId, age: '11 minutes' });
        await sweep();

        expect(await wholeRecipe()).toStrictEqual({ ...(before as Record<string, unknown>), public_attempts: 1 });
    });
});
