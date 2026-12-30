/**
 * THE PUBLIC VERSION JOB SWEEP: ends the writing jobs whose time is over, so that a job nobody reads does not keep its
 * page closed for other cooks, or a cook's text for longer than promised. The rule is recipe-core's `expiredJobState`,
 * the same one reads are to use; what a write owes is `specs/003B-public-rewrite/data-model.md`, "State transitions".
 *
 * DESIGN PATTERN: **Retention sweep** on the band drain's 15-minute tick, one **Unit of Work** for each job, and a pure
 * policy ({@link expiryWrite}) for what that unit writes.
 *
 * ## One tick
 *
 * One read lists the expired jobs, the longest overdue first; its first row is the age that is published, before anything
 * changes. Then each job is ended in a transaction of its own: its holder (the import item or the private recipe, by
 * `path`) is locked first and the job second, both with `SKIP LOCKED`, and the expiry is looked at again under the lock.
 * A locked row means a job somebody else is working on: it is left for a later tick and is not a failure. A job past both
 * of its windows takes two ticks.
 *
 * ## Errors
 *
 * ⛔ NO ERROR OF A JOB'S TRANSACTION LEAVES THIS MODULE. A refused write's `detail` holds the whole row: the cook's text,
 * the page key and the cook's id. A failed job is rolled back and counted by kind, and at the end the step throws ONE
 * {@link PublicVersionSweepError} with no `cause`. The exception is on purpose: an error of the read of the list, or of
 * taking a connection, leaves as it is, because it holds no row, and then no job can end in that tick.
 */
import pg from 'pg';

import {
    MAX_PUBLIC_ATTEMPTS,
    PUBLIC_VERSION_JOB_STATES,
    expiredJobState,
    type PublicVersionJobPath,
    type PublicVersionJobState,
} from '@kitchensink/recipe-core/public-version/job-expiry';

import { logger } from '../common/logger.js';
import type { EmfMetric } from '../common/metrics.js';
import type { ExpiryQueryable } from '../parsing/parseJobExpiry.js';
import type { ImportPurgePool } from './importPurge.js';

/**
 * The sweep's metric.
 *
 * ⛔ Both MUST EQUAL the namespace and metric name of `PublicVersionJobSweepBehindAlarm` in
 * `infra/lib/RecipeWorkersStack.ts`: a divergence fails nothing at deploy time and leaves the alarm quiet for good.
 */
const METRIC_NAMESPACE = 'Commise/PublicVersion';
const OLDEST_EXPIRED_METRIC_NAME = 'OldestExpiredPublicVersionJobSeconds';

/** The most jobs one tick reads and tries. */
const SWEEP_MAX_JOBS = 1_000;

/** How long one tick spends ending jobs, checked between two jobs. The tick's steps share the host's 60 seconds. */
const SWEEP_TIME_BUDGET_MS = 5_000;

/** How many failed jobs the warning names, so that an operator can find one. */
const LOGGED_JOB_IDS = 5;

/** A moment far past every window, to ask the rule which states expire at all. */
const FAR_FUTURE = new Date(8_000_000_000_000_000);

/** Each state that can expire with its window, as the rule itself answers. */
const EXPIRY_WINDOWS = PUBLIC_VERSION_JOB_STATES.flatMap((state) => {
    const next = expiredJobState(state, new Date(0), FAR_FUTURE);

    return next.state === state ? [] : [{ state, windowMs: next.stateChangedAt.getTime() }];
});

/** One row of the list of expired jobs. */
export interface ExpiredJob {
    readonly id: string;
    readonly path: PublicVersionJobPath;
    readonly import_item_import_id: string | null;
    readonly import_item_ordinal: number | null;
    readonly private_recipe_id: string | null;
    /** How long past its bound the job is. `numeric` arrives as text. */
    readonly overdue_seconds: number | string;
}

/**
 * What an expiry writes beside the new state.
 *
 * @param from - The state that expired.
 * @param to - The state it becomes.
 * @param holderAttempts - The attempts the holder has used, or `undefined` when the job has no holder.
 * @returns The holder's attempts afterwards (an expiry from `pending` uses one), and whether the job ends for good: then
 *   its text goes and it gets an end time.
 */
export function expiryWrite(
    from: PublicVersionJobState,
    to: PublicVersionJobState,
    holderAttempts: number | undefined,
): { attempts: number | undefined; isFinal: boolean } {
    const attempts =
        from === 'pending' && holderAttempts !== undefined
            ? Math.min(holderAttempts + 1, MAX_PUBLIC_ATTEMPTS)
            : holderAttempts;

    return { attempts, isFinal: to === 'cancelled' || attempts === MAX_PUBLIC_ATTEMPTS };
}

/** The step's one failure. Its message is fixed, and it carries counts and kinds only. */
class PublicVersionSweepError extends Error {
    constructor(
        readonly failed: number,
        readonly kinds: Readonly<Record<string, number>>,
    ) {
        super('public version job sweep could not end every expired job');
        this.name = 'PublicVersionSweepError';
        Object.setPrototypeOf(this, PublicVersionSweepError.prototype);
    }
}

