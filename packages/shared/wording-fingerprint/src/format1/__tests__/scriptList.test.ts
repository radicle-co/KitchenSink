// @vitest-environment node
/**
 * The scripts that format 1 writes words in. A letter of every script of Unicode is doubled: in a spaced script the two
 * make one word, and in any other they make two.
 */
import { describe, expect, it } from 'vitest';

import { loadUnicodeData } from '../../../scripts/loadUnicodeData.js';
import { comparisonWords } from '../comparisonWords.js';

const DATA = await loadUnicodeData();

const SPACED = [
    'Arabic',
    'Armenian',
    'Bengali',
    'Cyrillic',
    'Devanagari',
    'Ethiopic',
    'Georgian',
    'Greek',
    'Gujarati',
    'Gurmukhi',
    'Hangul',
    'Hebrew',
    'Kannada',
    'Latin',
    'Malayalam',
    'Oriya',
    'Sinhala',
    'Tamil',
    'Telugu',
    'Thaana',
];

/** The code points of each letter, in order. */
const LETTERS = DATA.letter.flatMap(([first, last]) =>
    Array.from({ length: last - first + 1 }, (_, offset) => first + offset),
);

const SCRIPTS_OF = new Map<number, string[]>();

for (const [script, ranges] of DATA.scriptExtensions) {
    for (const [first, last] of ranges) {
        for (let codePoint = first; codePoint <= last; codePoint += 1) {
            SCRIPTS_OF.set(codePoint, [...(SCRIPTS_OF.get(codePoint) ?? []), script]);
        }
    }
}

/** A letter of this script alone that the rules leave as it is, so no look-alike row joins it to its neighbour. */
function plainLetterOf(script: string): string | undefined {
    const codePoint = LETTERS.find((letter) => {
        const character = String.fromCodePoint(letter);

        return SCRIPTS_OF.get(letter)?.join() === script && comparisonWords(character).join(' ') === character;
    });

    return codePoint === undefined ? undefined : String.fromCodePoint(codePoint);
}

describe('the script list of format 1', () => {
    it('joins two letters in the scripts with spaces, and in no other', () => {
        const joining: string[] = [];
        let tried = 0;

        for (const script of DATA.scriptExtensions.keys()) {
            const letter = script === 'Common' || script === 'Inherited' ? undefined : plainLetterOf(script);

            if (letter !== undefined) {
                tried += 1;

                if (comparisonWords(`${letter}${letter}`).length === 1) {
                    joining.push(script);
                }
            }
        }

        expect(tried).toBeGreaterThan(140);
        expect(joining.sort()).toEqual(SPACED);
    }, 60_000);
});
