/**
 * `digitMeasuresOf`: every number written in digits, with the closed list of unit symbols, in every language.
 * One row for each rule. No number may be dropped, and no number may be read as another one.
 */
import { describe, expect, it } from 'vitest';

import { digitMeasuresOf } from '../digitMeasures.js';

/** Each measure as `[low, high, unit]`. */
const read = (text: string): unknown[] => digitMeasuresOf(text).map(({ low, high, unit }) => [low, high, unit]);

/** A number that the reader keeps as it is written. */
const kept = (asWritten: string): { asWritten: string } => ({ asWritten });

/** One measure with one number. */
const one = (value: number | { asWritten: string }, unit: string | null = null): unknown[] => [[value, value, unit]];

describe('digitMeasuresOf: numbers', () => {
    it.each([
        ['2 eggs', 2],
        ['gas mark 4', 4],
        ['for 25.', 25],
        ['.5', 0.5],
        ['add .5 of it', 0.5],
        ['1.5', 1.5],
        ['1,5', 1.5],
        ['0.125', 0.125],
        ['0,125', 0.125],
        ['٠,١٢٥', 0.125],
        ['२५', 25],
        ['٢٥', 25],
        ['２５分', 25],
        ['١٫٥', 1.5],
        ['١٫٥٠٠', 1.5],
        ['½', 0.5],
        ['1½', 1.5],
        ['1 ½', 1.5],
        ['1 1/2', 1.5],
        ['1⁄2', 0.5],
        ['1 1⁄2', 1.5],
        ['1-1/2', 1.5],
        ['1-½', 1.5],
        ['2/3', 0.667],
        ['3/4', 0.75],
        ['5/8', 0.625],
        ['15/16', 0.938],
    ])('%s has a value', (text, value) => {
        expect(read(text)).toEqual(one(value));
    });

    it.each([
        ['1.000', '1.000'],
        ['1,000', '1,000'],
        ['1.000.000', '1.000.000'],
        ['1.2.3', '1.2.3'],
        ['1,5000', '1,5000'],
        [',5', ',5'],
        ['1/0', '1/0'],
        ['0', '0'],
        ['١٬٠٠٠', '١٬٠٠٠'],
        ['1 000', '1 000'],
        ['1\u00a0000', '1 000'],
        ['1\u2009000', '1 000'],
        ['1\u202f000', '1 000'],
        ['1 000,5', '1 000,5'],
        ['2/4', '2/4'],
        ['15/17', '15/17'],
        ['20/30', '20/30'],
        ['10/15', '10/15'],
        ['180/160', '180/160'],
        ['1 2/4', '1 2/4'],
        ['1-2/4', '1-2/4'],
        ['1/1', '1/1'],
        ['2/2', '2/2'],
    ])('%j stays as written', (text, asWritten) => {
        expect(read(text)).toEqual(one(kept(asWritten)));
    });

    it('keeps every number, as often as the text has it', () => {
        expect(read('2 eggs, 2 whites, a 20 x 30 tin')).toEqual([...one(2), ...one(2), ...one(20), ...one(30)]);
        expect(read('1000 200')).toEqual([...one(1000), ...one(200)]);
        expect(read('1 20')).toEqual([...one(1), ...one(20)]);
        expect(read('1 0000')).toEqual([...one(1), ...one(kept('0000'))]);
        expect(read('5/2.5')).toEqual([...one(5), ...one(2.5)]);
    });
});

