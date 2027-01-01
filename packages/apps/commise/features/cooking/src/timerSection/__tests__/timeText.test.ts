import { describe, expect, it } from 'vitest';

import { cookingMessages } from '../../messages.js';
import { agoText, spokenTimeLeft, timeText } from '../timeText.js';
import { timerSectionMessages } from '../timerSectionMessages.js';

const { duration } = cookingMessages.en;
const { ago } = timerSectionMessages.en;
const SEC = 1000;
const MIN = 60 * SEC;

describe('timeText (R13, AE9)', () => {
    it.each([
        [10 * MIN, '10 min'],
        [400, '0:01'],
        [18 * MIN + 20 * SEC, '19 min'],
        [9 * MIN + 59 * SEC, '9:59'],
        [9 * MIN + 59 * SEC + 400, '10 min'],
        [3 * MIN + 12 * SEC, '3:12'],
        [59 * MIN + SEC, '1 h 00'],
        [60 * MIN, '1 h 00'],
        [60 * MIN + SEC, '1 h 01'],
        [65 * MIN, '1 h 05'],
        [24 * 60 * MIN, '24 h 00'],
        [0, '0:00'],
        [-SEC, '0:00'],
    ])('writes %i ms as %s', (ms, shown) => {
        expect(timeText(ms, duration)).toBe(shown);
    });

    it('never shows less than the true time, from 1 ms to 2 hours', () => {
        for (let ms = 1; ms <= 120 * MIN; ms += 997) {
            const shown = timeText(ms, duration);
            const clock = /^(\d+):(\d\d)$/u.exec(shown);
            const hours = /^(\d+) h (\d\d)$/u.exec(shown);
            const minutes = /^(\d+) min$/u.exec(shown);
            let shownMs = Number(minutes?.[1]) * MIN;

            if (clock) {
                shownMs = Number(clock[1]) * MIN + Number(clock[2]) * SEC;
            } else if (hours) {
                shownMs = Number(hours[1]) * 60 * MIN + Number(hours[2]) * MIN;
            }

            expect(shownMs).toBeGreaterThanOrEqual(ms);
        }
    });
});

describe('spokenTimeLeft', () => {
    it.each([
        [3 * MIN + 11 * SEC + 1, '3 minutes 12 seconds'],
        [18 * MIN + 20 * SEC, '19 minutes'],
        [60 * MIN + SEC, '1 hour 1 minute'],
    ])('says the figure that shows for %i ms', (ms, said) => {
        expect(spokenTimeLeft(ms, duration, 'en')).toBe(said);
    });
});

describe('agoText (spec 12)', () => {
    it.each([
        [59_999, undefined],
        [2 * MIN + 59 * SEC, '2 min ago'],
        [65 * MIN, '1 h 05 min ago'],
        [120 * MIN, '2 h 00 min ago'],
    ])('says %i ms ago as %s', (ms, said) => {
        expect(agoText(ms, ago)).toBe(said);
    });
});
