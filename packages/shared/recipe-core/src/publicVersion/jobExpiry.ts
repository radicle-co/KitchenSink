/**
 * The closed lists of a public-version writing job, and when a job expires. The service and the worker share them.
 */

/** The states of a job; `public_version_jobs.state` holds the same list. */
export const PUBLIC_VERSION_JOB_STATES = [
    'pending',
    'writing',
    'ready',
    'checkRefused',
    'budgetSpent',
    'failed',
    'cancelled',
    'published',
] as const;
/** What a job writes: the public version only, it beside a private copy, or later from a saved copy. */
export const PUBLIC_VERSION_JOB_PATHS = ['public', 'both', 'later'] as const;
/** Why the check refused a written text. */
export const PUBLIC_VERSION_JOB_REFUSALS = ['factMissing', 'factAdded', 'tooSimilar', 'unreadable'] as const;

export type PublicVersionJobState = (typeof PUBLIC_VERSION_JOB_STATES)[number];
export type PublicVersionJobPath = (typeof PUBLIC_VERSION_JOB_PATHS)[number];
export type PublicVersionJobRefusal = (typeof PUBLIC_VERSION_JOB_REFUSALS)[number];

/** The states of which at most one job exists for each page. */
export const PUBLIC_VERSION_LIVE_JOB_STATES = [
    'pending',
    'writing',
    'ready',
] as const satisfies readonly PublicVersionJobState[];

/** How long a `pending` or `writing` job may take. */
export const JOB_WRITING_WINDOW_MS = 10 * 60 * 1000;
/** How long a `ready`, `checkRefused` or `failed` job waits for the cook. */
export const JOB_RESTING_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * The state a job is in at `now`, from its stored state and the time that state began. Pure. Reads, writes and the
 * sweep are to share it.
 *
 * ⚠️ What the write that follows an expiry must do is listed in `specs/003B-public-rewrite/data-model.md`, "State
 * transitions". It also sets `state_changed_at`. A part of it that a CHECK enforces: empty `refusal`, and on the way to
 * `cancelled` set `finished_at` and empty `source_steps`, `facts_snapshot` and `output`.
 *
 * @param state - The stored state.
 * @param stateChangedAt - When the job entered it.
 * @param now - The clock of the caller.
 * @returns The state after expiry; `state` itself at or before the bound.
 */
export function expiredJobState(state: PublicVersionJobState, stateChangedAt: Date, now: Date): PublicVersionJobState {
    const age = now.getTime() - stateChangedAt.getTime();

    switch (state) {
        case 'pending':
        case 'writing':
            return age > JOB_WRITING_WINDOW_MS ? 'failed' : state;
        case 'ready':
        case 'checkRefused':
        case 'failed':
            return age > JOB_RESTING_WINDOW_MS ? 'cancelled' : state;
        case 'budgetSpent':
        case 'cancelled':
        case 'published':
            return state;
    }
}
