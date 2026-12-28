/**
 * The look-alike rules on small made inputs, so that each rule fails alone. The expected rows are written by hand.
 */
import { describe, expect, it } from 'vitest';

import { byCodeUnit } from '../../unicode17/byCodeUnit.js';
import { deriveGapSigns, deriveLookAlikes, type LookAlikeSource } from '../deriveLookAlikes.js';

interface Made {
    readonly letters?: readonly string[];
    readonly marks?: readonly string[];
    readonly scripts?: Readonly<Record<string, string>>;
    /** Capital and small letter. */
    readonly cases?: readonly (readonly [string, string])[];
    readonly names?: Readonly<Record<string, string>>;
    readonly confusables?: Readonly<Record<string, string>>;
}

const codePointOf = (character: string): number => character.codePointAt(0) ?? 0;

function makeSource(made: Made): LookAlikeSource {
    const scripts = new Map(Object.entries(made.scripts ?? {}).map(([c, s]) => [codePointOf(c), s]));
    const names = new Map(Object.entries(made.names ?? {}).map(([c, n]) => [codePointOf(c), n]));
    const marks = new Set((made.marks ?? []).map(codePointOf));

    return {
        // Both ends of a case pair are letters.
        letters: [...(made.letters ?? []), ...(made.cases ?? []).flat()].map(codePointOf),
        isMark: (codePoint) => marks.has(codePoint),
        scriptOf: (codePoint) => scripts.get(codePoint) ?? 'Cyrillic',
        lowercase: new Map((made.cases ?? []).map(([up, low]) => [codePointOf(up), codePointOf(low)])),
        uppercase: new Map((made.cases ?? []).map(([up, low]) => [codePointOf(low), codePointOf(up)])),
        nameOf: (codePoint) => names.get(codePoint),
        confusables: new Map(Object.entries(made.confusables ?? {})),
    };
}

const rowsOf = (made: Made): Record<string, string> => Object.fromEntries(deriveLookAlikes(makeSource(made)).rows);

