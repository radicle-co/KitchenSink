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

const inter = (text: string, size = 16) => labelWidth(text, 'interSemibold', size);
const HAIR = 0.01;

/** A tall page of this width, with no done row. */
const tall = (width: number, scale: number, height = 1200) =>
    open(width, height, scale, 0, { doneWordsLines: 0 }).height;

describe('openLayout on its thresholds (spec 17)', () => {
    it('is a narrow page up to 240 px per unit of text scale', () => {
        expect(tall(480, 2)).toBe(1200 - 80 - 36 - 216);
        expect(tall(481, 2)).toBe(1200 - 212);
    });

    it.each([
        [640, 416, 'withActions'],
        [639, 416, 'ownRow'],
        [640, 417, 'ownRow'],
        [831, 390, 'withActions'],
        [832, 390, 'ownRow'],
    ])('at %ix%i the heading is %s', (width, height, heading) => {
        expect(open(width, height, 1, 44).heading).toBe(heading);
    });

    it('gives a sideways page from 640 px a top row of 60, so the section may take the rest', () => {
        expect(open(640, 375, 1, 44).height).toBe(375 - (60 + 20 + 36 + 4));
    });

    it.each([
        [344, 'shown'],
        [343, 'hidden'],
    ])('sideways, %i px high, the step is %s when one line of words must fit under a row of 100', (height, step) => {
        expect(open(640, height, 1, 100).step).toBe(step);
    });

    it.each([
        [320, 'shown'],
        [319, 'hidden'],
    ])('sideways with no done row, %i px high, the step is %s', (height, step) => {
        expect(open(640, height, 1, 100, { doneWordsLines: 0 }).step).toBe(step);
    });

    it.each([
        [352, 460],
        [353, 516],
    ])('at %i px and 200%% the words start where the row of that width puts them', (width, expected) => {
        expect(open(width, 700, 2, 200).height).toBe(expected);
    });

    it('puts the buttons under the name up to 240 px per unit of text scale', () => {
        const short = (width: number) => open(width, 720, 2, 200, { rows: 3 }).height;

        expect(short(480)).toBe(720 - 184);
        expect(short(481)).toBe(720 - 192);
    });

    it('does not end at a lone row that is far below two lines', () => {
        expect(open(320, 568, 1, 132, { rows: 1, doneWordsLines: 4 }).height).toBe(376);
        expect(open(320, 568, 1, 132, { rows: 1, doneWordsLines: 3 }).height).toBe(384);
        expect(open(320, 568, 1, 132, { rows: 2, doneWordsLines: 3 }).height).toBe(376);
    });
});

describe('footHeightOf on its thresholds (D190)', () => {
    const question = { words: 'Stop?', stop: 'Stop it', keep: 'Keep it', back: 'Back' };
    const labels = (scale: number) =>
        inter('Back', 16 * scale) + inter('Stop it', 16 * scale) + inter('Keep it', 16 * scale);
    const oneRow = (scale: number) => 24 * scale + 8 + Math.max(52, 24 * scale + 16);
    const twoRows = (scale: number) => oneRow(scale) + Math.max(52, 24 * scale + 16) + 8;

    it.each([
        [241, 1, 112],
        [240, 1, 84],
        [481, 2, 112],
        [480, 2, 84],
    ])('at a page of %i px and scale %s pads the three labels by %i', (pageWidth, scale, paddings) => {
        const width = labels(scale) + paddings + 16;

        expect(footHeightOf({ scale, width, pageWidth, question })).toBe(oneRow(scale));
        expect(footHeightOf({ scale, width: width - HAIR, pageWidth, question })).toBe(twoRows(scale));
    });
});

describe('how the lines of a done row are counted', () => {
    const count = (lines: readonly string[], width: number) =>
        doneWordsLinesOf({ lines, range: undefined }, { width, scale: 1 });
    const body = (text: string) => labelWidth(text, 'interRegular', 16);

    it('wraps a word only when it and its space pass the width, sentences joined by a space', () => {
        const width = body('Stir') + body(' ') + body('well');

        expect(count(['Stir', 'well'], width)).toBe(1);
        expect(count(['Stir', 'well'], width - HAIR)).toBe(2);
    });

    it('gives a first word wider than the row one line, not two', () => {
        expect(count(['Stir'], 1)).toBe(1);
    });

    it('counts nothing for no words', () => {
        expect(count([], 300)).toBe(0);
    });

    it('grows the name row with the text', () => {
        expect(doneNameHeight('Water', { width: 600, scale: 2 })).toBe(88);
    });
});
