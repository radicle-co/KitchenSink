import { describe, expect, it } from 'vitest';

import { T0, iso, makeEnded, makePaused, makeTimer, timerId } from '@commise/features-recipes/testing/session';
import { homeTimerLineOf, msUntilShownChange, shownMinutesOf } from '../homeTimerLine.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const running = (n: number, endsAt: number, recipeId = 'r1') =>
    makeTimer({ id: timerId(n), ordinal: n, recipeId, endsAt: iso(endsAt) });

describe('homeTimerLineOf (R2, AE11)', () => {
    it('is nothing with no timer, or with only another recipe’s timers', () => {
        expect(homeTimerLineOf([], 'r1', undefined, T0)).toBeUndefined();
        expect(homeTimerLineOf([running(1, T0 + MINUTE, 'r2')], 'r1', undefined, T0)).toBeUndefined();
    });

    it('takes the first in the cook’s timer order and counts the others', () => {
        const timers = [
            ...[60, 43, 50].map((minutes, n) => running(n + 1, T0 + minutes * MINUTE)),
            running(4, T0 + MINUTE, 'r2'),
        ];

        expect(homeTimerLineOf(timers, 'r1', undefined, T0)).toEqual({
            form: 'left',
            minutes: 43,
            more: 2,
            label: undefined,
        });
    });

    it.each([
        [89 * SECOND, 2],
        [60 * SECOND, 1],
        [30 * SECOND, 1],
    ])('rounds %i ms up to %i minutes', (ms, minutes) => {
        expect(homeTimerLineOf([running(1, T0 + ms)], 'r1', undefined, T0)).toMatchObject({ minutes });
    });

    it.each([
        ['at its end', running(1, T0)],
        ['ringing', makeEnded('ringing', { endedAt: iso(T0 - MINUTE) })],
        ['silenced or ended while away', makeEnded('endedAway', { endedAt: iso(T0 - MINUTE) })],
    ])('reads done %s', (_name, timer) => {
        expect(homeTimerLineOf([timer], 'r1', undefined, T0)).toEqual({ form: 'done', more: 0, label: undefined });
    });

    it('reads a paused timer with its time left', () => {
        expect(homeTimerLineOf([makePaused({ remainingMs: 12 * MINUTE })], 'r1', undefined, T0)).toMatchObject({
            form: 'paused',
            minutes: 12,
        });
    });

    it('names the shown timer through the caller’s labeller', () => {
        const timers = [running(2, T0 + 2 * MINUTE), running(1, T0 + MINUTE)];

        expect(homeTimerLineOf(timers, 'r1', (timer) => `timer ${String(timer.ordinal)}`, T0)?.label).toBe('timer 1');
    });
});

describe('shownMinutesOf and msUntilShownChange', () => {
    it('agree at every second from 1 to 10 min: the number changes at that instant and not 1 ms before', () => {
        for (let msLeft = 60 * SECOND; msLeft <= 10 * MINUTE; msLeft += SECOND) {
            const atChange = msLeft - msUntilShownChange(msLeft);

            expect(shownMinutesOf(atChange)).not.toBe(shownMinutesOf(msLeft));
            expect(shownMinutesOf(atChange + 1)).toBe(shownMinutesOf(msLeft));
        }
    });
});