/**
 * @param error - Anything thrown.
 * @returns Whether it is the sweep's own failure.
 */
export function isPublicVersionSweepError(error: unknown): error is PublicVersionSweepError {
    return error instanceof PublicVersionSweepError;
}

/**
 * The expired jobs, the longest overdue first, by the database's clock. It takes no lock.
 *
 * @param db - The recipe database.
 * @returns At most {@link SWEEP_MAX_JOBS} rows.
 * @sideEffect Reads `public_version_jobs`.
 */
export async function readExpiredJobs(db: ExpiryQueryable): Promise<ExpiredJob[]> {
    const { rows } = await db.query(
        `SELECT job.id, job.path, job.import_item_import_id, job.import_item_ordinal, job.private_recipe_id,
                EXTRACT(EPOCH FROM now() - job.state_changed_at) - expiry.window_ms / 1000 AS overdue_seconds
           FROM public_version_jobs job
           JOIN unnest($1::text[], $2::float8[]) AS expiry (state, window_ms) ON expiry.state = job.state
          WHERE job.state_changed_at < now() - expiry.window_ms * interval '1 millisecond'
          ORDER BY overdue_seconds DESC, job.id
          LIMIT $3`,
        [EXPIRY_WINDOWS.map((window) => window.state), EXPIRY_WINDOWS.map((window) => window.windowMs), SWEEP_MAX_JOBS],
    );

    return rows as ExpiredJob[];
}

/** The holder's row, locked: its attempts, and how to write them back. */
interface LockedHolder {
    /** `undefined` when the job has no holder. */
    readonly attempts: number | undefined;
    readonly save: (attempts: number) => Promise<unknown>;
}

const NO_HOLDER: LockedHolder = { attempts: undefined, save: async () => Promise.resolve() };

/**
 * Lock the job's holder. A private recipe that was deleted is no holder, which is known only once its row is locked.
 *
 * @returns The holder, or `undefined` when its row is held by somebody else (or was deleted a moment ago).
 * @sideEffect Locks one row of `recipe_import_items` or `recipes`.
 */
async function lockHolder(client: ExpiryQueryable, job: ExpiredJob): Promise<LockedHolder | undefined> {
    if (job.path === 'public') {
        const key = [job.import_item_import_id, job.import_item_ordinal];

        if (job.import_item_import_id === null) {
            return NO_HOLDER;
        }

        const { rows } = await client.query(
            `SELECT public_attempts FROM recipe_import_items WHERE import_id = $1 AND ordinal = $2
                FOR UPDATE SKIP LOCKED`,
            key,
        );
        const item = rows[0] as { public_attempts: number } | undefined;

        return (
            item && {
                attempts: item.public_attempts,
                save: (attempts) =>
                    client.query(
                        `UPDATE recipe_import_items SET public_attempts = $3 WHERE import_id = $1 AND ordinal = $2`,
                        [...key, attempts],
                    ),
            }
        );
    }

    if (job.private_recipe_id === null) {
        return NO_HOLDER;
    }

    const { rows } = await client.query(
        `SELECT public_attempts, deleted_at FROM recipes WHERE id = $1 FOR UPDATE SKIP LOCKED`,
        [job.private_recipe_id],
    );
    const recipe = rows[0] as { public_attempts: number; deleted_at: Date | null } | undefined;

    if (recipe === undefined) {
        return undefined;
    }

    if (recipe.deleted_at !== null) {
        return NO_HOLDER;
    }

    return {
        attempts: recipe.public_attempts,
        // The count alone: `updated_at` and the version stay, so the cook's list and open edit are not touched.
        save: (attempts) =>
            client.query(`UPDATE recipes SET public_attempts = $2 WHERE id = $1`, [job.private_recipe_id, attempts]),
    };
}

/** Lock the holder, then the job, look at the expiry again, and write what it owes. */
async function applyExpiry(client: ExpiryQueryable, job: ExpiredJob): Promise<void> {
    const holder = await lockHolder(client, job);

    if (holder === undefined) {
        return;
    }

    const { rows } = await client.query(
        `SELECT state, state_changed_at, now() AS now FROM public_version_jobs WHERE id = $1 FOR UPDATE SKIP LOCKED`,
        [job.id],
    );
    const stored = rows[0] as { state: PublicVersionJobState; state_changed_at: Date; now: Date } | undefined;

    if (stored === undefined) {
        return;
    }

    const next = expiredJobState(stored.state, stored.state_changed_at, stored.now);

    if (next.state === stored.state) {
        return;
    }

    const { attempts, isFinal } = expiryWrite(stored.state, next.state, holder.attempts);

    if (attempts !== undefined && attempts !== holder.attempts) {
        await holder.save(attempts);
    }

    await client.query(
        `UPDATE public_version_jobs
            SET state = $2, state_changed_at = $3, refusal = NULL,
                source_steps = CASE WHEN $4 THEN NULL ELSE source_steps END,
                facts_snapshot = CASE WHEN $4 THEN NULL ELSE facts_snapshot END,
                output = CASE WHEN $4 THEN NULL ELSE output END,
                finished_at = CASE WHEN $4 THEN COALESCE(finished_at, now()) ELSE finished_at END
          WHERE id = $1`,
        [job.id, next.state, next.stateChangedAt, isFinal],
    );
}

