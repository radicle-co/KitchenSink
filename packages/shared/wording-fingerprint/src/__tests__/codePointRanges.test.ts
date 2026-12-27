/**
 * The range lookup at the edges of each range.
 */
import { describe, expect, it } from 'vitest';

import { rangeIndexOf } from '../codePointRanges.js';

const RANGES = [2, 4, 9, 9, 20, 30];

describe('rangeIndexOf', () => {
    it.each([
        [2, 0],
        [3, 0],
        [4, 0],
        [9, 1],
        [20, 2],
        [30, 2],
    ])('finds %i in range %i', (codePoint, index) => {
        expect(rangeIndexOf(RANGES, codePoint)).toBe(index);
    });

    it.each([0, 1, 5, 8, 10, 19, 31, 0x10ffff])('finds %i in no range', (codePoint) => {
        expect(rangeIndexOf(RANGES, codePoint)).toBe(-1);
    });

    it('finds nothing in no ranges', () => {
        expect(rangeIndexOf([], 0)).toBe(-1);
    });
});
