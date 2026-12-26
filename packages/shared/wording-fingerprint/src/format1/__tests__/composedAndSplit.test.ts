// @vitest-environment node
/**
 * A phone that sends composed letters and one that sends split letters give the same words. Every letter, mark and number
 * is compared, alone and inside a short text, and so is every letter that can take a mark, with each such mark once and
 * twice.
 */
import { describe, expect, it } from 'vitest';

import { comparisonForm } from '../comparisonWords.js';

const EVERY_CHARACTER: readonly string[] = Array.from({ length: 0x110000 }, (_, codePoint) =>
    codePoint >= 0xd800 && codePoint <= 0xdfff ? '' : String.fromCodePoint(codePoint),
).filter((character) => /[\p{L}\p{M}\p{N}]/u.test(character));

/** The base letters and the marks of every letter that splits. */
const SPLIT = EVERY_CHARACTER.map((character) => [...character.normalize('NFD')]).filter(
    (parts) => parts.length > 1 && parts.slice(1).every((part) => /\p{M}/u.test(part)),
);
const BASES = [...new Set(SPLIT.map(([base]) => base ?? ''))];
const MARKS = [...new Set(SPLIT.flatMap((parts) => parts.slice(1)))];

/** The texts whose forms differ in their composed or split spelling. */
function unequal(texts: Iterable<string>): string[] {
    const found: string[] = [];

    for (const text of texts) {
        const form = comparisonForm(text);

        if (comparisonForm(text.normalize('NFC')) !== form || comparisonForm(text.normalize('NFD')) !== form) {
            found.push(text);
        }
    }

    return found;
}

describe('composed and split spellings', () => {
    it('covers more than the plain letters', () => {
        expect(EVERY_CHARACTER.length).toBeGreaterThan(140_000);
        expect(MARKS.length).toBeGreaterThan(50);
    });

    it('give the same form for every letter, mark and number, alone and in a short text', () => {
        function* texts(): Generator<string> {
            for (const character of EVERY_CHARACTER) {
                yield character;
                yield `a ${character}b c`;
            }
        }

        expect(unequal(texts())).toEqual([]);
    }, 120_000);

    it('give the same form for each such letter with each mark, once and twice', () => {
        function* texts(): Generator<string> {
            for (const base of BASES) {
                for (const mark of MARKS) {
                    yield `${base}${mark}`;
                    yield `${base}${mark}${mark}`;
                }
            }
        }

        expect(unequal(texts())).toEqual([]);
    }, 120_000);

    it('give a mark twice the form of the mark once', () => {
        const unlike = BASES.flatMap((base) =>
            MARKS.filter((mark) => comparisonForm(`${base}${mark}`) !== comparisonForm(`${base}${mark}${mark}`)).map(
                (mark) => `${base}${mark}`,
            ),
        );

        expect(unlike).toEqual([]);
    }, 120_000);
});