/**
 * End one job in one transaction. A job that somebody holds, or that moved on since it was listed, is left as it is.
 *
 * @param client - A connection of its own for the transaction.
 * @param job - The listed job.
 * @throws the write's error after a rollback; an `AggregateError` of it and the rollback's error when the rollback fails,
 *   and then the connection is broken.
 * @sideEffect Writes the job, and its holder's attempts.
 */
export async function endExpiredJob(client: ExpiryQueryable, job: ExpiredJob): Promise<void> {
    try {
        // Inside, so that a connection that is already dead fails the rollback too and is reported as broken.
        await client.query('BEGIN', []);
        await applyExpiry(client, job);
        await client.query('COMMIT', []);
    } catch (error) {
        try {
            await client.query('ROLLBACK', []);
        } catch (rollbackFailure) {
            throw new AggregateError([error, rollbackFailure], 'ending a job failed, and so did its rollback', {
                cause: rollbackFailure,
            });
        }

        throw error;
    }
}

/** What a failure is counted as: the database's code and constraint, else the error's class. Never a message. */
function kindOf(error: unknown): string {
    if (error instanceof pg.DatabaseError) {
        return [error.code, error.constraint].filter(Boolean).join(' ');
    }

    return `unknown:${error instanceof Error ? error.constructor.name : typeof error}`;
}

/** Why a job could not be ended, and whether the connection that tried is still usable. */
interface JobFailure {
    readonly kind: string;
    readonly broken: boolean;
}

/**
 * End one job, and answer a failure as a value, so the other jobs still end.
 *
 * @sideEffect Ends the job (see {@link endExpiredJob}).
 */
async function tryEndJob(client: ExpiryQueryable, job: ExpiredJob): Promise<JobFailure | undefined> {
    try {
        await endExpiredJob(client, job);

        return undefined;
    } catch (error) {
        // `endExpiredJob` throws an AggregateError only when its rollback failed, with the job's own error first.
        return {
            kind: kindOf(error instanceof AggregateError ? error.errors[0] : error),
            broken: error instanceof AggregateError,
        };
    }
}

/**
 * End each listed job until the time budget is used.
 *
 * @throws {PublicVersionSweepError} when a job could not be ended.
 * @sideEffect Ends jobs (see {@link endExpiredJob}), and logs a warning when one failed.
 */
async function endExpiredJobs(pool: ImportPurgePool, jobs: readonly ExpiredJob[], clock: () => number): Promise<void> {
    const startedAt = clock();
    const client = await pool.connect();
    const failedIds: string[] = [];
    const kinds = new Map<string, number>();
    let broken = false;

    try {
        for (const job of jobs) {
            const failure = await tryEndJob(client, job);

            if (failure !== undefined) {
                broken = failure.broken;
                kinds.set(failure.kind, (kinds.get(failure.kind) ?? 0) + 1);
                failedIds.push(job.id);
            }

            if (broken || clock() - startedAt >= SWEEP_TIME_BUDGET_MS) {
                break;
            }
        }
    } finally {
        // A connection whose rollback failed is destroyed, not handed back to the pool in an unknown state.
        client.release(broken);
    }

    if (failedIds.length > 0) {
        const counts = Object.fromEntries(kinds);

        logger.warn('public version jobs could not be ended', {
            failed: failedIds.length,
            kinds: counts,
            jobIds: failedIds.slice(0, LOGGED_JOB_IDS),
        });

        throw new PublicVersionSweepError(failedIds.length, counts);
    }
}

/**
 * The sweep's step on the tick: publish how long the most overdue job has been past its bound, then end the expired jobs.
 *
 * @param deps - The recipe pool, this deploy's stage, the metric sink, and milliseconds now (injected for the budget).
 * @sideEffect Reads and writes `public_version_jobs`, writes holders' attempts, one EMF line and log lines.
 */
export async function runPublicVersionSweep(deps: {
    readonly pool: ImportPurgePool;
    readonly stage: string;
    readonly emit: (metric: EmfMetric) => void;
    readonly clock?: () => number;
}): Promise<void> {
    const jobs = await readExpiredJobs(deps.pool);

    deps.emit({
        namespace: METRIC_NAMESPACE,
        name: OLDEST_EXPIRED_METRIC_NAME,
        unit: 'Seconds',
        stage: deps.stage,
        value: Number(jobs.at(0)?.overdue_seconds ?? 0),
    });

    if (jobs.length > 0) {
        await endExpiredJobs(deps.pool, jobs, deps.clock ?? Date.now);
    }
}
