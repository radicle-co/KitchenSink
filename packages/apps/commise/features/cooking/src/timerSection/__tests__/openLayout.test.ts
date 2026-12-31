import { labelWidth } from '@commise/ui/label-fit';
import { describe, expect, it } from 'vitest';

import { doneNameHeight, doneWordsLinesOf, footHeightOf, openLayout, type OpenLayoutInput } from '../openLayout.js';

const open = (
    width: number,
    height: number,
    scale: number,
    nameHeight: number,
    overrides: Partial<OpenLayoutInput> = {},
) =>
    openLayout({
        room: { width, height, scale },
        rows: 2,
        doneWordsLines: 3,
        nameHeight,
        footHeight: footHeightOf({ scale }),
        ...overrides,
    });

describe('openLayout, the fullest done row as measured (spec 17, D176)', () => {
    // width, height, scale, nameHeight and the dock height, from r9-outside/s2/measured.jsonl
    it.each([
        [320, 568, 1, 132, 376],
        [320, 568, 1.5, 66, 396],
        [320, 568, 2, 88, 384],
        [375, 667, 1.5, 198, 480],
        [375, 667, 2, 88, 480],
        [360, 740, 2, 136, 528],
        [390, 844, 2, 88, 512],
    ])('at %ix%i, scale %s, makes the dock as high as measured', (width, height, scale, nameHeight, dock) => {
        expect(open(width, height, scale, nameHeight)).toEqual({ height: dock, step: 'shown', heading: 'ownRow' });
    });

    // Here the content is shorter than the cap, so the rows state the cap of spec 17.
    it.each([
        [375, 667, 1, 455],
        [390, 844, 1.5, 632],
    ])('at %ix%i, scale %s, leaves the step its room: at most %i', (width, height, scale, cap) => {
        expect(open(width, height, scale, 88, { doneWordsLines: 0 }).height).toBe(cap);
    });

    it.each([
        [667, 375, 1, 44, 255, 'shown'],
        [667, 375, 2, 88, 287, 'hidden'],
        [844, 390, 1.5, 66, 236, 'shown'],
        [844, 390, 2, 88, 302, 'hidden'],
    ] as const)('sideways %ix%i at scale %s: dock %i, step %s', (width, height, scale, nameHeight, dock, step) => {
        expect(open(width, height, scale, nameHeight)).toEqual({ height: dock, step, heading: 'withActions' });
    });

    it('keeps its own heading row on a sideways page from 832 px at normal text', () => {
        expect(open(844, 390, 1, 44)).toEqual({ height: 226, step: 'shown', heading: 'ownRow' });
    });

    it('ends at the last row when that is at most 13 px further', () => {
        // Two lines and the fade would end at 376; the only row ends at 360.
        expect(open(320, 568, 1, 132, { rows: 1, doneWordsLines: 2 }).height).toBe(380 - 20);
    });
});

describe('openLayout above 200% (the web never stops growing its text)', () => {
    it('grows the foot with the text and lets the step leave at 320x568 and 300%', () => {
        expect(footHeightOf({ scale: 3 })).toBe(88);
        expect(open(320, 568, 3, 164)).toEqual({ height: 464, step: 'hidden', heading: 'ownRow' });
    });
});

describe('openLayout with the Finish question in the dock (AE45, D183)', () => {
    it('lets the step leave the page before the first row loses a part, at 320x568 and 200%', () => {
        expect(open(320, 568, 2, 88, { footHeight: 240 })).toMatchObject({ step: 'hidden', height: 488 });
    });

    it('keeps the step when a whole line fits after the first row', () => {
        expect(open(390, 844, 1, 44, { footHeight: 136 }).step).toBe('shown');
    });
});

describe('footHeightOf (spec 17, D190)', () => {
    const question = { words: '1 timer paused.', stop: 'Stop it', keep: 'Keep it', back: 'Back' };

    it.each([
        [1, 52],
        [1.5, 52],
        [2, 64],
    ])('counts Back and Next step at scale %s as %i', (scale, height) => {
        expect(footHeightOf({ scale })).toBe(height);
    });

    it('is the words, 8, and one row of buttons when they fit', () => {
        expect(footHeightOf({ scale: 1, width: 358, pageWidth: 390, question })).toBe(24 + 8 + 52);
    });

    it('gives Back its own row when the three do not fit', () => {
        expect(footHeightOf({ scale: 2, width: 358, pageWidth: 390, question })).toBe(48 + 8 + 64 * 2 + 8);
    });

    it('counts every line the words wrap to', () => {
        const words = '1 timer paused, 1 timer done, 1 timer not stopped.';

        expect(labelWidth(words, 'interSemibold', 16)).toBeGreaterThan(288);
        expect(footHeightOf({ scale: 1, width: 288, pageWidth: 320, question: { ...question, words } })).toBe(
            24 * 2 + 8 + 52,
        );
    });
});

describe('the heights of a done row', () => {
    it('counts one line of a name, plus the line under it', () => {
        expect(doneNameHeight('Water', { width: 260, scale: 1 })).toBe(24 + 20);
    });

    it('counts the second line of a name that wraps', () => {
        expect(doneNameHeight('Caramelised onions for the topping', { width: 200, scale: 1 })).toBe(24 * 2 + 20);
    });

    it('counts the lines of the words and of the range note', () => {
        const words = { lines: ['Stir.', 'Season it.'], range: 'The recipe says 35 min to 40 min. Check it now.' };

        expect(doneWordsLinesOf(words, { width: 600, scale: 1 })).toBe(2);
    });
});
