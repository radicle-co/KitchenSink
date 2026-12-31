/**
 * THE PUBLIC VERSION JOB RETENTION: a writing job is deleted 7 days after it ended (`finished_at`). Only the job goes:
 * its import, item, recipe and source record stay. A job without an end time is never deleted here.
 *
 * DESIGN PATTERN: **Retention sweep** on the band drain's 15-minute tick, as the bulk import purge is (`importPurge.ts`).
 *
 * One statement a batch, on the pool: no transaction of its own and no timeout, because it waits for no row lock
 * (`SKIP LOCKED`) and deletes at most one batch of rows by key. A job another transaction holds goes on a later tick.
 */
import { logger } from '../common/logger.js';
import type { ExpiryQueryable } from '../parsing/parseJobExpiry.js';

/** Jobs deleted per statement. */
export const JOB_RETENTION_BATCH_SIZE = 100;

/** The most batches one tick runs, a hard stop beside the time budget. */
export const JOB_RETENTION_MAX_BATCHES_PER_TICK = 20;

/** How long one tick spends deleting, checked between batches. The tick's steps share the host's 60 seconds. */
export const JOB_RETENTION_TIME_BUDGET_MS = 5_000;

/** One batch, oldest end first. `$1` is the batch size. It returns one row per deleted job, so the rows are the count. */
export const JOB_RETENTION_BATCH_SQL = `
    DELETE FROM public_version_jobs
     WHERE id IN (
         SELECT id FROM public_version_jobs
          WHERE finished_at <= now() - interval '7 days'
          ORDER BY finished_at
          LIMIT $1
            FOR UPDATE SKIP LOCKED
     )
 RETURNING 1
`.trim();

/**
 * Delete the jobs that ended 7 days ago or more, in batches, and log how many.
 *
 * @param pool - The recipe database pool.
 * @param clock - Milliseconds now. Injected so the time budget is testable.
 * @sideEffect Deletes `public_version_jobs` rows and writes a log line.
 */
export async function deleteFinishedPublicVersionJobs(
    pool: ExpiryQueryable,
    clock: () => number = Date.now,
): Promise<void> {
    const startedAt = clock();
    let deleted = 0;

    for (let batch = 0; batch < JOB_RETENTION_MAX_BATCHES_PER_TICK; batch += 1) {
        const { rows } = await pool.query(JOB_RETENTION_BATCH_SQL, [JOB_RETENTION_BATCH_SIZE]);

        deleted += rows.length;

        if (rows.length < JOB_RETENTION_BATCH_SIZE || clock() - startedAt >= JOB_RETENTION_TIME_BUDGET_MS) {
            break;
        }
    }

    logger.info('public version jobs deleted', { deleted });
}
