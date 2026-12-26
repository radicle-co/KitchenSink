// @vitest-environment node
/**
 * How far format 1 reaches over every letter of Unicode. These tests read Unicode's own file and the classes of the
 * pinned package, never the generated look-alike table, so a letter that the table lost or that the file omits shows here.
 */
import { readFileSync } from 'node:fs';

import { parseConfusables } from '@kitchensink/difference-check/parse-confusables';
import { describe, expect, it } from 'vitest';

import { loadUnicodeData } from '../../../scripts/loadUnicodeData.js';
import type { Range } from '../../unicode17/renderTables.js';
import { comparisonWords } from '../comparisonWords.js';

const CONFUSABLES = parseConfusables(readFileSync(new URL('../../unicode17/confusables.txt', import.meta.url), 'utf8'));

const DATA = await loadUnicodeData();

function classOf(ranges: readonly Range[] | undefined): (character: string) => boolean {
    const members = new Set<number>();

    for (const [first, last] of ranges ?? []) {
        for (let codePoint = first; codePoint <= last; codePoint += 1) {
            members.add(codePoint);
        }
    }

    return (character) => members.has(character.codePointAt(0) ?? 0);
}

const isLetter = classOf(DATA.letter);
const isMark = classOf(DATA.mark);
const isNumber = classOf(DATA.number);
const isDigit = classOf(DATA.decimalNumber);
const isLatin = classOf(DATA.script.get('Latin'));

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

    const latin = isLatin(character);
    const bare = latin
        ? Array.from(target.normalize('NFD'))
              .filter((part) => !isMark(part))
              .join('')
        : target;

    if (bare === 'rn') {
        return 'm';
    }

    return (latin ? /^[A-Za-z]+$/ : /^[A-Za-z]$/).test(bare) ? bare : undefined;
}

