import { labelWidth } from '@commise/ui/label-fit';
import { typeRole } from '@commise/ui/typography';
import { describe, expect, it } from 'vitest';

import {
    footPadsOf,
    doneLinkPadOf,
    doneNameHeight,
    doneRowForm,
    doneWordsInsetOf,
    doneWordsLinesOf,
    footHeightOf,
    openLayout,
    questionFormOf,
    type OpenLayoutInput,
} from '../openLayout.js';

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
        buttons: width <= 240 * scale ? 'under' : 'beside',
        doneWordsLines: 3,
        nameHeight,
        footHeight: footHeightOf({ scale }),
        ...overrides,
    });

const BUTTONS = { add: '+ 5 min', stop: 'Stop' };

/** A done row is as wide as the page less the page's 16 px at each side. */
const form = (width: number, height: number, scale: number, names: readonly string[] = ['Roast the chicken']) =>
    doneRowForm(names, BUTTONS, { room: { width, height, scale }, width: width - 32 });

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
        expect(open(width, height, scale, nameHeight)).toEqual({ maxHeight: dock, step: 'shown', heading: 'ownRow' });
    });

    // Here the content is shorter than the cap, so the rows state the cap of spec 17.
    it.each([
        [375, 667, 1, 455],
        [390, 844, 1.5, 632],
    ])('at %ix%i, scale %s, leaves the step its room: at most %i', (width, height, scale, cap) => {
        expect(open(width, height, scale, 88, { doneWordsLines: 0 }).maxHeight).toBe(cap);
    });

    it.each([
        [667, 375, 1, 44, 255, 'shown'],
        [667, 375, 2, 88, 287, 'hidden'],
        [844, 390, 1.5, 66, 236, 'shown'],
        [667, 375, 1.5, 66, 299, 'hidden'],
        [844, 390, 2, 88, 302, 'hidden'],
    ] as const)('sideways %ix%i at scale %s: dock %i, step %s', (width, height, scale, nameHeight, dock, step) => {
        expect(open(width, height, scale, nameHeight)).toEqual({ maxHeight: dock, step, heading: 'withActions' });
    });

    it('keeps its own heading row on a sideways page from 832 px at normal text', () => {
        expect(open(844, 390, 1, 44)).toEqual({ maxHeight: 226, step: 'shown', heading: 'ownRow' });
    });

    it('counts 8 px under a lone row of one line, not the fade, when sideways', () => {
        expect(open(667, 375, 1.5, 66, { rows: 1, doneWordsLines: 1 })).toEqual({
            maxHeight: 221,
            step: 'shown',
            heading: 'withActions',
        });
    });

    it('lets one line of words take the step away when the line does not fit', () => {
        expect(open(640, 371, 1, 100, { doneWordsLines: 1 }).step).toBe('hidden');
    });

    it('is not sideways on a page wide enough for the ingredients column', () => {
        expect(open(1280, 400, 1, 0, { doneWordsLines: 0 }).maxHeight).toBe(400 - 212);
    });

    it.each([
        [1023, 1, 400 - 164],
        [1024, 1, 400 - 212],
    ])('at %i px wide, scale %s, caps the section at %i', (width, scale, cap) => {
        expect(open(width, 400, scale, 0, { doneWordsLines: 0 }).maxHeight).toBe(cap);
    });

    it('has no ingredients column below 62 em, however wide in px', () => {
        expect(open(1100, 400, 1.5, 0, { doneWordsLines: 0 }).heading).toBe('withActions');
    });

    it('gives the narrowest page a bell row of at least 48 above the buttons', () => {
        expect(open(320, 640, 2, 20).maxHeight).toBe(428);
    });

    it('takes the place of the buttons from its input, not from the width', () => {
        expect(open(600, 600, 1, 200, { buttons: 'beside' }).maxHeight).toBe(444);
        expect(open(600, 600, 1, 200, { buttons: 'under' }).maxHeight).toBe(476);
    });

    it('counts the bell, 48 high, above the buttons under a lower name', () => {
        expect(open(600, 500, 1, 44, { buttons: 'under' }).maxHeight).toBe(348);
    });

    it('counts the fade under a lone sideways row of two lines', () => {
        expect(open(667, 375, 1.5, 66, { rows: 1, doneWordsLines: 2 }).step).toBe('hidden');
    });

    it('ends at the last row when that is at most 13 px further', () => {
        // Two lines and the fade would end at 376; the only row ends at 360.
        expect(open(320, 568, 1, 132, { rows: 1, doneWordsLines: 2 }).maxHeight).toBe(380 - 20);
    });
});

