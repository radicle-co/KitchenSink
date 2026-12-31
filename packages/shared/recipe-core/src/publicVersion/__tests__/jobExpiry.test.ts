/**
 * When a public-version writing job expires, for each state, on each side of each bound.
 */
import { describe, expect, it } from 'vitest';

import {
    JOB_RESTING_WINDOW_MS,
    JOB_WRITING_WINDOW_MS,
    PUBLIC_VERSION_JOB_STATES,
    PUBLIC_VERSION_LIVE_JOB_STATES,
    expiredJobState,
    expiryWrite,
    isFinalJob,
    type PublicVersionJobState,
} from '../jobExpiry.js';

const changedAt = new Date('2027-01-01T12:00:00.000Z');
const after = (milliseconds: number): Date => new Date(changedAt.getTime() + milliseconds);

/** Each state with the state it expires to, and its window; `undefined` for a state that never expires. */
const EXPIRY: Record<PublicVersionJobState, readonly [PublicVersionJobState, number] | undefined> = {
    pending: ['failed', 600_000],
    writing: ['failed', 600_000],
    ready: ['cancelled', 86_400_000],
    checkRefused: ['cancelled', 86_400_000],
    failed: ['cancelled', 86_400_000],
    budgetSpent: undefined,
    cancelled: undefined,
    published: undefined,
};

describe('expiredJobState', () => {
    it('has the two windows of ten minutes and a day', () => {
        expect([JOB_WRITING_WINDOW_MS, JOB_RESTING_WINDOW_MS]).toEqual([600_000, 86_400_000]);
    });

    it('counts pending, writing and ready as live', () => {
        expect([...PUBLIC_VERSION_LIVE_JOB_STATES]).toEqual(['pending', 'writing', 'ready']);
    });

    it.each(PUBLIC_VERSION_JOB_STATES)('%s: unchanged at the bound, expired one millisecond after it', (state) => {
        const rule = EXPIRY[state];
        const same = { state, stateChangedAt: changedAt };

        if (rule === undefined) {
            expect(expiredJobState(state, changedAt, after(365 * 86_400_000))).toStrictEqual(same);

            return;
        }

        const [expired, window] = rule;

        expect(expiredJobState(state, changedAt, after(window))).toStrictEqual(same);
        // The new state began when the window ended, not when somebody looked.
        expect(expiredJobState(state, changedAt, after(window + 1))).toStrictEqual({
            state: expired,
            stateChangedAt: after(window),
        });
        expect(expiredJobState(state, changedAt, after(window + 3_600_000))).toStrictEqual({
            state: expired,
            stateChangedAt: after(window),
        });
    });

    it('takes one step: a job past both windows needs a second call with the first answer', () => {
        const first = expiredJobState('pending', changedAt, after(3 * 86_400_000));
        const second = expiredJobState(first.state, first.stateChangedAt, after(3 * 86_400_000));

        expect([first.state, second]).toStrictEqual([
            'failed',
            { state: 'cancelled', stateChangedAt: after(600_000 + 86_400_000) },
        ]);
    });

    it.each(PUBLIC_VERSION_JOB_STATES)('%s: unchanged when the last change lies after now', (state) => {
        expect(expiredJobState(state, changedAt, after(-2 * 86_400_000))).toStrictEqual({
            state,
            stateChangedAt: changedAt,
        });
    });
});

describe('expiryWrite', () => {
    it.each<[PublicVersionJobState, PublicVersionJobState, number | undefined, number | undefined, boolean]>([
        ['pending', 'failed', 0, 1, false],
        ['pending', 'failed', 1, 2, false],
        ['pending', 'failed', 2, 3, true],
        ['pending', 'failed', 3, 3, true],
        ['writing', 'failed', 1, 1, false],
        ['writing', 'failed', 3, 3, true],
        ['pending', 'failed', undefined, undefined, false],
        ['writing', 'failed', undefined, undefined, false],
        ['ready', 'cancelled', 1, 1, true],
        ['checkRefused', 'cancelled', 1, 1, true],
        ['failed', 'cancelled', undefined, undefined, true],
    ])('%s to %s with %s attempts: %s attempts, final %s', (from, to, held, attempts, isFinal) => {
        expect(expiryWrite(from, to, held)).toStrictEqual({ attempts, isFinal });
    });
});

describe('isFinalJob', () => {
    it.each<[PublicVersionJobState, boolean, boolean, boolean]>([
        ['pending', false, false, false],
        ['writing', false, false, false],
        ['ready', false, false, false],
        ['checkRefused', false, true, false],
        ['failed', false, true, false],
        ['budgetSpent', true, true, true],
        ['cancelled', true, true, true],
        ['published', true, true, true],
    ])('%s: final with 2 attempts %s, with 3 %s, without a holder %s', (state, two, three, none) => {
        expect([isFinalJob(state, 2), isFinalJob(state, 3), isFinalJob(state, undefined)]).toStrictEqual([
            two,
            three,
            none,
        ]);
    });
});
