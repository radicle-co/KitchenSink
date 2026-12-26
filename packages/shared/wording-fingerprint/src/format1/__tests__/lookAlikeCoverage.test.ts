// @vitest-environment node
/**
 * How far format 1 reaches over every letter of Unicode. These tests read Unicode's own file and the engine's classes,
 * never the generated look-alike table, so a letter that the table lost or that the file omits shows here.
 */
import { readFileSync } from 'node:fs';

import { parseConfusables } from '@kitchensink/difference-check/parse-confusables';
import index from '@unicode/unicode-17.0.0';
import { describe, expect, it } from 'vitest';

import { loadUnicodeData } from '../../../scripts/loadUnicodeData.js';
import { comparisonWords } from '../comparisonWords.js';

const CONFUSABLES = parseConfusables(readFileSync(new URL('../../unicode17/confusables.txt', import.meta.url), 'utf8'));

const EVERY_CHARACTER: readonly string[] = Array.from({ length: 0x110000 }, (_, codePoint) =>
    codePoint >= 0xd800 && codePoint <= 0xdfff ? '' : String.fromCodePoint(codePoint),
).filter((character) => character !== '');

const formOf = (text: string): string => comparisonWords(text).join(' ');

const isAscii = (character: string): boolean => (character.codePointAt(0) ?? 0) < 0x80;

/** The Latin letters a character looks like by the file, read as the rule reads it. */
function targetOf(character: string): string | undefined {
    const target = CONFUSABLES[character];

    if (target === undefined) {
        return undefined;
    }

    const isLatin = /\p{sc=Latin}/u.test(character);
    const bare = isLatin ? target.normalize('NFD').replace(/\p{M}/gu, '') : target;

    if (bare === 'rn') {
        return 'm';
    }

    return (isLatin ? /^[A-Za-z]+$/ : /^[A-Za-z]$/).test(bare) ? bare : undefined;
}

describe('the letters that the file says look Latin', () => {
    const letters = EVERY_CHARACTER.filter(
        (character) => !isAscii(character) && /\p{L}/u.test(character) && targetOf(character) !== undefined,
    );
    const missed = letters.filter((letter) => formOf(letter) !== formOf(targetOf(letter) ?? ''));

    it('are all compared with their look, but the pinned ones', () => {
        expect(letters).toHaveLength(1349);
        expect(missed).toHaveLength(81);
        expect(missed.join('')).toBe(MISSED);
    });

    it('misses the ones that matter, which a reader of this list must know', () => {
        // Capital Greek nu and upsilon, soft sign, shha, straight u, palochka, sha, sigma and long s.
        expect(missed).toEqual(
            expect.arrayContaining([
                '\u039d',
                '\u03a5',
                '\u044c',
                '\u04bb',
                '\u04af',
                '\u04cf',
                '\u0448',
                '\u03c3',
                '\u017f',
            ]),
        );
    });
});

describe('every small Latin letter outside ASCII that NFKD leaves alone', () => {
    const letters = EVERY_CHARACTER.filter(
        (character) =>
            !isAscii(character) &&
            /\p{L}/u.test(character) &&
            /\p{sc=Latin}/u.test(character) &&
            character.normalize('NFKD') === character &&
            character.toLowerCase() === character,
    );

    it('reads as Latin letters, or is one of the pinned ones', () => {
        const without = letters.filter((letter) => !/^[a-z]+$/.test(formOf(letter)));

        expect(without).toHaveLength(242);
        expect(without.join('')).toBe(NO_ROW);
    });
});

