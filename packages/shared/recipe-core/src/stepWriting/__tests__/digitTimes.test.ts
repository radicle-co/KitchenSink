/** `digitTimesOf`: the times of a text that are written with h, min or s. */
import { describe, expect, it } from 'vitest';

import { digitTimesOf } from '../digitTimes.js';

/** Each time as `[lowSeconds, highSeconds]`. */
const read = (text: string): unknown[] => digitTimesOf(text).map((time) => [time.lowSeconds, time.highSeconds]);

describe('digitTimesOf', () => {
    it.each([
        ['25 min', [[1500, 1500]]],
        ['25 Min.', [[1500, 1500]]],
        ['25minで', [[1500, 1500]]],
        ['180 °C で 25 min 焼く', [[1500, 1500]]],
        ['30 s', [[30, 30]]],
        ['2 h', [[7200, 7200]]],
        ['5–10 min', [[300, 600]]],
        [
            'Simmer 10 min, rest 5–10 min',
            [
                [600, 600],
                [300, 600],
            ],
        ],
        ['rest 5 to 10 min', [[600, 600]]],
        ['1 h 30 min', [[5400, 5400]]],
        ['1h30min', [[5400, 5400]]],
        ['1 h 2 min 3 s', [[3723, 3723]]],
        ['1 1/2–2 h', [[5400, 7200]]],
        ['1 h 30–40 min', [[5400, 6000]]],
        ['1–2 h 30 min', [[5400, 9000]]],
        ['1 h 30', [[3600, 3600]]],
        ['4.1 min', [[246, 246]]],
        // Known limits, pinned: a decade is read as seconds, and a colon makes no time of hours and minutes.
        ['1980s', [[1980, 1980]]],
        ['1:30 h', [[108000, 108000]]],
        [
            '30 min 1 h',
            [
                [1800, 1800],
                [3600, 3600],
            ],
        ],
        [
            '1 h, 30 min',
            [
                [3600, 3600],
                [1800, 1800],
            ],
        ],
        [
            '1 min 2 min',
            [
                [60, 60],
                [120, 120],
            ],
        ],
        [
            '1 h 30 min 20 min',
            [
                [5400, 5400],
                [1200, 1200],
            ],
        ],
        [
            '1 h\n30 min',
            [
                [3600, 3600],
                [1800, 1800],
            ],
        ],
    ])('%s', (text, times) => {
        expect(read(text)).toEqual(times);
    });

    it.each([
        '25 minutes',
        '25 minutos',
        '25分',
        '２５分',
        'ten minutes',
        '1.500 min',
        '20/30 min',
        '0 min',
        '100 g',
        '30–20/30 min',
        '1.000-2 h',
    ])('%s gives no time', (text) => {
        expect(read(text)).toEqual([]);
    });

    it('gives the place of a joined time', () => {
        const time = digitTimesOf('Bake 1 h 30 min.').at(0);

        expect([time?.at, time?.length]).toEqual([5, 10]);
    });
});
