/**
 * Four whole rows of the open section (R19, AE11). The heights typed here are the ones staff measured on the approved
 * page (`r8-missing/page.html`) and wrote into U9 of the plan.
 */
import { describe, expect, it } from 'vitest';

import { fourRows, type FourRowsRow } from '../fourRows.js';

const live = { kind: 'live', nameLines: 1, placeLines: 1, fitsOneLine: true } as const;
const cancelled = { kind: 'cancelled' } as const;

const done = (wordsTop: number, wordsLines: number, rangeLines = 0) =>
    ({ kind: 'done', wordsTop, wordsLines, rangeLines, agoLines: 1 }) as const;

const eight: readonly FourRowsRow[] = Array.from({ length: 8 }, () => live);

describe('fourRows', () => {
    it.each([
        [390, 844, 1, 364],
        [820, 1180, 1, 364],
        [390, 844, 2, 696],
        [320, 568, 2, 696],
    ])('gives eight running rows at %ix%i, scale %s, four rows and the fade: %i (AE11)', (width, height, scale, h) => {
        expect(fourRows(eight, { width, height, scale })).toBe(h);
    });

    // Done rows of a two-line name and of a one-line name, a cancelled row, a paused row and a fifth.
    it.each([
        [390, [done(88, 2, 1), done(68, 2)], 498],
        [820, [done(68, 1, 1), done(68, 1)], 446],
    ])('counts done and cancelled rows by their own pads at %i wide', (width, doneRows, height) => {
        expect(fourRows([...doneRows, cancelled, live, live], { width, height: 1180, scale: 1 })).toBe(height);
    });

    it('gives no limit for four rows or fewer', () => {
        expect(fourRows(eight.slice(0, 4), { width: 390, height: 844, scale: 1 })).toBeUndefined();
    });

    it('puts 8 above a cancelled row, unless a done row stands before it', () => {
        const height = fourRows([live, cancelled, live, live, live], { width: 390, height: 844, scale: 1 });

        expect(height).toBe(81 + 68 + 85 + 85 + 28);
    });

    it('gives the name and the place their own lines on a narrow page where they do not fit on one', () => {
        const apart = { ...live, fitsOneLine: false };

        expect(
            fourRows(
                eight.map(() => apart),
                { width: 390, height: 844, scale: 2 },
            ),
        ).toBe(201 + 205 * 3 + 40);
    });

    it('puts a gap of 4 over the range note of a done row on a narrow page', () => {
        const height = fourRows([done(200, 1, 1), live, live, live, live], { width: 390, height: 844, scale: 2 });

        // The words 56, the note 4 + 40, 12 under the row.
        expect(height).toBe(200 + 56 + 44 + 12 + 165 * 3 + 40);
    });

    it('draws a done row of the narrowest page with "Done … ago" after the words, and 12 above a second one', () => {
        const height = fourRows([done(160, 1), done(160, 1), live, live, live], { width: 320, height: 568, scale: 2 });
        const first = 160 + 48 + 4 + 40 + 12;

        // The second has 4 more above it, and the line of 1 px.
        expect(height).toBe(first + (first + 4 + 1) + 165 + 165 + 40);
    });
});
