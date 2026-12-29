/**
 * The golden set passes on this engine, and a wrong word is reported.
 */
import { describe, expect, it } from 'vitest';

import { GOLDEN_RUNS, GOLDEN_SET, GOLDEN_TITLES, goldenMismatches } from '../goldenSet.js';

describe('the golden set of format 1', () => {
    it('is not empty, so that no mismatch means something', () => {
        expect(GOLDEN_SET.length).toBeGreaterThan(10);
    });

    it('has no mismatch', () => {
        expect(goldenMismatches()).toEqual([]);
    });

    it('reports a wrong expected word, with the text and both lists', () => {
        expect(goldenMismatches([['Stir', ['stir']]])).toEqual(['"Stir": expected ["stir"], got ["stlr"]']);
    });

    it('holds hash rows for both run sizes and for titles', () => {
        expect(new Set(GOLDEN_RUNS.map(([, size]) => size))).toEqual(new Set([2, 5]));
        expect(GOLDEN_TITLES.length).toBeGreaterThan(0);
    });

    it('reports a wrong run hash', () => {
        expect(goldenMismatches([], [[['Soup'], 2, [1n]]], [])).toEqual([
            '["Soup"] at size 2: expected 1, got 8216908989528813305',
        ]);
    });

    it('reports a run that is not in the pinned hashes', () => {
        expect(goldenMismatches([], [[['Soup'], 2, [8216908989528813305n, 1n]]], [])).toHaveLength(1);
        expect(goldenMismatches([], [[['Heat the pan'], 2, [-3875848689317903748n]]], [])).toHaveLength(1);
    });

    it('reports a pinned hash that stands in place of the computed one twice over', () => {
        expect(goldenMismatches([], [[['Heat the pan'], 2, [-3875848689317903748n, 1n]]], [])).toHaveLength(1);
        expect(goldenMismatches([], [[['Soup'], 2, [8216908989528813305n, 8216908989528813305n]]], [])).toHaveLength(1);
    });

    it('reports a wrong title hash', () => {
        expect(goldenMismatches([], [], [['Tomato Soup', 1n]])).toEqual([
            '"Tomato Soup" as a title: expected 1, got -3736219625811738564',
        ]);
    });
});
