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
/** How many times a public version may be tried for one holder (the import item or the private recipe). */
export const MAX_PUBLIC_ATTEMPTS = 3;

/** A job's state and the time that state began. */
export interface PublicVersionJobStanding {
    readonly state: PublicVersionJobState;
    readonly stateChangedAt: Date;
}

/**
 * Where a job stands at `now`, from its stored state and the time that state began. Pure. Reads, writes and the sweep
 * are to share it.
 *
 * Past the bound it answers the next state and the moment at which the window ended, so what becomes of a job does not
 * depend on when somebody looked. Else it answers what came in. It takes ONE step: a job past both windows needs a second
 * call with the first answer.
 *
 * ⚠️ The caller writes BOTH values, the state and `state_changed_at`, and the rest of what the expiry owes, as
 * `specs/003B-public-rewrite/data-model.md`, "State transitions", lists. A part of it that a CHECK enforces: empty
 * `refusal`, and on the way to `cancelled` set `finished_at` and empty `source_steps`, `facts_snapshot` and `output`.
 *
 * @param state - The stored state.
 * @param stateChangedAt - When the job entered it.
 * @param now - The clock of the caller.
 * @returns The state after expiry and when it began; the inputs themselves at or before the bound.
 */
export function expiredJobState(
    state: PublicVersionJobState,
    stateChangedAt: Date,
    now: Date,
): PublicVersionJobStanding {
    const after = (window: number, next: PublicVersionJobState): PublicVersionJobStanding =>
        now.getTime() - stateChangedAt.getTime() > window
            ? { state: next, stateChangedAt: new Date(stateChangedAt.getTime() + window) }
            : { state, stateChangedAt };

    switch (state) {
        case 'pending':
        case 'writing':
            return after(JOB_WRITING_WINDOW_MS, 'failed');
        case 'ready':
        case 'checkRefused':
        case 'failed':
            return after(JOB_RESTING_WINDOW_MS, 'cancelled');
        case 'budgetSpent':
        case 'cancelled':
        case 'published':
            return { state, stateChangedAt };
    }
}
