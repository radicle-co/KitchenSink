/** CL-651: where a cooking line may wrap, the role it is set in, where a wide word breaks, and the hanging indent. */
import { describe, expect, it } from 'vitest';

import { boxRoomAt, fitLine, fitRow, keepsHangingIndent, type LineRole, androidHyphenation } from '../fitLine.js';
import { typeRole } from '../../tokens/typography.js';
import { softHyphenate as hyphenateIn } from '../softHyphenate.js';
import { wordWidthEm as emIn } from '../wordWidth.js';

const SHY = '\u00ad';
const plain = (text: string): string => text.replaceAll(SHY, '');

/** A width in the face of the reading lines, which every row here is set in. */
const wordWidthEm = (word: string): number => emIn(word, 'interRegular');
const softHyphenate = (word: string, maxEm: number): string => hyphenateIn(word, maxEm, 'interRegular');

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

    // Android ends no word at a typed hyphen or dash, so a zero-width space says where it may.
    it.each([
        ['medium-high', 'medium-\u200bhigh'],
        ['350\u2013375\u00b0F', '350\u2013\u200b375\u00b0F'],
        ['350-375\u00b0F', '350-375\u00b0F'],
        ['-20\u00b0C', '-20\u00b0C'],
        ['\u201318\u00b0C', '\u201318\u00b0C'],
        ['Simmer 5--10 minutes.', 'Simmer 5--10 minutes.'],
        ['Rest--then', 'Rest--\u200bthen'],
        ['Stir\u2014then', 'Stir\u2014\u200bthen'],
        ['On medium-high, slow-simmer.', 'On medium-\u200bhigh, slow-\u200bsimmer.'],
    ])('draws %s on a 328 row as %s', (text, drawn) => {
        expect(fitLine(text, 328, 'readingLarge', 2).text).toBe(drawn);
    });

    it('leaves Android no word over 44 characters where a hyphen joins two', () => {
        const { text } = fitLine('Mini-Schwarzw\u00e4lderkirschtorte', 370, 'readingLarge', 2);

        expect(text.replaceAll(SHY, '').replaceAll('\u200b', '')).toBe('Mini-Schwarzw\u00e4lderkirschtorte');

        for (const word of text.split(/[\s\u200b]/u)) {
            expect(word.length).toBeLessThanOrEqual(44);
        }
    });
});

