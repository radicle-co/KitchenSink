import { describe, expect, it } from 'vitest';

import { sessionClock, sessionEndsAt, timerClock } from '../sessionClock.js';

import {
    HOUR,
    iso,
    makeCooking,
    makeEnded,
    makePage,
    makePaused,
    makeTimer,
    T0,
} from '../__fixtures__/keptFixtures.js';

const S = 1000;

describe('sessionClock (008-FR-039, 008-FR-040)', () => {
    const entry = makeCooking();
    const at = (ms: number) => iso(T0 + ms);

    it('resumes straight below 4 h, asks at 4 h, ends at 24 h (every boundary at or after)', () => {
        expect(sessionClock(entry, [], at(4 * HOUR - S))).toBe('resumeStraight');
        expect(sessionClock(entry, [], at(4 * HOUR))).toBe('askFirst');
        expect(sessionClock(entry, [], at(24 * HOUR - S))).toBe('askFirst');
        expect(sessionClock(entry, [], at(24 * HOUR))).toBe('ended');
    });

    it('25 h with no timer is ended', () => {
        expect(sessionClock(entry, [], at(25 * HOUR))).toBe('ended');
    });

    it('counts a clock set back 1 h as no idle time', () => {
        expect(sessionClock(entry, [], at(-HOUR))).toBe('resumeStraight');
    });

    it('a 5 h running timer at 4 h 30 resumes straight (idle runs from its end)', () => {
        const running = makeTimer({ endsAt: at(5 * HOUR) });

        expect(sessionClock(entry, [running], at(4.5 * HOUR))).toBe('resumeStraight');
    });

    it.each(['ringing', 'endedAway'] as const)('a %s timer idles from endedAt', (state) => {
        const timer = makeEnded(state, { endedAt: at(HOUR) });

        expect(sessionClock(entry, [timer], at(HOUR + 4 * HOUR - S))).toBe('resumeStraight');
        expect(sessionClock(entry, [timer], at(HOUR + 4 * HOUR))).toBe('askFirst');
        // Asks from 4 h (008-FR-039) and ends at 24 h (008-FR-040), both counted from the timer's end.
        expect(sessionClock(entry, [timer], at(HOUR + 24 * HOUR - S))).toBe('askFirst');
        expect(sessionClock(entry, [timer], at(HOUR + 24 * HOUR))).toBe('ended');
    });

    it('a paused timer adds nothing (mutant: idle from the last touch only is the other direction)', () => {
        const paused = makePaused({ remainingMs: 10 * HOUR, pausedAt: at(0) });

        expect(sessionClock(entry, [paused], at(4 * HOUR))).toBe('askFirst');
    });

    it('a timer ending later than the last touch moves the anchor (mutant: last touch only)', () => {
        const timer = makeTimer({ endsAt: at(2 * HOUR) });

        expect(sessionClock(entry, [timer], at(5 * HOUR))).toBe('resumeStraight');
        expect(sessionClock(entry, [timer], at(6 * HOUR))).toBe('askFirst');
    });

    it.each([0, 1, 59 * 60 * S, 3 * HOUR, 4 * HOUR - 1])('resumes straight %i ms after the anchor', (ms) => {
        expect(sessionClock(entry, [], at(ms))).toBe('resumeStraight');
    });

    it('a page entry is only resumeStraight or ended, at 24 h after its last touch', () => {
        const page = makePage();

        expect(sessionClock(page, [], at(5 * HOUR))).toBe('resumeStraight');
        expect(sessionClock(page, [], at(24 * HOUR - S))).toBe('resumeStraight');
        expect(sessionClock(page, [], at(24 * HOUR))).toBe('ended');
    });
});

describe('sessionEndsAt (the instant sessionClock first says ended)', () => {
    const at = (ms: number) => iso(T0 + ms);

    it.each([
        ['no timer', makeCooking(), [], 24 * HOUR],
        ['a timer ending after the last touch', makeCooking(), [makeTimer({ endsAt: at(2 * HOUR) })], 26 * HOUR],
        ['a paused timer, which adds nothing', makeCooking(), [makePaused({ pausedAt: at(5 * HOUR) })], 24 * HOUR],
        ['a page entry, which ignores timers', makePage(), [makeTimer({ endsAt: at(2 * HOUR) })], 24 * HOUR],
    ])('%s', (_name, entry, timers, after) => {
        const endsAt = sessionEndsAt(entry, timers);

        expect(endsAt).toBe(T0 + after);
        expect(sessionClock(entry, timers, iso(endsAt))).toBe('ended');
        expect(sessionClock(entry, timers, iso(endsAt - 1))).not.toBe('ended');
    });
});

describe('timerClock', () => {
    const at = (ms: number) => iso(T0 + ms);
    const running = makeTimer({ endsAt: at(0) });

    it('keeps a timer whose recipe has a session', () => {
        expect(timerClock(running, true, at(100 * HOUR))).toBe('kept');
    });

    it('removes a session-less running timer 24 h after endsAt, at or after', () => {
        expect(timerClock(running, false, at(24 * HOUR - S))).toBe('kept');
        expect(timerClock(running, false, at(24 * HOUR))).toBe('removed');
    });

    it('counts a session-less ringing or endedAway timer from endedAt', () => {
        for (const state of ['ringing', 'endedAway'] as const) {
            const timer = makeEnded(state, { endedAt: at(2 * HOUR) });

            expect(timerClock(timer, false, at(2 * HOUR + 24 * HOUR - S))).toBe('kept');
            expect(timerClock(timer, false, at(2 * HOUR + 24 * HOUR))).toBe('removed');
        }
    });

    it('counts a paused session-less timer from pausedAt, not endsAt', () => {
        const paused = makePaused({ remainingMs: HOUR, pausedAt: at(5 * HOUR) });

        expect(timerClock(paused, false, at(5 * HOUR + 24 * HOUR - S))).toBe('kept');
        expect(timerClock(paused, false, at(5 * HOUR + 24 * HOUR))).toBe('removed');
    });

    it('keeps a session-less running timer whose endsAt is ahead (resume cleared pausedAt)', () => {
        const resumed = makeTimer({ endsAt: at(30 * HOUR) });

        expect(timerClock(resumed, false, at(24 * HOUR))).toBe('kept');
    });
});
