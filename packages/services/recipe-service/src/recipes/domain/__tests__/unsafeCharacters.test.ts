/**
 * No honest text of the golden set of format 1 is refused. Two of its texts are not honest ones: one holds a Cyrillic
 * capital that looks like B, and one, which probes the engine's Unicode version, puts a Latin mark on a Devanagari
 * letter.
 */
import { GOLDEN_RUNS, GOLDEN_SET, GOLDEN_TITLES } from '@kitchensink/wording-fingerprint/golden-set';
import { describe, expect, it } from 'vitest';

import { unsafeWordOf } from '../unsafeCharacters.js';

const NOT_HONEST = ['\u0412ake', '\u092c\u1acf\u0323'];

const texts = [
    ...GOLDEN_SET.map(([text]) => text),
    ...GOLDEN_RUNS.flatMap(([steps]) => steps),
    ...GOLDEN_TITLES.map(([title]) => title),
];

describe('unsafeWordOf over the golden set', () => {
    it('refuses only the two words that no cook writes', () => {
        const refused = texts.flatMap((text) => unsafeWordOf(text)?.word ?? []);

        expect(texts.length).toBeGreaterThan(GOLDEN_SET.length);
        expect(refused).toEqual(NOT_HONEST);
    });
});

describe('unsafeWordOf, one word that two rules refuse', () => {
    it('answers mixed scripts', () => {
        expect(unsafeWordOf('a\u1d00\u0431')).toEqual({ reason: 'mixedScripts', word: 'a\u1d00\u0431' });
    });
});
