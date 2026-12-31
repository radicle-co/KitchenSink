/**
 * The state table of a public-version writing job: every state, event and attempt count. A pair that is not written here
 * is refused.
 */
import { describe, expect, it } from 'vitest';

import { PUBLIC_VERSION_JOB_STATES, type PublicVersionJobState } from '../jobExpiry.js';
import { transitionOf, type PublicVersionJobEvent } from '../jobTransitions.js';

/** A `Record`, so that a new event does not compile until it is listed. */
const EVENTS = Object.keys({
    claim: true,
    reclaim: true,
    written: true,
    checkRefused: true,
    budgetDenied: true,
    callLost: true,
    expired: true,
    retried: true,
    published: true,
    cancelled: true,
    keptPrivate: true,
    replaced: true,
} satisfies Record<PublicVersionJobEvent, true>) as PublicVersionJobEvent[];

/** The holder's attempts before the event; `undefined` is a job without a holder. */
const ATTEMPTS = [0, 1, 2, 3, undefined] as const;

/** One cell: the next state, `+` when an attempt is spent, `!` when the job is final. `-` is refused. */
type Cells = readonly [string, string, string, string, string];

const each = (cell: string): Cells => [cell, cell, cell, cell, cell];

const ENDED = each('cancelled!');
const RETRIED: Cells = ['pending', 'pending', 'pending', '-', '-'];

const ALLOWED: Readonly<Partial<Record<string, Cells>>> = {
    'pending claim': ['writing+', 'writing+', 'writing+', '-', '-'],
    'writing reclaim': ['writing', 'writing', 'writing', 'writing', '-'],
    'writing written': ['ready', 'ready', 'ready', 'ready', '-'],
    'writing checkRefused': ['pending', 'pending', 'checkRefused', 'checkRefused!', '-'],
    'writing budgetDenied': each('budgetSpent!'),
    'writing callLost': ['failed', 'failed', 'failed', 'failed!', 'failed'],
    'pending expired': ['failed+', 'failed+', 'failed+!', 'failed!', 'failed'],
    'writing expired': ['failed', 'failed', 'failed', 'failed!', 'failed'],
    'ready expired': ENDED,
    'checkRefused expired': ENDED,
    'failed expired': ENDED,
    'ready retried': RETRIED,
    'checkRefused retried': RETRIED,
    'failed retried': RETRIED,
    'ready published': each('published!'),
    ...Object.fromEntries(
        ['pending', 'writing', 'ready', 'checkRefused', 'failed', 'budgetSpent'].flatMap((state) =>
            ['cancelled', 'keptPrivate', 'replaced'].map((event) => [`${state} ${event}`, ENDED] as const),
        ),
    ),
};

function cellOf(state: PublicVersionJobState, event: PublicVersionJobEvent, attempts: number | undefined): string {
    const transition = transitionOf(state, event, attempts);

    if (transition === undefined) {
        return '-';
    }

    return `${transition.state}${transition.spendsAttempt ? '+' : ''}${transition.isFinal ? '!' : ''}`;
}

describe('transitionOf', () => {
    it.each(PUBLIC_VERSION_JOB_STATES.flatMap((state) => EVENTS.map((event) => [state, event] as const)))(
        '%s on %s, for each attempt count',
        (state, event) => {
            expect(ATTEMPTS.map((attempts) => cellOf(state, event, attempts))).toStrictEqual(
                ALLOWED[`${state} ${event}`] ?? each('-'),
            );
        },
    );
});