describe('digitMeasuresOf: unit symbols', () => {
    it.each([
        ['25 min', 'min'],
        ['25 Min.', 'min'],
        ['25minで', 'min'],
        ['10-min', 'min'],
        ['2 h', 'h'],
        ['30 s', 's'],
        ['100 g', 'g'],
        ['100gの', 'g'],
        ['2 kg', 'kg'],
        ['1 mg', 'mg'],
        ['1 L', 'l'],
        ['500 ML', 'ml'],
        ['5 cl', 'cl'],
        ['2 dl', 'dl'],
        ['3 cm', 'cm'],
        ['4 mm', 'mm'],
        ['70%', '%'],
        ['8-oz', 'oz'],
        ['2 lb', 'lb'],
        ['1 tsp', 'tsp'],
        ['2 Tbsp.', 'tbsp'],
        ['180 °C', '℃'],
        ['180 ° C', '℃'],
        ['180 °c', '℃'],
        ['180ºC', '℃'],
        ['180℃', '℃'],
        ['180 °F', '℉'],
        ['180℉', '℉'],
        ['180°', '°'],
        ['180º', '°'],
        ['180C', '℃'],
        ['350 F', '℉'],
        ['50 F', '℉'],
    ])('%s has the unit %s', (text, unit) => {
        expect(read(text)).toEqual([[expect.any(Number), expect.any(Number), unit]]);
    });

    it.each([
        '2 large',
        '2 lbs',
        '25 mins',
        '25 minutes',
        '25 minutos',
        '25分',
        '3 cups',
        '25мин',
        '2 g\u0301',
        '49 F',
        '1 C',
        '180c',
        '-18C',
        '4C',
    ])('%j has no unit', (text) => {
        expect(read(text)).toEqual([[expect.any(Number), expect.any(Number), null]]);
    });

    it('takes no unit from a letter that only folds to one', () => {
        expect(digitMeasuresOf('30 ſ')).toEqual([{ at: 0, length: 2, low: 30, high: 30, unit: null }]);
    });

    it('reads a bare degree before a word that starts with C', () => {
        expect(read('180° Cook')).toEqual(one(180, '°'));
    });

    it('gives a bare C after a number that is kept as written, and keeps the scale of 0', () => {
        expect(read('1.500 C')).toEqual(one(kept('1.500'), '℃'));
        expect(read('0C')).toEqual(one(kept('0'), '℃'));
        expect(read('0 °C')).toEqual(one(kept('0'), '℃'));
        expect(read('0 °F')).toEqual(one(kept('0'), '℉'));
    });

    it('puts the unit beside a number that is kept as written', () => {
        expect(read('1.500 min')).toEqual(one(kept('1.500'), 'min'));
        expect(read('20/30 min')).toEqual(one(kept('20/30'), 'min'));
        expect(read('180/160 °C')).toEqual(one(kept('180/160'), '℃'));
    });
});

describe('digitMeasuresOf: ranges', () => {
    it.each(['-', '‐', '‑', '‒', '–', '—', '―', '−'])('reads a range over %j', (dash) => {
        expect(read(`5${dash}10 min`)).toEqual([[5, 10, 'min']]);
    });

    it.each([
        ['5 - 10 min', [[5, 10, 'min']]],
        ['10-5 min', [[5, 10, 'min']]],
        ['2–3 eggs', [[2, 3, null]]],
        ['180–200 °C', [[180, 200, '℃']]],
        ['1 1/2–2 h', [[1.5, 2, 'h']]],
        ['40–60 C', [[40, 60, '℃']]],
        ['0–5 °C', [[kept('0'), 5, '℃']]],
        ['30–20/30 min', [[30, kept('20/30'), 'min']]],
        ['1-3/2', [[1, kept('3/2'), null]]],
        ['1-2/2 cup', [[1, kept('2/2'), null]]],
        ['2-1 1/2 cup', [[1.5, 2, null]]],
        [
            '5〜10 min',
            [
                [5, 5, null],
                [10, 10, 'min'],
            ],
        ],
        ['1–1/2', [[0.5, 1, null]]],
        [
            '1-2-3',
            [
                [1, 2, null],
                [3, 3, null],
            ],
        ],
        [
            '5 to 10 min',
            [
                [5, 5, null],
                [10, 10, 'min'],
            ],
        ],
        [
            '180°-200°C',
            [
                [180, 180, '°'],
                [200, 200, '℃'],
            ],
        ],
        [
            '5%-10%',
            [
                [5, 5, '%'],
                [10, 10, '%'],
            ],
        ],
        [
            '10 min-15 min',
            [
                [10, 10, 'min'],
                [15, 15, 'min'],
            ],
        ],
    ])('%s', (text, measures) => {
        expect(read(text)).toEqual(measures);
    });
});

