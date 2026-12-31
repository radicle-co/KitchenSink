/**
 * `deleteFinishedPublicVersionJobs`: the 7-day retention of a writing job after it ended.
 *
 * Which rows the statement deletes is a claim about the database, proved by the LOCAL e2e
 * (`tests/e2e/import/jobRetention.e2e.test.ts`). This tier pins the statement's shape and the LOOP: bounded batches, a
 * stop at the first short batch, a cap per tick, a time budget, and the total in the log.
 */
import { describe, expect, it, vi } from 'vitest';

import { logger } from '../../common/logger.js';
import type { ExpiryQueryable } from '../../parsing/parseJobExpiry.js';
import {
    JOB_RETENTION_BATCH_SIZE,
    JOB_RETENTION_BATCH_SQL,
    JOB_RETENTION_MAX_BATCHES_PER_TICK,
    JOB_RETENTION_TIME_BUDGET_MS,
    deleteFinishedPublicVersionJobs,
} from '../jobRetention.js';

/** A pool whose successive batches delete the given counts, and which records what it was sent. */
function poolDeleting(...counts: number[]) {
    const query = vi.fn<ExpiryQueryable['query']>().mockResolvedValue({ rows: [] });

    for (const count of counts) {
        query.mockResolvedValueOnce({ rows: Array.from({ length: count }, () => ({})) });
    }

    return { query };
}

describe('the job retention statement', () => {
    it('deletes by the end time alone, 7 days and older, oldest first, skipping a locked row', () => {
        const text = JOB_RETENTION_BATCH_SQL.replace(/\s+/gu, ' ');

        expect(text).toBe(
            "DELETE FROM public_version_jobs WHERE id IN ( SELECT id FROM public_version_jobs WHERE finished_at <= now() - interval '7 days' ORDER BY finished_at LIMIT $1 FOR UPDATE SKIP LOCKED ) RETURNING 1",
        );
    });

    it('takes 100 rows a batch, at most 20 batches and 5 seconds a tick', () => {
        expect([
            JOB_RETENTION_BATCH_SIZE,
            JOB_RETENTION_MAX_BATCHES_PER_TICK,
            JOB_RETENTION_TIME_BUDGET_MS,
        ]).toStrictEqual([100, 20, 5_000]);
    });
});

describe('deleteFinishedPublicVersionJobs', () => {
    it('sends the batch size as the parameter and stops at a short batch', async () => {
        const pool = poolDeleting(100, 99, 100);

        await deleteFinishedPublicVersionJobs(pool);

        expect(pool.query.mock.calls).toStrictEqual([
            [JOB_RETENTION_BATCH_SQL, [100]],
            [JOB_RETENTION_BATCH_SQL, [100]],
        ]);
    });

    it('stops after 20 full batches', async () => {
        const pool = poolDeleting(...Array.from({ length: 30 }, () => 100));

        await deleteFinishedPublicVersionJobs(pool);

        expect(pool.query).toHaveBeenCalledTimes(20);
    });

    it('starts no new batch once 5 seconds have passed', async () => {
        const pool = poolDeleting(100, 100, 100);
        let now = 0;

        await deleteFinishedPublicVersionJobs(pool, () => {
            const read = now;

            now += 2_500;

            return read;
        });

        expect(pool.query).toHaveBeenCalledTimes(2);
    });

    it('logs how many jobs the tick deleted, zero included', async () => {
        const info = vi.spyOn(logger, 'info').mockImplementation(() => undefined);

        try {
            await deleteFinishedPublicVersionJobs(poolDeleting(100, 7));
            await deleteFinishedPublicVersionJobs(poolDeleting(0));

            expect(info.mock.calls.map(([, attributes]) => attributes)).toStrictEqual([
                { deleted: 107 },
                { deleted: 0 },
            ]);
        } finally {
            info.mockRestore();
        }
    });
});
