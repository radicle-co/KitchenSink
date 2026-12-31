/**
 * The state table of a public-version writing job: which event moves which state, and what the move owes. What an
 * expiry does and when a job ends for good come from `jobExpiry.ts`.
 *
 * @pattern State
 */
import { MAX_PUBLIC_ATTEMPTS, expiryRuleOf, expiryWrite, isFinalJob, type PublicVersionJobState } from './jobExpiry.js';

/**
 * What can happen to a job. `claim` takes a waiting job and `reclaim` takes it again after its lease; `callLost` is a
 * claimed attempt that ended without a text, whether or not a writer call was billed; `replaced` is a new job, or a
 * save, taking its place.
 */
export type PublicVersionJobEvent =
    | 'claim'
    | 'reclaim'
    | 'written'
    | 'checkRefused'
    | 'budgetDenied'
    | 'callLost'
    | 'expired'
    | 'retried'
    | 'published'
    | 'cancelled'
    | 'keptPrivate'
    | 'replaced';

/**
 * What a move writes. The caller also writes `state_changed_at`: unchanged on `reclaim`, the end of the window on
 * `expired` (`expiredJobState`), else now. `refusal` only with the state `checkRefused`, else empty.
 */
export interface PublicVersionJobTransition {
    readonly state: PublicVersionJobState;
    /** The holder has used one attempt more. */
    readonly spendsAttempt: boolean;
    /** The job ends for good: its text goes, and it gets an end time if it has none. */
    readonly isFinal: boolean;
}

/** How many attempts are used up without the cook asking: a refused text before that is written once more. */
const AUTOMATIC_ATTEMPTS = 2;

/** One row of the table: the states an event moves, what it asks of the holder, and where it leads. */
interface Rule {
    readonly from: readonly PublicVersionJobState[];
    readonly allows: (holderAttempts: number | undefined) => boolean;
    readonly to: (holderAttempts: number | undefined) => PublicVersionJobState;
}

const anyHolder = (): boolean => true;
const hasHolder = (attempts: number | undefined): boolean => attempts !== undefined;
const hasAttemptLeft = (attempts: number | undefined): boolean =>
    attempts !== undefined && attempts < MAX_PUBLIC_ATTEMPTS;

const ENDS: Rule = {
    from: ['pending', 'writing', 'ready', 'checkRefused', 'failed', 'budgetSpent'],
    allows: anyHolder,
    to: () => 'cancelled',
};

const RULES: Readonly<Record<Exclude<PublicVersionJobEvent, 'expired'>, Rule>> = {
    claim: { from: ['pending'], allows: hasAttemptLeft, to: () => 'writing' },
    reclaim: { from: ['writing'], allows: hasHolder, to: () => 'writing' },
    // A result for a job whose holder is gone is dropped.
    written: { from: ['writing'], allows: hasHolder, to: () => 'ready' },
    checkRefused: {
        from: ['writing'],
        allows: hasHolder,
        to: (attempts) => (Number(attempts) < AUTOMATIC_ATTEMPTS ? 'pending' : 'checkRefused'),
    },
    budgetDenied: { from: ['writing'], allows: anyHolder, to: () => 'budgetSpent' },
    callLost: { from: ['writing'], allows: anyHolder, to: () => 'failed' },
    retried: { from: ['ready', 'checkRefused', 'failed'], allows: hasAttemptLeft, to: () => 'pending' },
    published: { from: ['ready'], allows: anyHolder, to: () => 'published' },
    cancelled: ENDS,
    keptPrivate: ENDS,
    replaced: ENDS,
};

/**
 * One move of a job. Pure.
 *
 * ⚠️ `expired` says what the end of the state's window does, not whether the window is over: `expiredJobState` says that.
 *
 * @param state - The stored state.
 * @param event - What happened.
 * @param holderAttempts - The attempts the holder has used before this event, or `undefined` when the job has no holder.
 * @returns What to write, or `undefined` when the table refuses the move.
 */
export function transitionOf(
    state: PublicVersionJobState,
    event: PublicVersionJobEvent,
    holderAttempts: number | undefined,
): PublicVersionJobTransition | undefined {
    if (event === 'expired') {
        const expiry = expiryRuleOf(state);

        if (expiry === undefined) {
            return undefined;
        }

        const { attempts, isFinal } = expiryWrite(state, expiry.next, holderAttempts);

        return { state: expiry.next, spendsAttempt: attempts !== holderAttempts, isFinal };
    }

    const rule = RULES[event];

    if (!rule.from.includes(state) || !rule.allows(holderAttempts)) {
        return undefined;
    }

    const next = rule.to(holderAttempts);

    return { state: next, spendsAttempt: event === 'claim', isFinal: isFinalJob(next, holderAttempts) };
}
