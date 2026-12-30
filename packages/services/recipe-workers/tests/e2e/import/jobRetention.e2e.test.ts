/**
 * The public version job retention against a REAL Postgres, as the SERVICE role (`recipe_app`, ADR-0039).
 *
 * What a unit test over a fake pool cannot prove:
 *
 *  - the 7-day edge is on the right side of `finished_at`, to the second (kills: `<` for `<=`);
 *  - a job without an end time is never deleted, however old it is;
 *  - a job another transaction holds is skipped, not waited for, and goes on the next run (kills: no `SKIP LOCKED`);
 *  - the job goes alone: its import, item, draft, recipe and source record stay;
 *  - the worker's role holds the DELETE right.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { sql } from 'drizzle-orm';
import pg from 'pg';

import {
    JOB_RETENTION_BATCH_SIZE,
    JOB_RETENTION_BATCH_SQL,
    deleteFinishedPublicVersionJobs,
} from '../../../src/import/jobRetention.js';
import { insertPublicVersionJob } from '../insertPublicVersionJob.js';
import { recipeWorkersDb } from '../roleDb.js';

const roleDb = recipeWorkersDb();
const USER = '01JJOBRETENTIONE2E000000A0';

describe('public version job retention (LOCAL e2e)', () => {
    let pool: pg.Pool;
    let db: NodePgDatabase;

    beforeAll(() => {
        // A statement that waits on a lock fails here instead of hanging the suite.
        pool = new pg.Pool({ connectionString: roleDb.appUrl, options: '-c statement_timeout=5000' });
        db = drizzle(pool);
    });

    afterEach(async () => {
        await db.execute(sql`DELETE FROM public_version_jobs WHERE user_id = ${USER}`);
        await db.execute(sql`DELETE FROM recipe_imports WHERE user_id = ${USER}`);
        await db.execute(sql`DELETE FROM recipes WHERE owner_id = ${USER}`);
    });

    afterAll(async () => {
        await pool.end();
    });

    /** Which of the given jobs are still there. */
    async function left(ids: readonly string[]): Promise<string[]> {
        const { rows } = await db.execute<{ id: string }>(sql`SELECT id FROM public_version_jobs WHERE id IN ${ids}`);

        return rows.map((row) => row.id);
    }

    function ended(finishedAgo: string): Promise<{ id: string }> {
        return insertPublicVersionJob(db, { userId: USER, state: 'published', path: 'public', finishedAgo });
    }

    it('⛔ deletes a job that ended exactly 7 days ago and keeps one a second short of it', async () => {
        const client = await pool.connect();

        try {
            // One transaction, so `now()` is the same for the insert and the statement: the edge is exact.
            await client.query('BEGIN');
            const inside = drizzle(client);
            const exact = await insertPublicVersionJob(inside, {
                userId: USER,
                state: 'published',
                path: 'public',
                finishedAgo: '7 days',
            });
            const short = await insertPublicVersionJob(inside, {
                userId: USER,
                state: 'published',
                path: 'public',
                finishedAgo: '6 days 23 hours 59 minutes 59 seconds',
            });

            await client.query(JOB_RETENTION_BATCH_SQL, [JOB_RETENTION_BATCH_SIZE]);

            const { rows } = await inside.execute<{ id: string }>(
                sql`SELECT id FROM public_version_jobs WHERE id IN ${[exact.id, short.id]}`,
            );

            expect(rows.map((row) => row.id)).toStrictEqual([short.id]);
        } finally {
            await client.query('ROLLBACK');
            client.release();
        }
    });

    it('keeps a failed job without an end time, however old it is', async () => {
        const job = await insertPublicVersionJob(db, { userId: USER, state: 'failed', path: 'public', age: '40 days' });

        await deleteFinishedPublicVersionJobs(pool);

        expect(await left([job.id])).toStrictEqual([job.id]);
    });

    it('⛔ skips a job another transaction holds, deletes the others, and deletes it on the next run', async () => {
        const held = await ended('8 days');
        const free = await ended('8 days');
        const holder = await pool.connect();

        try {
            await holder.query('BEGIN');
            await holder.query('SELECT 1 FROM public_version_jobs WHERE id = $1 FOR UPDATE', [held.id]);

            await deleteFinishedPublicVersionJobs(pool);

            expect(await left([held.id, free.id])).toStrictEqual([held.id]);
        } finally {
            await holder.query('ROLLBACK');
            holder.release();
        }

        await deleteFinishedPublicVersionJobs(pool);

        expect(await left([held.id])).toStrictEqual([]);
    });

    it('⛔ deletes the job alone: the import, its item with the draft, the recipe and the source record stay', async () => {
        const { rows: imports } = await db.execute<{ id: string }>(sql`
            INSERT INTO recipe_imports (user_id, expected_total, match_mode, visibility)
            VALUES (${USER}, 1, 'review', 'private') RETURNING id
        `);
        const importId = imports.at(0)?.id ?? '';

        await db.execute(sql`
            INSERT INTO recipe_import_items (import_id, ordinal, title, payload)
            VALUES (${importId}, 0, 'Soup', '{"steps":["Boil"]}')
        `);

        const { rows: recipes } = await db.execute<{ id: string }>(sql`
            INSERT INTO recipes (owner_id, title, description, prep_time_minutes, cook_time_minutes, total_time_minutes,
                                 servings, visibility, source_type, status)
            VALUES (${USER}, 'Private copy', '', 1, 1, 2, 1, 'private', 'user_created', 'draft') RETURNING id
        `);
        const recipeId = recipes.at(0)?.id ?? '';
        const job = await insertPublicVersionJob(db, {
            userId: USER,
            state: 'published',
            path: 'both',
            finishedAgo: '8 days',
            item: { importId, ordinal: 0 },
            privateRecipeId: recipeId,
        });
        const around = () =>
            db.execute(sql`
                SELECT (SELECT to_jsonb(i) FROM recipe_imports i WHERE id = ${importId}) AS import,
                       (SELECT to_jsonb(it) FROM recipe_import_items it WHERE import_id = ${importId}) AS item,
                       (SELECT to_jsonb(r) FROM recipes r WHERE id = ${recipeId}) AS recipe,
                       (SELECT to_jsonb(s) FROM recipe_source_records s WHERE id = ${job.sourceRecordId}) AS record
            `);
        const before = (await around()).rows;

        await deleteFinishedPublicVersionJobs(pool);

        expect(await left([job.id])).toStrictEqual([]);
        expect((await around()).rows).toStrictEqual(before);
        expect(Object.values(before[0] ?? {})).not.toContain(null);
    });
});
