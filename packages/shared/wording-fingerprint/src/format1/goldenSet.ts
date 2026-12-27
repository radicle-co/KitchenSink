/**
 * The golden set of format 1: texts and the words they must give, written by hand from the rules. A difference means
 * that stored fingerprints and new ones no longer agree.
 */

import { comparisonWords } from './comparisonWords.js';

/** A text and its words. */
export type GoldenText = readonly [text: string, words: readonly string[]];

export const GOLDEN_SET: readonly GoldenText[] = [
    // English, Latin: an i reads as l, a zero as o.
    ['Stir the soup', ['stlr', 'the', 'soup']],
    // Hindi.
    ['नमक डालें', ['नमक', 'डालें']],
    // Arabic: the hamza stays, and the alef reads as l.
    ['أضف الملح', ['l\u0654ضف', 'lلملح']],
    // Korean.
    ['소금 약간', ['소금', '약간']],
    // Chinese: one unit for each letter.
    ['加盐和胡椒', ['加', '盐', '和', '胡', '椒']],
    // Japanese.
    ['塩を少々', ['塩', 'を', '少', '々']],
    // Thai: each letter with its marks.
    ['ใส่เกลือ', ['ใ', 'ส่', 'เ', 'ก', 'ลื', 'อ']],
    // Lao.
    ['ເກືອ ພິກໄທ', ['ເ', 'ກື', 'ອ', 'ພິ', 'ກ', 'ໄ', 'ທ']],
    // Khmer.
    ['ដាក់អំបិល', ['ដា', 'ក់', 'អំ', 'បិ', 'ល']],
    // Burmese: one letter looks like a Latin c.
    ['ဆား နှင့်', ['ဆား', 'နှ', 'c့်']],
    // Full-width, composed and split accents, and a Cyrillic capital that looks like B.
    ['ＣＡＦÉ cafe\u0301 \u0412ake', ['cafe', 'cafe', 'bake']],
    // U+A7F1 decomposes to S only from Unicode 17.0, so an older engine gives another word.
    ['\ua7f1oup', ['soup']],
    // U+1ACF has a combining class only from Unicode 17.0, so an older engine leaves the two marks in this order.
    ['\u092c\u1acf\u0323', ['\u092c\u0323\u1acf']],
    // Each mark is tried alone on the bare letter, so a second mark that composes with it stays too.
    ['\u0438\u0306\u0300', ['\u0439\u0300']],
    // Half-width kana compose again.
    ['ﾊﾞﾀｰ', ['バ', 'タ', 'ー']],
];

/**
 * The golden texts that do not give their pinned words.
 *
 * @param goldenSet - The texts to compute.
 * @returns One line per mismatch.
 */
export function goldenMismatches(goldenSet: readonly GoldenText[] = GOLDEN_SET): string[] {
    return goldenSet.flatMap(([text, words]) => {
        const expected = JSON.stringify(words);
        const got = JSON.stringify(comparisonWords(text));

        return got === expected ? [] : [`${JSON.stringify(text)}: expected ${expected}, got ${got}`];
    });
}