describe('digitMeasuresOf: minus signs', () => {
    it.each([
        ['-18 °C', one(-18, '℃')],
        ['−18 °C', one(-18, '℃')],
        ['–18 °C', one(-18, '℃')],
        ['freeze at -18 °C', one(-18, '℃')],
        ['- 2 eggs', one(2)],
        ['T-18', one(18)],
        ['−1.000 °C', one(kept('-1.000'), '℃')],
        ['‐18 °C', one(-18, '℃')],
        ['at ‑18 °C', one(-18, '℃')],
        ['在-18℃冷冻', one(-18, '℃')],
        ['-18', one(-18)],
        ['-250 g flour', one(250, 'g')],
        ['-1.000 g', one(kept('1.000'), 'g')],
        ['小麦粉-200g', one(200, 'g')],
        ['Bake –25 min', one(25, 'min')],
        ['-2–4 °C', [[-2, 4, '℃']]],
        ['180 °C -200 °C', [...one(180, '℃'), ...one(200, '℃')]],
        ['180 °C-200 °C', [...one(180, '℃'), ...one(200, '℃')]],
        ['2 eggs at -18 °C', [...one(2), ...one(-18, '℃')]],
        ['2 eggs, -3', [...one(2), ...one(-3)]],
    ])('%s', (text, measures) => {
        expect(read(text)).toEqual(measures);
    });
});

describe('digitMeasuresOf: points, commas and lines', () => {
    it.each([
        ['1 (.25 ounce) package', [...one(1), ...one(0.25)]],
        ['(.5 cup)', one(0.5)],
        ['[,5]', one(kept(',5'))],
        ['~.5', one(0.5)],
        ['—.5', one(0.5)],
        ['Fig.5', one(5)],
        ['1,000,000 g', one(kept('1,000,000'), 'g')],
        ['Serves 4\n- 2 eggs', [...one(4), ...one(2)]],
        ['2–\n3', [...one(2), ...one(3)]],
        ['Serves 2\n1/2 cup', [...one(2), ...one(0.5)]],
        ['25\nmin', one(25)],
    ])('%j', (text, measures) => {
        expect(read(text)).toEqual(measures);
    });
});

describe('digitMeasuresOf: a dash between two numbers with a unit word', () => {
    it.each([
        ['煮5分钟-10分钟', 5, 10],
        ['煮5 分钟-10 分钟', 5, 10],
        ['10分-15分煮る', 10, 15],
        ['180度-200度烤', 180, 200],
        ['卵2個-3個', 2, 3],
        ['ต้ม 5นาที-10นาที', 5, 10],
    ])('%s holds no negative number', (text, first, second) => {
        expect(read(text)).toEqual([...one(first), ...one(second)]);
    });

    // "预热-200℃" (a dash used as a colon) and "5分钟后-18度" are known limits.
    it.each([
        ['冷凍-18度', one(-18)],
        ['预热-200℃', one(-200, '℃')],
        ['5分钟后-18度', [...one(5), ...one(18)]],
        ['5分钟后-18℃', [...one(5), ...one(-18, '℃')]],
    ])('%s', (text, measures) => {
        expect(read(text)).toEqual(measures);
    });
});

describe('digitMeasuresOf: places', () => {
    it.each([
        ['Bake 25 min.', '25 min'],
        ['at -18 °C now', '-18 °C'],
        ['for 1 1/2–2 h', '1 1/2–2 h'],
        ['1 C flour', '1'],
        ['use 1 000 g', '1 000 g'],
        ['Bake –25 min', '25 min'],
    ])('%s holds %s', (text, piece) => {
        const pieces = digitMeasuresOf(text).map(({ at, length }) => text.slice(at, at + length));

        expect(pieces[0]).toBe(piece);
    });
});

describe('digitMeasuresOf: long input stays linear', () => {
    it.each([
        ['digits', '1'.repeat(100_000)],
        ['spaces after a digit', `1${' '.repeat(100_000)}`],
        ['points', '1.'.repeat(50_000)],
        ['dashes', '1-'.repeat(50_000)],
        ['groups', '1 000'.repeat(20_000)],
    ])(
        'reads 100,000 characters of %s',
        (_label, text) => {
            const start = performance.now();

            expect(digitMeasuresOf(text).length).toBeGreaterThan(0);
            expect(performance.now() - start).toBeLessThan(5_000);
        },
        30_000,
    );
});