describe('the exact boundaries', () => {
    // A slash, because a word that is handed on to be broken gains a break there even when it fits.
    it('adds no break to a word exactly as wide as the row', () => {
        const rowWidth = wordWidthEm('salt/pepper') * typeRole.readingBody.size;

        expect(fitLine('salt/pepper', rowWidth, 'readingBody', 1).text).toBe('salt/pepper');
    });

    it('leaves two letters either side of a letter-by-letter break', () => {
        expect(softHyphenate('xxxxxxxx', 0.1)).toBe(['xx', 'x', 'x', 'x', 'x', 'xx'].join(SHY));
    });

    it('leaves a part after a typed hyphen as typed when it just fits', () => {
        expect(softHyphenate('salt-Worcestershire', wordWidthEm('Worcestershire'))).toBe('salt-\u200bWorcestershire');
    });

    it('keeps a pattern piece whole when it just fits with its hyphen', () => {
        const pieces = ['tem', 'per', 'a', 'ture'];
        const widest = Math.max(...pieces.map((piece) => wordWidthEm(`${piece}-`)));

        expect(softHyphenate('temperature', widest)).toBe(pieces.join(SHY));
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

    // P76: a hyphen between digits reads as a range, so the fit never adds one to an amount.
    it.each([
        ['350-375°F/175-190°C', 358],
        ['350-375°F/175-190°C', 328],
        ['165-170°F/74-77°C', 288],
        ['350-375°F/175-190°C', 288],
        ['1234567890123456789012345', 288],
    ])('adds no hyphen to %s on a %i row, so the amount reads as typed', (text, rowWidth) => {
        const drawn = fitLine(text, rowWidth, 'readingBody', 2).text;

        expect(drawn).not.toContain(SHY);
        expect(drawn.replaceAll('\u200b', '')).toBe(text);
    });

    it('lets a too-wide temperature break after its typed hyphens and slash, with no added mark', () => {
        expect(fitLine('350-375°F/175-190°C', 358, 'readingBody', 2).text).toBe(
            '350-\u200b375°F/\u200b175-\u200b190°C',
        );
    });

    it('breaks letters away from a digit and a typed hyphen only', () => {
        expect(softHyphenate('200°C(180°Cfan)', 236 / 36)).toBe('200°\u00adC\u00ad(180°C\u00adfan)');
    });

    // A letter, `°` and `)` before a dash each leave a place to break; a minus sign does not.
    it('breaks after a dash that follows a letter, a degree sign or a bracket', () => {
        expect(softHyphenate('350°F-375°-(180)-190', 50)).toBe('350°F-\u200b375°-\u200b(180)-\u200b190');
    });

    // A minus sign is not a place to break: the cook would read the next line without it.
    it('never breaks after a minus sign', () => {
        expect(fitLine('-20°C/-4°F/-18°C.', 288, 'readingBody', 2).text).toBe('-20°C/\u200b-4°F/\u200b-18°C.');
    });

    it('leaves an amount that fits exactly as typed', () => {
        expect(fitLine('350°F/180°C', 358, 'readingBody', 2).text).toBe('350°F/180°C');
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
    // R2.7: a hanging row keeps its indent only when every word fits the column beside the box.
    it.each<[string, number, number, LineRole, LineRole, boolean]>([
        ['Kirschwasserbrandy', 288, 1, 'readingLarge', 'readingLarge', false],
        ['Kirschwasserbrandy', 358, 2, 'readingBody', 'readingBody', false],
        ['Kirschwasserbrandy', 370, 2, 'readingBody', 'readingBody', false],
        ['Donaudampfschifffahrt', 328, 1, 'readingLarge', 'readingLarge', false],
    ])('keeps %s whole on a %d row at %dx', (text, rowWidth, scale, role, typeRole, hanging) => {
        expect(fitRow(text, rowWidth, role, scale, 12)).toEqual({ hanging, typeRole, text });
    });

    // qse R1: the focus line steps down first, and the column is read at the stepped size.
    it('keeps the indent when every word fits the column at the stepped-down size', () => {
        expect(fitRow('Schwarzwälderkirschtorte', 328, 'readingLarge', 1, 12)).toEqual({
            hanging: true,
            typeRole: 'readingBody',
            text: 'Schwarzwälderkirschtorte',
        });
    });

    it('keeps the indent for a word exactly as wide as the column, and drops it a hundredth narrower', () => {
        const row = wordWidthEm('Kirschwasserbrandy') * 36 + boxRoomAt('readingBody', 2, 12);

        expect(fitRow('Kirschwasserbrandy', row, 'readingBody', 2, 12).hanging).toBe(true);
        expect(fitRow('Kirschwasserbrandy', row - 0.01, 'readingBody', 2, 12).hanging).toBe(false);
    });

    it('reads the column beside the box at the stepped-down size', () => {
        const word = 'Schwarzwälderkirschtorten';
        const row = wordWidthEm(word) * 18 + boxRoomAt('readingBody', 1, 12);

        expect(fitRow(word, row, 'readingLarge', 1, 12).hanging).toBe(true);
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

describe('androidHyphenation', () => {
    it('asks Android to draw the hyphen only for a text that may break at a soft hyphen', () => {
        expect(androidHyphenation('Schwarz\u00adwald')).toBe('normal');
        expect(androidHyphenation('Stir in 1-2 eggs, salt/\u200bpepper.')).toBeUndefined();
    });
});

describe('softHyphenate and the longest word Android hyphenates', () => {
    const size = typeRole.readingBody.size * 2;

    it.each(
        ['Schwarzwaelderkirschtorte.', 'Schwarzwälderkirschtorte.'].flatMap((word) =>
            [288, 370, 379].map((row) => [word, row] as const),
        ),
    )('keeps %s on a %d row within 44 characters, every piece on the row', (word, row) => {
        const broken = softHyphenate(word, row / size);

        expect(broken.length).toBeLessThanOrEqual(44);
        expect(plain(broken)).toBe(word);

        for (const piece of broken.split(SHY)) {
            expect(wordWidthEm(`${piece}-`)).toBeLessThanOrEqual(row / size);
        }
    });

    // A combining mark adds one character and no break point: 23 letters make 43, one mark makes 44, 24 letters 45.
    it('leaves a word of 44 characters as it was, and joins the pieces of one of 45', () => {
        const atLimit = softHyphenate(`q\u0301${'q'.repeat(22)}`, 8);
        const over = softHyphenate('q'.repeat(24), 8);

        expect(atLimit).toHaveLength(44);
        expect(atLimit.split(SHY)).toHaveLength(21);
        expect(over.length).toBeLessThanOrEqual(44);
        expect(over.split(SHY).length).toBeLessThan(22);
    });

    it.each([
        ['no hyphen beside its digit', `${'q'.repeat(10)}7${'q'.repeat(14)}`, 8, 'qqqqq|qqqq|q7qqq|qqqqq|qqqq|qq'],
        ['pieces of half the row', `q\u0301${'q'.repeat(23)}`, 8, 'q\u0301qqq|qqqqq|qqqqq|qqqqq|qqqqq'],
        ['pieces of half the row', 'Schwarzwaelderkirschtorte.', 379 / size, 'Schwarz|waelderki|rschtorte.'],
    ])('joins to %s: %s', (_, word, maxEm, drawn) => {
        expect(softHyphenate(word, maxEm).replaceAll(SHY, '|')).toBe(drawn);
    });

    it('adds nothing but break points to a word over the limit', () => {
        expect(plain(softHyphenate('q'.repeat(50), 20))).toBe('q'.repeat(50));
    });

    it('keeps a joined piece of exactly half the row', () => {
        expect(softHyphenate('q'.repeat(46), 2 * wordWidthEm('qqqqqq-')).replaceAll(SHY, '|')).toBe(
            `${'qqqqqq|'.repeat(7)}qqqq`,
        );
    });

    it('breaks after a run of dashes, never inside it', () => {
        expect(softHyphenate('Worcestershire--temperature', wordWidthEm('Worcestershire--'))).toBe(
            'Worcestershire--\u200btemperature',
        );
    });

    it('measures each part, not the whole word', () => {
        const part = ['qq', ...Array<string>(16).fill('q'), 'qq'].join(SHY);

        expect(softHyphenate(`${'q'.repeat(20)}/${'q'.repeat(20)}`, 8)).toBe(
            `${['qq', ...Array<string>(17).fill('q'), 'q/'].join(SHY)}\u200b${part}`,
        );
    });
});
