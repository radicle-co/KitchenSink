import { describe, expect, it } from 'vitest';

import { MINUTE, T0, makePausedTimer, makeRinging, makeRunning } from '../../__fixtures__/makeKept.js';
import { homeTimerLineOf } from '../homeTimerLine.js';

const SECOND = 1000;

describe('homeTimerLineOf (R2, AE11)', () => {
    it('is nothing with no timer, or with only another recipe’s timers', () => {
        expect(homeTimerLineOf([], 'r1', undefined, T0)).toBeUndefined();
        expect(homeTimerLineOf([makeRunning(1, T0 + MINUTE, 'r2')], 'r1', undefined, T0)).toBeUndefined();
    });

    it('takes the first in the cook’s timer order and counts the others', () => {
        const timers = [60, 43, 50].map((minutes, n) => makeRunning(n + 1, T0 + minutes * MINUTE));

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
        expect(homeTimerLineOf([makeRunning(1, T0 + ms)], 'r1', undefined, T0)).toMatchObject({ minutes });
    });

    it.each([
        ['at its end', makeRunning(1, T0)],
        ['ringing', makeRinging(1, T0 - MINUTE)],
    ])('reads done %s', (_name, timer) => {
        expect(homeTimerLineOf([timer], 'r1', undefined, T0)).toEqual({ form: 'done', more: 0, label: undefined });
    });

    it('reads a paused timer with its time left', () => {
        expect(homeTimerLineOf([makePausedTimer(1, 12 * MINUTE)], 'r1', undefined, T0)).toMatchObject({
            form: 'paused',
            minutes: 12,
        });
    });

    it('names the shown timer through the caller’s labeller', () => {
        const timers = [makeRunning(2, T0 + 2 * MINUTE), makeRunning(1, T0 + MINUTE)];

        expect(homeTimerLineOf(timers, 'r1', (timer) => `timer ${String(timer.ordinal)}`, T0)?.label).toBe('timer 1');
    });
});
