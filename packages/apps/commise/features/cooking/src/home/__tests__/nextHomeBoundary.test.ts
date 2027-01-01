import { describe, expect, it } from 'vitest';

import {
    HOUR,
    T0,
    iso,
    makeCooking,
    makeEnded,
    makePaused,
    makeTimer,
    timerId,
} from '@commise/features-recipes/testing/session';
import type { HomeSession } from '../homeSessions.js';
import { nextHomeBoundary } from '../nextHomeBoundary.js';

const sessionOf = (timers: HomeSession['timers'] = [], lastTouch = T0, recipeId = 'r1'): HomeSession => ({
    recipeId,
    entry: makeCooking({ lastTouch: iso(lastTouch) }),
    timers,
});

const running = (endsAt: number, n = 1) => makeTimer({ id: timerId(n), ordinal: n, endsAt: iso(endsAt) });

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
        expect(nextHomeBoundary([sessionOf([running(T0 + left)])], T0)).toBe(T0 + wait);
    });

    it('takes a session end that comes first, including a session with no card drawn', () => {
        const sessions = [sessionOf(), sessionOf([], T0 - 23 * HOUR - 59 * 60_000 - 30_000, 'r2')];

        expect(nextHomeBoundary(sessions, T0)).toBe(T0 + 30_000);
    });

    it.each([
        ['paused', makePaused({ remainingMs: 90_000 })],
        ['ringing', makeEnded('ringing', { endedAt: iso(T0) })],
        ['silenced or ended while away', makeEnded('endedAway', { endedAt: iso(T0) })],
        ['ended and not yet rung', running(T0)],
    ])('a %s timer never wakes the clock', (_name, timer) => {
        const next = nextHomeBoundary([sessionOf([timer])], T0);

        expect(next).toBe(T0 + 24 * HOUR);
    });

    it('counts a session’s end from its timer’s end, not from the last touch', () => {
        const session = sessionOf([running(T0 + 2 * HOUR)]);

        expect(nextHomeBoundary([session], T0 + 25 * HOUR)).toBe(T0 + 26 * HOUR);
    });

    it('takes the earliest of two timers in one session', () => {
        const session = sessionOf([running(T0 + 5 * 60_000 + 50_000, 1), running(T0 + 3 * 60_000 + 10_000, 2)]);

        expect(nextHomeBoundary([session], T0)).toBe(T0 + 10_000);
    });

    it('never answers an instant already past, for a timer 90 s over its end', () => {
        expect(nextHomeBoundary([sessionOf([running(T0 - 90_000)])], T0)).toBeGreaterThan(T0);
    });
});