describe('deriveLookAlikes', () => {
    it("takes a letter's own look", () => {
        expect(rowsOf({ letters: ['\u0430'], confusables: { '\u0430': 'a' } })).toEqual({ '\u0430': 'a' });
    });

    it("takes the look of the letter's capital when the letter has none", () => {
        const made = { letters: ['\u0432'], cases: [['\u0412', '\u0432']] as const, confusables: { '\u0412': 'B' } };

        expect(rowsOf(made)).toEqual({ '\u0432': 'b' });
    });

    it('gives a row to a letter with no case', () => {
        expect(rowsOf({ letters: ['\ua4d0'], confusables: { '\ua4d0': 'B' } })).toEqual({ '\ua4d0': 'b' });
    });

    it('gives no row to a letter that lower-casing or NFKD changes, or to an ASCII letter', () => {
        const made = {
            letters: ['\u0412', '\uff41', 'a'],
            cases: [['\u0412', '\u0432']] as const,
            confusables: { '\u0412': 'B', '\uff41': 'a', a: 'b' },
        };

        // Only the small letter of the pair has a row, from its capital's look.
        expect(rowsOf(made)).toEqual({ '\u0432': 'b' });
    });

    it('gives no row to a mark, a digit or any other character that is not a letter', () => {
        expect(rowsOf({ marks: ['\u0301'], confusables: { '\u0301': 'l', '\u0660': 'o' } })).toEqual({});
    });

    it('reads rn as m, an i as l and a capital O as o', () => {
        const made = {
            letters: ['\u0430', '\u0431', '\u0434'],
            confusables: { '\u0430': 'rn', '\u0431': 'i', '\u0434': 'O' },
        };

        expect(rowsOf(made)).toEqual({ '\u0430': 'm', '\u0431': 'l', '\u0434': 'o' });
    });

    it('takes a target of one ASCII letter only, outside Latin', () => {
        expect(rowsOf({ letters: ['\u0430', '\u0431'], confusables: { '\u0430': 'oo', '\u0431': '\u025b' } })).toEqual(
            {},
        );
    });

    it('drops the marks of a Latin target, and takes several letters for a Latin letter', () => {
        const made = {
            letters: ['\u0142', '\ua74f'],
            scripts: { '\u0142': 'Latin', '\ua74f': 'Latin' },
            marks: ['\u0338'],
            confusables: { '\u0142': 'l\u0338', '\ua74f': 'oo' },
        };

        expect(rowsOf(made)).toEqual({ '\u0142': 'l', '\ua74f': 'oo' });
    });

    it('takes the letter in the name of a Latin small letter that the file omits', () => {
        const made = {
            letters: ['\u01ab', '\u027e', '\u0237', '\u1d00'],
            scripts: { '\u01ab': 'Latin', '\u027e': 'Latin', '\u0237': 'Latin', '\u1d00': 'Latin' },
            names: {
                '\u01ab': 'LATIN SMALL LETTER T WITH PALATAL HOOK',
                '\u027e': 'LATIN SMALL LETTER R WITH FISHHOOK',
                '\u0237': 'LATIN SMALL LETTER DOTLESS J',
                '\u1d00': 'LATIN LETTER SMALL CAPITAL A',
            },
        };

        expect(rowsOf(made)).toEqual({ '\u01ab': 't', '\u027e': 'r', '\u0237': 'j' });
    });

    it('does not read the name of a letter of another script', () => {
        expect(rowsOf({ letters: ['\u0430'], names: { '\u0430': 'LATIN SMALL LETTER A' } })).toEqual({});
    });

    it('keeps one letter of a script for each target: both looks, then the capital, then its own', () => {
        // Own look only, the capital's look only, and both. The one with both has the highest code point on purpose.
        const made = {
            letters: ['\u0431', '\u0433', '\u0435'],
            cases: [
                ['\u0413', '\u0433'],
                ['\u0415', '\u0435'],
            ] as const,
            confusables: { '\u0431': 'h', '\u0413': 'H', '\u0435': 'h', '\u0415': 'H' },
        };
        const derived = deriveLookAlikes(makeSource(made));

        expect(Object.fromEntries(derived.rows)).toEqual({ '\u0435': 'h' });
        expect(derived.dropped).toEqual(['\u0433', '\u0431']);
    });

    it('breaks a tie with the lower code point', () => {
        const made = { letters: ['\u0435', '\u0431'], confusables: { '\u0431': 'h', '\u0435': 'h' } };

        expect(rowsOf(made)).toEqual({ '\u0431': 'h' });
    });

    it('keeps every Latin letter, and one for each script of the others', () => {
        const made = {
            letters: ['\u0251', '\u1d03', '\u0430', '\u03b1'],
            scripts: { '\u0251': 'Latin', '\u1d03': 'Latin', '\u03b1': 'Greek' },
            confusables: { '\u0251': 'a', '\u1d03': 'a', '\u0430': 'a', '\u03b1': 'a' },
        };

        expect(Object.keys(rowsOf(made)).sort(byCodeUnit)).toEqual(['\u0251', '\u03b1', '\u0430', '\u1d03']);
    });
});

describe('deriveGapSigns', () => {
    it('takes the apostrophe, the fillers, the apostrophe signs of four scripts and the capitals of those signs', () => {
        const made = {
            cases: [['\ua78b', '\ua78c']] as const,
            scripts: {
                '\u02bc': 'Common',
                '\ua78c': 'Latin',
                '\u1fbd': 'Greek',
                '\u0374': 'Inherited',
                '\u05f3': 'Hebrew',
            },
            confusables: { '\u02bc': "'", '\ua78c': "'", '\u1fbd': "'", '\u0374': "'", '\u05f3': "'", '\u02ba': '"' },
        };

        expect([...deriveGapSigns(makeSource(made))].sort(byCodeUnit)).toEqual(
            ["'", '\u02bc', '\u0374', '\u115f', '\u1160', '\u1fbd', '\u3164', '\ua78b', '\ua78c', '\uffa0'].sort(
                byCodeUnit,
            ),
        );
    });
});