describe('footPadsOf, the pads around the buttons (spec 17)', () => {
    it.each([
        ['upright', 390, 844, 1, { top: 20, bottom: 16, gap: 16 }],
        ['upright at 200%', 390, 844, 2, { top: 24, bottom: 16, gap: 16 }],
        ['a page of at most 240 rem wide at 200%', 320, 568, 2, { top: 24, bottom: 16, gap: 16 }],
        ['a sideways phone under 832', 667, 375, 1, { top: 8, bottom: 12, gap: 32 }],
        ['a sideways phone from 832', 844, 390, 1, { top: 0, bottom: 12, gap: 32 }],
        ['a desktop', 1280, 800, 1, { top: 0, bottom: 24, gap: 64 }],
    ])('%s', (_name, width, height, scale, pads) => {
        expect(footPadsOf({ width, height, scale })).toEqual(pads);
    });
});

describe('openLayout above 200% (the web never stops growing its text)', () => {
    it('grows the foot with the text and lets the step leave at 320x568 and 300%', () => {
        expect(footHeightOf({ scale: 3 })).toBe(88);
        expect(open(320, 568, 3, 164)).toEqual({ maxHeight: 472, step: 'hidden', heading: 'ownRow' });
    });
});

describe('openLayout with the Finish question in the dock (AE45, D183)', () => {
    it('lets the step leave the page before the first row loses a part, at 320x568 and 200%', () => {
        // 156 px of rows are left, which is exactly the first row.
        expect(open(320, 568, 2, 80, { footHeight: 240 })).toMatchObject({ step: 'hidden', maxHeight: 496 });
    });

    it('keeps the step when a whole line fits after the first row', () => {
        expect(open(390, 844, 1, 44, { footHeight: 136 }).step).toBe('shown');
    });
});

describe('openLayout with the Finish question at every size (AE45, D183)', () => {
    const question = { words: '1 timer still running', stop: 'Stop it', keep: 'Keep it', back: 'Back' };

    // Whether the step stays is worked out from spec 17. `topRow`: the row the dock may never cover.
    it.each([
        [320, 568, 1, 'shown', 64],
        [320, 568, 1.5, 'hidden', 60],
        [320, 568, 2, 'hidden', 72],
        [375, 667, 1.5, 'shown', 68],
        [375, 667, 2, 'hidden', 72],
        [360, 740, 2, 'hidden', 72],
        [390, 844, 2, 'shown', 72],
        [667, 375, 1, 'shown', 60],
        [844, 390, 2, 'hidden', 80],
    ] as const)('at %ix%i, scale %s, the step is %s', (width, height, scale, step, topRow) => {
        const { buttons, nameWidth } = form(width, height, scale);
        const nameHeight = doneNameHeight('Roast the chicken', 'Done 2 min ago', {
            width: nameWidth,
            scale,
            pageWidth: width,
        });
        const footHeight = footHeightOf({ scale, width: width - 32, question });
        const layout = open(width, height, scale, nameHeight, { rows: 1, buttons, footHeight });

        expect(layout.step).toBe(step);

        if (step === 'shown') {
            expect(height - layout.maxHeight).toBeGreaterThanOrEqual(topRow + 36 * scale);
        }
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
        expect(footHeightOf({ scale: 1, width: 358, question })).toBe(24 + 8 + 52);
    });

    it('gives Back its own row when the three do not fit', () => {
        expect(footHeightOf({ scale: 2, width: 358, question })).toBe(48 + 8 + 64 * 2 + 8);
    });

    it('counts every line the words wrap to', () => {
        const words = '1 timer paused, 1 timer done, 1 timer not stopped.';

        expect(labelWidth(words, 'interSemibold', 16)).toBeGreaterThan(288);
        expect(footHeightOf({ scale: 1, width: 288, question: { ...question, words } })).toBe(24 * 2 + 8 + 52);
    });
});

