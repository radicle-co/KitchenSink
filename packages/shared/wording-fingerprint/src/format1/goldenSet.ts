/**
 * The golden set of format 1: texts with the words they must give, written by hand from the rules, and texts with the
 * hashes they must give. A difference means that stored fingerprints and new ones no longer agree.
 */

import { keyedShingleHash } from '../keyedShingleHash.js';
import { fingerprint, stepsText, titleHash } from '../wordShingles.js';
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

/** Steps, a run size, and the hashes that they must give under the test key, in ascending signed order. */
type GoldenRuns = readonly [steps: readonly string[], size: number, hashes: readonly bigint[]];

/**
 * Computed outside this package, one run at a time, from words written by hand:
 * `printf '%s' '<run>' | openssl dgst -sha256 -mac HMAC -macopt key:<key> -binary | head -c 8 | od -An -t d8 --endian=big`
 * The test key is the letter k, 43 times.
 */
export const GOLDEN_RUNS: readonly GoldenRuns[] = [
    // A repeated run counts once.
    [
        ['The pan and the pot.', 'The pan and the pot.'],
        5,
        [
            -8950692701168366324n,
            -8836097713749314460n,
            -2996262094866035520n,
            1770228250920049747n,
            2920378045217706856n,
        ],
    ],
    [
        ['The pan and the pot.', 'The pan and the pot.'],
        2,
        [
            -8453981725626854698n,
            -3875848689317903748n,
            1819957897733697247n,
            5921848889336722618n,
            8719911763395191114n,
        ],
    ],
    // Fewer words than the size.
    [['Stir well'], 5, [3790039032992794077n]],
    [['Soup'], 2, [8216908989528813305n]],
    // An empty step.
    [['Heat the pan', '', 'add the butter'], 5, [-2102396391838921496n, -242874792579891283n]],
    [
        ['Heat the pan', '', 'add the butter'],
        2,
        [
            -3875848689317903748n,
            -3287640892292737308n,
            -3196809508163682275n,
            3537469940725775698n,
            8888827249215938592n,
        ],
    ],
    // Words outside ASCII.
    [['소금 약간 넣고', '잘 섞는다'], 5, [-8852985530280459285n]],
    [
        ['소금 약간 넣고', '잘 섞는다'],
        2,
        [-6122057197993919599n, 1787449237585719064n, 5769291187914123854n, 7270045914719313375n],
    ],
];

/** A title and its hash. */
type GoldenTitle = readonly [title: string, hash: bigint];

/** The title rows. The second title has no word, so its message is empty. */
export const GOLDEN_TITLES: readonly GoldenTitle[] = [
    ['Tomato Soup', -3736219625811738564n],
    ['!!!', 3551510263324237187n],
];

const GOLDEN_HASHER = keyedShingleHash({ keyVersion: 1, key: 'k'.repeat(43) });

function runMismatches([steps, size, hashes]: GoldenRuns): string[] {
    const computed = [...fingerprint(stepsText(steps), size, GOLDEN_HASHER).hashes];

    computed.sort((a, b) => (a < b ? -1 : Number(a > b)));

    const got = computed.join(' ');
    const expected = hashes.join(' ');

    return got === expected
        ? []
        : [`${JSON.stringify(steps)} at size ${String(size)}: expected ${expected}, got ${got}`];
}

function titleMismatches([title, hash]: GoldenTitle): string[] {
    const got = titleHash(title, GOLDEN_HASHER);

    return got === hash ? [] : [`${JSON.stringify(title)} as a title: expected ${String(hash)}, got ${String(got)}`];
}

function wordMismatches([text, words]: GoldenText): string[] {
    const expected = JSON.stringify(words);
    const got = JSON.stringify(comparisonWords(text));

    return got === expected ? [] : [`${JSON.stringify(text)}: expected ${expected}, got ${got}`];
}

/**
 * The golden rows that do not give their pinned words or hashes.
 *
 * @param goldenSet - The texts to cut into words.
 * @param runs - The steps to fingerprint.
 * @param titles - The titles to hash.
 * @returns One line per mismatch.
 */
export function goldenMismatches(
    goldenSet: readonly GoldenText[] = GOLDEN_SET,
    runs: readonly GoldenRuns[] = GOLDEN_RUNS,
    titles: readonly GoldenTitle[] = GOLDEN_TITLES,
): string[] {
    return [...goldenSet.flatMap(wordMismatches), ...runs.flatMap(runMismatches), ...titles.flatMap(titleMismatches)];
}