describe('every digit', () => {
    const NAMES_OF_VALUES = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE'];
    const FOLDED = ['o', 'l', '2', '3', '4', '5', '6', '7', '8', '9'];

    it('compares by the value in its name', async () => {
        const { names } = await loadUnicodeData();
        const digits = EVERY_CHARACTER.filter((character) => /\p{Nd}/u.test(character));
        const wrong = digits.filter((digit) => {
            const name = names.get(digit.codePointAt(0) ?? 0) ?? '';
            const value = NAMES_OF_VALUES.findIndex((word) => name.endsWith(`DIGIT ${word}`));

            return value === -1 || formOf(digit) !== FOLDED[value];
        });

        expect(digits).toHaveLength(770);
        expect(wrong).toEqual([]);
    }, 60_000);
});

/** Whole words written with the look-alikes of one other script. */
describe('a word in the look-alikes of one script', () => {
    it.each([
        ['Cyrillic pasta', '\u0440\u0430\u0455\u0442\u0430', 'pasta'],
        ['Cyrillic cocoa', '\u0441\u043e\u0441\u043e\u0430', 'cocoa'],
        ['Greek capitals pot', '\u03a1\u039f\u03a4', 'pot'],
        ['Cherokee cake', '\u13df\u13aa\u13e6\u13ac', 'cake'],
        ['Lisu soup', '\ua4e2\ua4f3\ua4f4\ua4d1', 'soup'],
        ['Lisu bake', '\ua4d0\ua4ee\ua4d7\ua4f0', 'bake'],
    ])('reads %s as the word', (_name, written, word) => {
        expect(formOf(written)).toBe(formOf(word));
    });

    // Known misses: a letter that looks right and keeps no row, so the words differ.
    it.each([
        ['Cyrillic the with shha', '\u0422\u04bb\u0435', 'the'],
        ['Cyrillic hot with shha', '\u04bb\u043e\u0442', 'hot'],
    ])('misses %s', (_name, written, word) => {
        expect(formOf(written)).not.toBe(formOf(word));
    });
});

describe('no merge that we did not choose', () => {
    /** Letters and numbers that lower-casing and NFKD leave alone, the digits apart. */
    const settled = EVERY_CHARACTER.filter(
        (character) =>
            /[\p{L}\p{N}]/u.test(character) &&
            !/[\p{Nd}\p{sc=Latin}]/u.test(character) &&
            character.normalize('NFKD') === character &&
            character.toLowerCase() === character,
    );

    it('gives no two letters of one script the same form, but the pinned pairs', () => {
        const byScriptAndForm = new Map<string, string[]>();

        for (const character of settled) {
            const script = SCRIPT_PATTERNS.find(([, pattern]) => pattern.test(character))?.[0] ?? 'Unknown';
            const key = `${script}:${formOf(character)}`;
            byScriptAndForm.set(key, [...(byScriptAndForm.get(key) ?? []), character]);
        }

        const merged = Array.from(byScriptAndForm)
            .filter(([, characters]) => characters.length > 1)
            .map(([key, characters]) => `${key.split(':')[0]} ${characters.join('')}`);

        expect(merged.sort()).toEqual(MERGED);
    }, 60_000);

    it('gives a capital and its small letter the same form, but the pinned ones', () => {
        const differ = EVERY_CHARACTER.filter((character) => {
            const capital = character.toUpperCase();

            return (
                capital !== character &&
                [...capital].length === 1 &&
                capital.toLowerCase() === character &&
                formOf(capital) !== formOf(character)
            );
        });

        expect(differ.join('')).toBe(CASE_DIFFERS);
    }, 60_000);

    it('gives no letter an empty form, but the pinned ones', () => {
        const empty = EVERY_CHARACTER.filter((character) => /\p{L}/u.test(character) && formOf(character) === '');

        expect(empty.join('')).toBe(EMPTY);
    }, 60_000);
});

/** The engine's pattern of each script, with the names from the package. */
const SCRIPT_PATTERNS: readonly (readonly [string, RegExp])[] = index.Script.map((name) => [
    name,
    new RegExp(`\\p{sc=${name}}`, 'u'),
]);
const MISSED = '';
const NO_ROW = '';
const MERGED: readonly string[] = [];
const CASE_DIFFERS = '';
const EMPTY = '';