describe('the letters that the file says look Latin', () => {
    const letters = EVERY_CHARACTER.filter(
        (character) => !isAscii(character) && isLetter(character) && targetOf(character) !== undefined,
    );
    // The fold of an ASCII target, written out here so that the function under test does not make its own answer.
    const foldOf = (target: string): string => target.toLowerCase().replace(/[i1]/g, 'l').replace(/0/g, 'o');
    const missed = letters.filter((letter) => formOf(letter) !== foldOf(targetOf(letter) ?? ''));

    it('are all compared with their look, but the pinned ones', () => {
        expect(letters).toHaveLength(1349);
        expect(missed).toHaveLength(81);
        expect(missed.join('')).toBe(MISSED);
    });

    it('misses the ones that matter, which a reader of this list must know', () => {
        // Capital Greek nu and upsilon, soft sign, shha, straight u, palochka, sha, sigma and long s. The small soft sign
        // takes its capital's look and then loses the row to the Cyrillic ve, which looks like the same Latin letter.
        expect(missed).toEqual(
            expect.arrayContaining([
                '\u039d',
                '\u03a5',
                '\u042c',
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
            isLetter(character) &&
            isLatin(character) &&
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

    it('compares by the value in its name', () => {
        const digits = EVERY_CHARACTER.filter(isDigit);
        const wrong = digits.filter((digit) => {
            const name = DATA.names.get(digit.codePointAt(0) ?? 0) ?? '';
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
        expect(formOf(written)).toBe(word);
    });

    // Known misses: a letter that looks right and keeps no row, so it stays as it is.
    it.each([
        ['Cyrillic the with shha', '\u0422\u04bb\u0435', 't\u04bbe'],
        ['Cyrillic hot with shha', '\u04bb\u043e\u0442', '\u04bbot'],
    ])('misses %s', (_name, written, form) => {
        expect(formOf(written)).toBe(form);
    });
});

describe('no merge that we did not choose', () => {
    /** Letters and numbers that lower-casing and NFKD leave alone, the digits apart. */
    const settled = EVERY_CHARACTER.filter(
        (character) =>
            (isLetter(character) || isNumber(character)) &&
            !isDigit(character) &&
            !isLatin(character) &&
            character.normalize('NFKD') === character &&
            character.toLowerCase() === character,
    );

    it('gives no two letters of one script the same form, but the pinned pairs', () => {
        const scripts = Array.from(DATA.script, ([name, ranges]) => [name, classOf(ranges)] as const);
        const byScriptAndForm = new Map<string, string[]>();

        for (const character of settled) {
            const script = scripts.find(([, holds]) => holds(character))?.[0] ?? 'Unknown';
            const key = `${script}:${formOf(character)}`;
            byScriptAndForm.set(key, [...(byScriptAndForm.get(key) ?? []), character]);
        }

        const merged = Array.from(byScriptAndForm)
            .filter(([, characters]) => characters.length > 1)
            .map(([key, characters]) => `${key.split(':')[0]} ${characters.join('')}`);

        expect(merged.sort()).toEqual(MERGED);
    }, 60_000);

    it('gives a capital and its small letter the same form, for every case pair', () => {
        const differ = Array.from(DATA.lowercase).filter(
            ([capital, small]) => formOf(String.fromCodePoint(capital)) !== formOf(String.fromCodePoint(small)),
        );

        expect(DATA.lowercase.size).toBeGreaterThan(1_400);
        expect(differ).toEqual([]);
    }, 60_000);

    it('gives no letter an empty form, but the pinned ones', () => {
        const empty = EVERY_CHARACTER.filter((character) => isLetter(character) && formOf(character) === '');

        expect(empty.join('')).toBe(EMPTY);
    }, 60_000);
});

/** Read by a person: each is a letter that looks Latin and does not read as it. */
const MISSED = 'ſͺΝΥσϒϭϲϸϹϺЬшѡҮүһҽӀӏզռןھہەၚᎽᏀᏂᏏᏒᏔᏕᏞᏧᕽᖯᗞᗪᗷⳎⳏⳐꓓꓲꙇꮁﮦﮧ' + 'ﮨﮩﮪﮫﮬﮭ𑜎𑜏𑢤𑢮𑢲𑢼𑣄𑣈𑣗𖼨𝚴𝚼𝛔𝛮𝛶𝜎𝜨𝜰𝝈𝝢𝝪𝞂𝞜𝞤𝞼';

/** Read by a person: turned, joined and small-capital letters, the sharp s and others that look like no Latin letter. */
const NO_ROW =
    'ßĸƕƛƣƨƪƹƺƻƾǂǃǝȝȣȸȹɂɐɒɔɘəɚɛɜɝɞɢɤɥɧɮɰɴɶɷɸɹɺɻɿʁʃʅʆʇʊʌ' +
    'ʍʎʒʓʔʕʖʗʘʙʚʛʜʞʟʡʢʤʥʧʨʬʭʮʯᴀᴁᴂᴃᴅᴆᴇᴈᴉᴊᴋᴌᴍᴎᴐᴒᴓᴔᴕᴖᴗᴘᴙᴚᴛ' +
    'ᴝᴞᴟᴣᴤᴥᴯᴻᵎᵷᵹᵺᵿᶋᶐᶓᶔᶕᶗᶘᶚẟỻỽⅎↄⱶⱷⱹⱻꜣꜥꜧꜩꜫꜭꜯꜰꜿꝇꝛꝝꝣꝥꝧꝩꝫꝭꝯꝱ' +
    'ꝲꝳꝴꝵꝶꝸꝺꝼꝿꞁꞃꞅꞇꞌꞏꞛꞝꞯꞷꞻꞽꞿꟁꟃ꟏ꟑꟓꟕꟗꟙꟛꟶꟷꟺꟻꟼꟽꟾꟿꬰꬱꬳꬶꬼꬿꭀꭁꭂꭃꭄ' +
    'ꭅꭆꭊꭋꭌꭍꭏꭐꭑꭔꭕꭠꭡꭢꭤꭦꭧꭨ𐞀𝼀𝼁𝼂𝼃𝼄𝼅𝼆𝼇𝼈𝼊𝼋𝼌𝼍𝼎𝼏𝼐𝼒𝼔𝼕𝼗𝼘𝼙𝼜';

/**
 * The letters of one script that give the same form: the two Arabic pairs that honest keyboards type for each other, the
 * final sigma, the Hangul fillers, and the apostrophe signs and the tatweel, which all give no word.
 */
const MERGED: readonly string[] = [
    'Arabic \u0643\u06a9',
    'Arabic \u064a\u06cc',
    'Common \u02b9\u02bb\u02bc\u02bd\u02be\u02c8\u02ca\u02cb\u0640',
    'Greek \u03c2\u03c3',
    'Hangul \u115f\u1160',
];

/** Letters that give no word: the signs that count as a space, and forms that NFKD turns into a space and marks. */
const EMPTY =
    '\u02b9\u02bb\u02bc\u02bd\u02be\u02c8\u02ca\u02cb\u0374\u037a\u0640\u115f\u1160\u3164' +
    '\ua78b\ua78c\ufc5e\ufc5f\ufc60\ufc61\ufc62\ufc63\ufcf2\ufcf3\ufcf4\ufe70\ufe71\ufe72' +
    '\ufe74\ufe76\ufe77\ufe78\ufe79\ufe7a\ufe7b\ufe7c\ufe7d\ufe7e\ufe7f\uff9e\uff9f\uffa0';
