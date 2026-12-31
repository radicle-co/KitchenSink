/**
 * The closed lists of a public-version writing job. The contract, the service and the worker share them.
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
