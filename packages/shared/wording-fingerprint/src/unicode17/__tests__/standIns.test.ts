// @vitest-environment node
/**
 * The committed table of stand-in characters: the data file is the pinned one, a regeneration gives no diff, and the
 * rows of honest and disguised letters hold word for word.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { loadUnicodeData } from '../../../scripts/loadUnicodeData.js';
import { isBoxedLatin, isStandInLetter, isStandInSign } from '../../standIns.js';
import { renderStandIns } from '../renderStandIns.js';

const IDENTIFIER_TYPE_SHA256 = '924ac63faa97ed73420d6ac48d08279d90968c7da0502ab701e08bfbb9683c22';

const fileOf = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

const codePoint = (character: string): number => character.codePointAt(0) ?? 0;

describe('the vendored IdentifierType file', () => {
    it('is the pinned Unicode 17.0.0 file', () => {
        const text = fileOf('IdentifierType.txt');

        expect(createHash('sha256').update(text).digest('hex')).toBe(IDENTIFIER_TYPE_SHA256);
        expect(text).toContain('# Version: 17.0.0');
    });
});

describe('the table of stand-in characters', () => {
    it('is what the generator renders from the files and the pinned package', async () => {
        const rendered = renderStandIns(
            await loadUnicodeData(),
            fileOf('confusables.txt'),
            fileOf('IdentifierType.txt'),
        );

        expect(fileOf('standIns.generated.ts')).toBe(rendered);
    }, 60_000);

    it.each(['ɪ', 'ʙ', 'ɡ', 'ꜱ'])('holds the small capital or sound sign %s', (character) => {
        expect(isStandInLetter(codePoint(character))).toBe(true);
    });

    it.each(['ə', 'ɛ', 'ɔ', 'ɓ', 'ɗ', 'ı', 'ø', 'ł', 'đ', 'œ', 'æ', 'ﬁ', 'ｇ', 'ª', 'º', 'ـ', 'a'])(
        'leaves the letter %s of a living alphabet',
        (character) => {
            expect(isStandInLetter(codePoint(character))).toBe(false);
        },
    );

    it.each(['|', '℮', '×'])('holds the sign %s', (character) => {
        expect(isStandInSign(codePoint(character))).toBe(true);
    });

    it.each(['—', '’', '·', '№', '℃', '½', '①', '/'])('leaves the sign %s', (character) => {
        expect(isStandInSign(codePoint(character))).toBe(false);
    });

    it.each(['🅱', '🅰', 'ⓐ', '🇮', '🄫', '🄬', '🆊'])('holds the boxed letter %s', (character) => {
        expect(isBoxedLatin(codePoint(character))).toBe(true);
    });

    it.each(['🆕', '①', '©', 'a'])('leaves %s, which is no boxed letter', (character) => {
        expect(isBoxedLatin(codePoint(character))).toBe(false);
    });
});
