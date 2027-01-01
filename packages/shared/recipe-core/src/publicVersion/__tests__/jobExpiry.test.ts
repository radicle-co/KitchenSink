/**
 * When a public-version writing job expires, for each state, on each side of each bound.
 */
import { describe, expect, it } from 'vitest';

import { JOB_RESTING_WINDOW_MS, JOB_WRITING_WINDOW_MS, expiredJobState } from '../jobExpiry.js';
import { PUBLIC_VERSION_JOB_STATES, PUBLIC_VERSION_LIVE_JOB_STATES, type PublicVersionJobState } from '../jobStates.js';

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
