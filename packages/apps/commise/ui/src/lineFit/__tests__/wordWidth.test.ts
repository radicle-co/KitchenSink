// @vitest-environment node
/** CL-651: the generated width table measures a word as the font file does, and is not stale. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';

import { measureTextWidth } from '../../testing/measureText.js';
import { bodyFontFace } from '../../tokens/scale.js';
import { renderLineWidthsModule } from '../lineWidthsSource.js';
import { wordWidthEm as emIn } from '../wordWidth.js';

const face = bodyFontFace.normal;

/** A width in the face of the reading lines, which every row here is set in. */
const wordWidthEm = (word: string): number => emIn(word, 'interRegular');

describe('wordWidthEm', () => {
    // Neither is drawn: a soft hyphen until a line breaks on it, and a byte order mark never.
    it.each(['\u00adtemperature', '\ufefftemperature', '\u200btemperature'])(
        'gives %j the width of the word alone',
        (word) => {
            expect(wordWidthEm(word)).toBeCloseTo(5.8, 2);
        },
    );

    // The font file itself is the oracle: the table must give what the face gives, kerning included.
    it.each(['temperature.', 'Worcestershire', 'Schwarzwälderkirschtorte', 'AVATAR', 'To.', '½–⅓'])(
        'measures %s as the face does',
        (word) => {
            expect(wordWidthEm(word)).toBeCloseTo(measureTextWidth(word, face, 1), 5);
        },
    );

    it.each([
        ['temperature', 5.8],
        ['temperature.', 6.09],
        ['Worcestershire', 7.25],
        ['Schwarzwälderkirschtorte', 12.38],
    ])('gives %s %f em', (word, em) => {
        expect(wordWidthEm(word)).toBeCloseTo(em, 2);
    });

    it('kerns a pair the face kerns', () => {
        expect(wordWidthEm('",')).toBeLessThan(wordWidthEm('"') + wordWidthEm(','));
    });

    it('counts a character the table does not hold as a whole em, so an unknown word fails safe', () => {
        expect(wordWidthEm('漢字')).toBe(2);
    });

    it('reads a decomposed umlaut as its composed letter', () => {
        expect(wordWidthEm('wa\u0308lder')).toBe(wordWidthEm('wälder'));
    });

    it('gives a soft hyphen no width', () => {
        expect(wordWidthEm('tem\u00adper')).toBe(wordWidthEm('temper'));
    });
});

describe('lineWidths.generated.ts', () => {
    it('is what the generator writes from the installed font', async () => {
        const path = fileURLToPath(new URL('../lineWidths.generated.ts', import.meta.url));
        const options = await prettier.resolveConfig(path);
        const expected = await prettier.format(renderLineWidthsModule(), { ...options, filepath: path });

        expect(readFileSync(path, 'utf8')).toBe(expected);
        // The generator shapes every character pair of three faces, which takes seconds on a loaded runner.
    }, 60_000);
});