describe('the heights of a done row', () => {
    const name = (text: string, ago: string, width: number) =>
        doneNameHeight(text, ago, { width, scale: 1, pageWidth: 390 });

    it('counts one line of a name, plus the line under it', () => {
        expect(name('Water', 'Done just now', 260)).toBe(24 + 20);
    });

    it('counts the second line of a name that wraps', () => {
        expect(name('Caramelised onions for the topping', 'Done just now', 200)).toBe(24 * 2 + 20);
    });

    it('measures the "ago" words at the caption size', () => {
        const ago = 'Done 1 h 05 min ago';

        expect(name('Water', ago, labelWidth(ago, 'interRegular', typeRole.caption.size) + HAIR)).toBe(24 + 20);
    });

    it('counts the second line of the "ago" words', () => {
        expect(name('Water', 'Done 1 h 05 min ago', 90)).toBe(24 + 20 * 2);
    });

    it('counts the lines of the words and of the range note', () => {
        const words = { lines: ['Stir.', 'Season it.'], range: 'The recipe says 35 min to 40 min. Check it now.' };

        expect(doneWordsLinesOf(words, { width: 600, scale: 1 })).toBe(2);
    });

    // The link "Step 3" stands behind the words, and can take a line of its own.
    it('counts the step’s label behind words that fill their line', () => {
        const words = { lines: ['Stir.'], range: undefined };
        const width = Math.ceil(labelWidth('Stir.', 'interRegular', 16));

        expect(doneWordsLinesOf(words, { width, scale: 1 })).toBe(1);
        expect(doneWordsLinesOf(words, { width, scale: 1 }, 'Step\u00a03')).toBeGreaterThan(1);
    });

    it('counts a line of the range note as 20 px, not as a line of the cook’s words', () => {
        expect(open(390, 500, 1, 40, { doneWordsLines: 2, rangeLines: 0 }).maxHeight).toBe(292);
        expect(open(390, 500, 1, 40, { doneWordsLines: 1, rangeLines: 1 }).maxHeight).toBe(288);
    });

    it.each([
        ['a phone upright', 390, 844, 1, 8],
        ['a narrow phone sideways', 667, 375, 1, 4],
        ['the narrowest page', 320, 568, 2, 0],
    ])('pads the link under a done name of %s', (_name, width, height, scale, pad) => {
        expect(doneLinkPadOf({ width, height, scale })).toBe(pad);
    });
});

const inter = (text: string, size = 16) => labelWidth(text, 'interSemibold', size);
const HAIR = 0.01;

/** A tall page of this width, with no done row. */
const tall = (width: number, scale: number, height = 1200) =>
    open(width, height, scale, 0, { doneWordsLines: 0 }).maxHeight;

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
        expect(open(640, 375, 1, 44).maxHeight).toBe(375 - (60 + 20 + 36 + 4));
    });

    it.each([
        [372, 'shown'],
        [371, 'hidden'],
    ])(
        'sideways, %i px high, the step is %s: a line of words and its fade must fit under a row of 100',
        (height, step) => {
            expect(open(640, height, 1, 100).step).toBe(step);
        },
    );

    it.each([
        [320, 'shown'],
        [319, 'hidden'],
    ])('sideways with no done row, %i px high, the step is %s', (height, step) => {
        expect(open(640, height, 1, 100, { doneWordsLines: 0 }).step).toBe(step);
    });

    it.each([
        [352, 580],
        [353, 592],
    ])('at %i px and 200%% the words start where the row of that width puts them', (width, expected) => {
        expect(open(width, 900, 2, 200).maxHeight).toBe(expected);
    });

    it('does not end at a lone row that is far below two lines', () => {
        expect(open(320, 568, 1, 132, { rows: 1, doneWordsLines: 4 }).maxHeight).toBe(376);
        expect(open(320, 568, 1, 132, { rows: 1, doneWordsLines: 3 }).maxHeight).toBe(384);
        expect(open(320, 568, 1, 132, { rows: 2, doneWordsLines: 3 }).maxHeight).toBe(376);
    });
});

describe('footHeightOf on its thresholds (D190, D196)', () => {
    const question = { words: 'Stop?', stop: 'Stop all', keep: 'Keep them', back: 'Back' };
    // Every label has 12 px at each side, and 8 px stand between two buttons.
    const pill = (text: string, scale: number) => inter(text, 16 * scale) + 24;
    const height = (scale: number, rows: number) =>
        24 * scale + 8 + rows * Math.max(52, 24 * scale + 16) + (rows - 1) * 8;
    const answers = pill('Stop all', 2) + 8 + pill('Keep them', 2);
    const all = pill('Back', 2) + 8 + answers;

    it.each([
        [all, 1],
        [all - HAIR, 2],
        [answers, 2],
        [answers - HAIR, 3],
    ])('at %f px the question takes %i rows of buttons', (width, rows) => {
        expect(footHeightOf({ scale: 2, width, question })).toBe(height(2, rows));
    });
});

describe('from the words of a done row to the height of the dock', () => {
    it.each([
        [320, 568, 1.5, 396],
        [320, 568, 2, 384],
        [360, 740, 2, 528],
        // Measured 480 with the buttons beside the name (D197 puts them under it: its longest word does not fit).
        [375, 667, 1.5, 455],
        [375, 667, 2, 480],
        [390, 844, 2, 512],
    ])('at %ix%i, scale %s, makes the dock %i', (width, height, scale, dock) => {
        const { buttons, nameWidth } = form(width, height, scale);
        const nameHeight = doneNameHeight('Roast the chicken', 'Done 2 min ago', {
            width: nameWidth,
            scale,
            pageWidth: width,
        });

        expect(open(width, height, scale, nameHeight, { buttons }).maxHeight).toBe(dock);
    });

    it('starts the words lower for a name of three lines at 320 px and 200%', () => {
        const at = { width: form(320, 568, 2).nameWidth, scale: 2, pageWidth: 320 };

        expect(doneNameHeight('Caramelise the red onions slowly', 'Done 2 min ago', at)).toBe(3 * 40);
        expect(doneNameHeight('Roast the chicken', 'Done 2 min ago', at)).toBe(2 * 40);
    });
});

