/**
 * The golden set passes on this engine, and a wrong word is reported.
 */
import { describe, expect, it } from 'vitest';

import { GOLDEN_SET, goldenMismatches } from '../goldenSet.js';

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
});
