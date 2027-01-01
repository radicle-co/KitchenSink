/**
 * `public_version_jobs`: the writing of one public version. A read names the cook who owns the job.
 *
 * @pattern Repository
 */
import { and, eq, inArray, type InferInsertModel, type InferSelectModel } from 'drizzle-orm';

import {
    PUBLIC_VERSION_JOB_STATES,
    PUBLIC_VERSION_LIVE_JOB_STATES,
} from '@kitchensink/recipe-core/public-version/job-expiry';

import type { RecipeDrizzle } from '../../database/client.js';
import { publicVersionJobs } from '../../database/schema/publicVersionJobs.js';
import type { RecipeTx } from '../../database/unitOfWork.js';

export type PublicVersionJobRow = InferSelectModel<typeof publicVersionJobs>;

export type NewPublicVersionJob = Omit<
    InferInsertModel<typeof publicVersionJobs>,
    'id' | 'createdAt' | 'stateChangedAt'
>;

/** `pageTaken`: another live job holds this page, so nothing was written and the transaction goes on. */
export type InsertPublicVersionJobOutcome =
    { readonly kind: 'stored'; readonly id: string } | { readonly kind: 'pageTaken' };

/**
 * The predicate of `public_version_jobs_live_page_idx`. PostgreSQL matches a partial index only when the statement
 * repeats its predicate in literal text, not as bound values.
 */
const LIVE_PAGE_INDEX_PREDICATE = inArray(publicVersionJobs.state, [...PUBLIC_VERSION_LIVE_JOB_STATES]).inlineParams();

/** A stored state that this release does not know. */
export class UnknownJobStateError extends Error {
    public constructor(public readonly jobId: string) {
        super(`Public version job ${jobId} has a state that is not known.`);
        this.name = 'UnknownJobStateError';
        Object.setPrototypeOf(this, UnknownJobStateError.prototype);
    }
}

/** Type guard for {@link UnknownJobStateError}. */
export function isUnknownJobStateError(error: unknown): error is UnknownJobStateError {
    return error instanceof UnknownJobStateError;
}

export class PublicVersionJobDal {
    public constructor(private readonly db: RecipeDrizzle) {}

    /**
     * @param tx - The open transaction of the write that starts the job.
     * @param job - The job.
     * @returns The new job's id, or `pageTaken`.
     * @sideEffect Writes one row.
     */
    public async insert(tx: RecipeTx, job: NewPublicVersionJob): Promise<InsertPublicVersionJobOutcome> {
        const rows = await tx
            .insert(publicVersionJobs)
            .values(job)
            .onConflictDoNothing({ target: publicVersionJobs.pageKey, where: LIVE_PAGE_INDEX_PREDICATE })
            .returning({ id: publicVersionJobs.id });
        const row = rows.at(0);

        return row === undefined ? { kind: 'pageTaken' } : { kind: 'stored', id: row.id };
    }

    /**
     * @param jobId - The job.
     * @param accountId - The cook who asks. Another cook's job is not found.
     * @returns The job, or nothing.
     * @throws {UnknownJobStateError} when the stored state is not one of the known states.
     * @sideEffect Reads the database.
     */
    public async findOwned(jobId: string, accountId: string): Promise<PublicVersionJobRow | undefined> {
        const rows = await this.db
            .select()
            .from(publicVersionJobs)
            .where(and(eq(publicVersionJobs.id, jobId), eq(publicVersionJobs.userId, accountId)))
            .limit(1);
        const row = rows.at(0);

        if (row !== undefined && !PUBLIC_VERSION_JOB_STATES.includes(row.state)) {
            throw new UnknownJobStateError(row.id);
        }

        return row;
    }
}