describe('doneRowForm, one form for every done row (D197)', () => {
    /** A button: as high as it is wide at least, with 12 px at each side of its label. */
    const pill = (text: string, scale: number) => Math.max(48, 24 * scale + 16, inter(text, 16 * scale) + 24);
    /** Beside the name stand the bell and the two buttons, with their gaps. */
    const taken = (scale: number) => 48 + pill(BUTTONS.add, scale) + pill(BUTTONS.stop, scale) + 40;
    const word = inter('chicken', typeRole.cardTitle.size);
    const at = (width: number, names: readonly string[] = ['chicken']) =>
        doneRowForm(names, BUTTONS, { room: { width: 900, height: 900, scale: 1 }, width });

    it('keeps the buttons beside the name while its longest word fits there', () => {
        const width = taken(1) + word;

        const beside = at(width + HAIR);

        expect(beside.buttons).toBe('beside');
        expect(beside.nameWidth).toBeCloseTo(word, 1);
        expect(at(width - HAIR)).toEqual({ buttons: 'under', nameWidth: width - HAIR - 64 });
    });

    it('puts them under every row when one name has a word that does not fit', () => {
        expect(at(taken(1) + word + 1, ['Rice', 'chicken stockpot']).buttons).toBe('under');
    });

    it('asks whether each word fits, not the whole name', () => {
        expect(form(375, 667, 1).buttons).toBe('beside');
    });

    it('gives a short label a button of its least width', () => {
        const space = { room: { width: 900, height: 900, scale: 1 }, width: 600 };

        expect(doneRowForm(['Rice'], { add: 'a', stop: 'b' }, space).nameWidth).toBe(600 - 48 - 48 - 48 - 40);
    });

    it.each([
        [320, 2, 'under', 288 - 60],
        [352, 2, 'under', 320 - 60],
        [353, 2, 'under', 321 - 64],
        [480, 2, 'under', 448 - 64],
    ])('at a page %i px wide and scale %s the buttons stand %s the name', (width, scale, buttons, nameWidth) => {
        expect(form(width, 900, scale, ['Rice'])).toEqual({ buttons, nameWidth });
    });

    it('keeps them beside a short name above the narrow page', () => {
        expect(form(481, 900, 2, ['Rice']).buttons).toBe('beside');
    });

    it.each([
        [667, 375, 2],
        [640, 416, 3],
    ])('keeps them beside the name on a sideways page %ix%i at scale %s', (width, height, scale) => {
        expect(form(width, height, scale, ['Caramelisationcaramelisation']).buttons).toBe('beside');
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

    it('counts nothing for no words', () => {
        expect(count([], 300)).toBe(0);
    });

    it('grows the name row with the text', () => {
        expect(doneNameHeight('Water', 'Done just now', { width: 600, scale: 2, pageWidth: 800 })).toBe(88);
    });

    it('takes more than one line for a word wider than its column', () => {
        const width = labelWidth('Caramelised', 'interRegular', 16) / 2;

        expect(count(['Caramelised'], width + HAIR)).toBe(2);
        expect(count(['Caramelised'], width - HAIR)).toBe(3);
    });
});

describe('doneWordsInsetOf', () => {
    it.each([
        [390, 844, 1, 60],
        [320, 568, 2, 0],
        [667, 375, 1, 0],
        [900, 400, 1, 60],
    ])('starts the cook’s words, on %s by %s at %s, at %s', (width, height, scale, inset) => {
        expect(doneWordsInsetOf({ width, height, scale })).toBe(inset);
    });
});

describe('the form of the Finish question’s buttons (D219)', () => {
    const question = { words: '1 timer still running', back: 'Back', stop: 'Stop it', keep: 'Keep it' };

    it.each([
        ['one row with Back’s arrow on a phone', 358, 1, 'rowWithArrow'],
        ['one row, the arrow gone before a second row', 244, 1, 'row'],
        ['filled rows where Back needs its own', 288, 2, 'filled'],
        ['filled rows one above the other', 200, 2, 'filled'],
    ])('%s', (_, width, scale, form) => {
        expect(questionFormOf(question, width, scale)).toBe(form);
    });
});
