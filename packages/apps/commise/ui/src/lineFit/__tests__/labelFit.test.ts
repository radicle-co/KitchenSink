// @vitest-environment node
/**
 * Labels fit by arithmetic (`specs/008-cooking-mode/plan.md` section 11): the SemiBold widths are the font files' own, a digit has one width, and
 * the first label that fits wins.
 *
 * Mutation lens: measure a SemiBold label with the Regular table, give digits their proportional widths, compare with
 * `<` in place of `<=`, or return the first candidate when none fits, and a row fails.
 */
import { describe, expect, it } from 'vitest';

import { measureTextWidth } from '../../testing/measureText.js';
import { bodyFontFace, displayFontFace } from '../../tokens/scale.js';
import { firstThatFits, labelWidth, type LabelFace, type Labels } from '../labelFit.js';
import { wordWidthEm } from '../wordWidth.js';

const FONT_FILES = {
    manropeSemibold: displayFontFace.semibold,
    interSemibold: bodyFontFace.semibold,
    interRegular: bodyFontFace.normal,
} as const;
const FACES = Object.keys(FONT_FILES) as LabelFace[];

describe('labelWidth', () => {
    // The font file is the oracle. No digit here: digits take one width of their own, below.
    it.each([
        ['manropeSemibold', 0.03],
        ['interSemibold', 0.03],
        ['interRegular', 0],
    ] as const)('measures words in %s as the face does, kerning included, plus %f em', (face, reserve) => {
        for (const text of ['Nächster Schritt', 'AVATAR To.', 'Timer started']) {
            expect(labelWidth(text, face, 16)).toBeCloseTo(
                measureTextWidth(text, FONT_FILES[face], 16) + reserve * 16,
                5,
            );
        }
    });

    // Chromium's own widths at 1000 px (600 weight), a second oracle: opentype.js skips pairs that widen as well as pairs
    // that tighten, so the face alone reads short here.
    it.each([
        ['interSemibold', 'Timer started', 6516],
        ['interSemibold', 'cauliflower', 5360],
        ['manropeSemibold', 'Timer started', 6449],
        ['manropeSemibold', 'cauliflower', 5291],
    ] as const)('never measures %s "%s" narrower than a browser draws it', (face, text, px) => {
        expect(labelWidth(text, face, 1000)).toBeGreaterThanOrEqual(px);
    });

    // Accented pairs that tighten are left out to keep the shipped table small; the width then errs wide, never narrow.
    it.each(FACES)('never measures %s narrower than the face draws an accented word', (face) => {
        for (const text of ['Tête-à-tête', 'Ärger', 'Vořte Tölpel', 'LÝŽA']) {
            expect(labelWidth(text, face, 16)).toBeGreaterThanOrEqual(
                measureTextWidth(text, FONT_FILES[face], 16) - 1e-9,
            );
        }
    });

    // The wider of the tabular figure and the widest proportional one, in the face's own units.
    it.each<[LabelFace, number]>([
        ['manropeSemibold', 1284 / 2000],
        ['interSemibold', 1364 / 2048],
    ])('gives every digit of %s one width, with no kerning beside it', (face, em) => {
        for (const digit of '0123456789') {
            expect(labelWidth(digit, face, 1)).toBeCloseTo(em + 0.03, 8);
        }

        // One reserve for the pair, not one each.
        expect(labelWidth('7.', face, 1)).toBeCloseTo(em + labelWidth('.', face, 1), 8);
    });

    it('leaves the Regular table of the cooking lines as it was, digits proportional', () => {
        expect(wordWidthEm('1', 'interRegular')).toBeLessThan(wordWidthEm('0', 'interRegular'));
    });

    it.each(FACES)('gives an empty text no width in %s, and no reserve', (face) => {
        expect(labelWidth('', face, 16)).toBe(0);
    });
});

describe('firstThatFits', () => {
    const labels: Labels = ['Nächster Schritt', 'Weiter'];
    const long = labelWidth(labels[0], 'interSemibold', 32);

    it('takes the longest label that fits, an exact fit included', () => {
        expect(firstThatFits(labels, 'interSemibold', 32, long)).toBe('Nächster Schritt');
        expect(firstThatFits(labels, 'interSemibold', 32, long - 0.01)).toBe('Weiter');
    });

    it('gives the last label when none fits', () => {
        expect(firstThatFits(labels, 'interSemibold', 32, 1)).toBe('Weiter');
    });

    // 320 px less two 16 px edges leaves 288 for Back and Next step, so the words beside Back have under 200.
    it('shortens the German Next step at 320 px and 200% text', () => {
        expect(firstThatFits(labels, 'interSemibold', 32, 200)).toBe('Weiter');
    });

    it('returns one of the candidates for any room', () => {
        for (let room = 0; room <= 400; room += 7) {
            expect(labels).toContain(firstThatFits(labels, 'manropeSemibold', 28, room));
        }
    });
});
