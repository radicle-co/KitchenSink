/** CL-651: where a cooking line may wrap, the role it is set in, where a wide word breaks, and the hanging indent. */
import { describe, expect, it } from 'vitest';

import { fitLine, fitRow, keepsHangingIndent, type LineRole } from '../fitLine.js';
import { softHyphenate } from '../softHyphenate.js';
import { wordWidthEm } from '../wordWidth.js';

const SHY = '\u00ad';
const plain = (text: string): string => text.replaceAll(SHY, '');

describe('fitLine', () => {
    // Widths in em: temperature. 6.09, Worcestershire 7.25, Schwarzwälderkirschtorte 12.38. Sizes: 28 and 18 at 1x.
    it.each<[string, number, number, LineRole]>([
        ['room temperature.', 358, 1, 'readingLarge'],
        ['Worcestershire', 358, 1.5, 'readingLarge'],
        ['room temperature.', 328, 2, 'readingBody'],
        ['room temperature.', 358, 2, 'readingLarge'],
        ['Worcestershire', 328, 2, 'readingBody'],
    ])('sets %s on a %d row at %dx in %s with no hyphens', (text, rowWidth, scale, typeRole) => {
        expect(fitLine(text, rowWidth, 'readingLarge', scale)).toEqual({ typeRole, text });
    });

    it('fits a word exactly as wide as the row, and not one a hundredth wider', () => {
        const width = wordWidthEm('Worcestershire') * 56;

        expect(fitLine('Worcestershire', width, 'readingLarge', 2).typeRole).toBe('readingLarge');
        expect(fitLine('Worcestershire', width - 0.01, 'readingLarge', 2).typeRole).toBe('readingBody');
    });

    it('grows no further than the reading cap', () => {
        expect(fitLine('Worcestershire', 406.1, 'readingLarge', 3).typeRole).toBe('readingLarge');
    });

    it('hyphenates only the word that cannot fit, and never goes below readingBody', () => {
        const fitted = fitLine('Die Schwarzwälderkirschtorte, warm.', 328, 'readingLarge', 2);

        expect(fitted.typeRole).toBe('readingBody');
        expect(plain(fitted.text)).toBe('Die Schwarzwälderkirschtorte, warm.');
        expect(fitted.text.startsWith('Die S')).toBe(true);
        expect(fitted.text.endsWith(' warm.')).toBe(true);
        expect(fitted.text).toContain(SHY);
    });

    it('keeps a readingBody line in readingBody', () => {
        expect(fitLine('Stir.', 358, 'readingBody', 2).typeRole).toBe('readingBody');
    });

    it('lets a dash end a word, as the platforms break there', () => {
        expect(fitLine('slow-simmering', 328, 'readingLarge', 2).typeRole).toBe('readingLarge');
    });
});

describe('where a line may wrap', () => {
    // A no-break space is not a place to wrap, nor is a hyphen before a digit (UAX 14, LB25).
    it.each([
        '350\u00a0°F/180\u00a0°C',
        '2\u00a0tablespoons',
        '2\u2007tablespoons',
        '2\u202ftablespoons',
        '2\ufefftablespoons',
        '350-375°F',
    ])('measures %j as one word', (unit) => {
        const width = wordWidthEm(unit) * 56;

        expect(fitLine(unit, width, 'readingLarge', 2).typeRole).toBe('readingLarge');
        expect(fitLine(unit, width - 0.01, 'readingLarge', 2).typeRole).toBe('readingBody');
    });
});

describe('softHyphenate', () => {
    it('breaks an English word at its pattern points', () => {
        expect(softHyphenate('temperature', 5)).toBe(`tem${SHY}per${SHY}a${SHY}ture`);
    });

    it.each([
        'Schwarzwälderkirschtorte',
        'Worcestershire',
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        'wa\u0308wa\u0308wa\u0308wa\u0308wa\u0308wa\u0308',
    ])('gives %s pieces that each fit with their hyphen, and loses nothing', (word) => {
        const pieces = softHyphenate(word, 3).split(SHY);

        expect(pieces.join('')).toBe(word);

        for (const piece of pieces) {
            expect(piece).not.toBe('');
            expect(wordWidthEm(`${piece}-`)).toBeLessThanOrEqual(3);
        }
    });

    it.each([
        ['joined', '\u{1F468}\u200d\u{1F373}'],
        ['flag', '\u{1F1EE}\u{1F1F9}'],
        ['skin tone', '\u{1F44D}\u{1F3FD}'],
        ['subdivision flag', '\u{1F3F4}\u{E0067}\u{E0062}\u{E007F}'],
    ])('keeps a %s emoji whole', (_name, emoji) => {
        const pieces = softHyphenate(`aaaa${emoji.repeat(4)}aaaa`, 1).split(SHY);

        expect(pieces.join('').split(emoji)).toHaveLength(5);

        for (const piece of pieces) {
            expect(piece.replaceAll(emoji, '')).toMatch(/^a*$/);
        }
    });

    it('keeps a combining mark with its letter', () => {
        for (const piece of softHyphenate('wa\u0308'.repeat(12), 2).split(SHY)) {
            expect(piece).not.toMatch(/^\p{M}/u);
        }
    });
});

describe('keepsHangingIndent', () => {
    it.each<[number, LineRole, number, boolean]>([
        [224, 'readingLarge', 1, true],
        [223.72, 'readingLarge', 1, false],
        [448, 'readingLarge', 2, true],
        [447.99, 'readingLarge', 2, false],
        [288, 'readingBody', 2, true],
    ])('on a %d column in %s at %dx is %s', (column, role, scale, keeps) => {
        expect(keepsHangingIndent(column, role, scale)).toBe(keeps);
    });
});

describe('fitRow', () => {
    // In a hanging row the words are drawn beside the box: the row less the box and the 12 gap.
    it.each<[string, number, number, LineRole, LineRole, boolean]>([
        ['Kirschwasserbrandy', 288, 1, 'readingLarge', 'readingBody', false],
        ['Kirschwasserbrandy', 361, 2, 'readingBody', 'readingBody', true],
        ['Donaudampfschifffahrt', 328, 1, 'readingLarge', 'readingBody', false],
    ])('fits %s on a %d row at %dx to the column it is drawn in', (text, rowWidth, scale, role, typeRole, broken) => {
        const fitted = fitRow(text, rowWidth, role, scale, 12);

        expect(fitted.hanging).toBe(true);
        expect(fitted.typeRole).toBe(typeRole);
        expect(fitted.text.includes(SHY)).toBe(broken);
        expect(plain(fitted.text)).toBe(text);
    });

    // The column is 166 (170 beside the smaller box): under 8 em at 28, over 8 em at 18. The step down must not bring the indent back.
    it('decides the hanging indent on the unstepped size', () => {
        expect(fitRow('Worcestershire', 200, 'readingLarge', 1, 12)).toMatchObject({
            hanging: false,
            typeRole: 'readingBody',
        });
    });

    it('fits a line with no hanging indent to the whole row', () => {
        expect(fitRow('Worcestershire', 270, 'readingLarge', 2, 12)).toEqual({
            hanging: false,
            typeRole: 'readingBody',
            text: 'Worcestershire',
        });
    });
});
