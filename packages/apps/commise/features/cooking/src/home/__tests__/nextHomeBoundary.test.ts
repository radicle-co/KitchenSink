import { describe, expect, it } from 'vitest';

import {
    HOUR,
    T0,
    iso,
    makeCookingEntry,
    makePausedTimer,
    makeRinging,
    makeRunning,
} from '../../__fixtures__/makeKept.js';
import type { HomeSession } from '../homeSessions.js';
import { nextHomeBoundary } from '../nextHomeBoundary.js';

const sessionOf = (timers: HomeSession['timers'] = [], lastTouch = T0, recipeId = 'r1'): HomeSession => ({
    recipeId,
    entry: makeCookingEntry({ lastTouch: iso(lastTouch) }),
    timers,
});

describe('nextHomeBoundary (R5, KTD8)', () => {
    it('is undefined with no session', () => {
        expect(nextHomeBoundary([], T0)).toBeUndefined();
    });

    it.each([
        [89_000, 29_000],
        [61_000, 1_000],
        [60_000, 60_000],
        [30_000, 30_000],
        [5 * 60_000, 60_000],
    ])('with %i ms left, the shown minutes change %i ms from now', (left, wait) => {
        expect(nextHomeBoundary([sessionOf([makeRunning(1, T0 + left)])], T0)).toBe(T0 + wait);
    });

    it('takes a session end that comes first, including a session with no card drawn', () => {
        const sessions = [sessionOf(), sessionOf([], T0 - 23 * HOUR - 59 * 60_000 - 30_000, 'r2')];

        expect(nextHomeBoundary(sessions, T0)).toBe(T0 + 30_000);
    });

    it.each([
        ['paused', makePausedTimer(1, 90_000)],
        ['ringing', makeRinging(1, T0)],
        ['ended and not yet rung', makeRunning(1, T0)],
    ])('a %s timer never wakes the clock', (_name, timer) => {
        const next = nextHomeBoundary([sessionOf([timer])], T0);

        expect(next).toBe(T0 + 24 * HOUR);
    });
});
