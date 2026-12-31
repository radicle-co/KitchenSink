import { ENGLISH_LINE_WORDS } from './englishWords.js';
import { TEMPERATURE_SOURCE } from './temperature.js';

/** A temperature written as a unit: "180 °C", "180°F" and the glued "180C". These are not words. */
const TEMPERATURE = new RegExp(TEMPERATURE_SOURCE, 'giu');

/** Everything that is not a letter, a combining mark, an apostrophe or a hyphen separates words. */
const NOT_WORD = /[^\p{L}\p{M}'-]+/u;

/** Variation selectors (U+FE0F) and the keycap mark (U+20E3) are marks of an emoji, not of a letter, so they never make a word. */
const VARIATION_SELECTORS = /[\uFE00-\uFE0F\u20E3]/gu;

/** `token` without the apostrophes at its two ends (a quote mark, not a contraction). Linear: no backtracking pattern. */
function trimApostrophes(token: string): string {
    let start = 0;
    let end = token.length;

    while (start < end && token.charAt(start) === "'") {
        start += 1;
    }

    while (end > start && token.charAt(end - 1) === "'") {
        end -= 1;
    }

    return token.slice(start, end);
}

/** The words of a line, as the allow-list reads them. */
function wordsOf(line: string): readonly string[] {
    return line
        .normalize('NFC')
        .toLowerCase()
        .replace(/[‘’ʼ]/gu, "'")
        .replace(VARIATION_SELECTORS, ' ')
        .replace(TEMPERATURE, ' ')
        .split(NOT_WORD)
        .flatMap((token) => token.split('-'))
        .map((token) => trimApostrophes(token))
        .map((token) => (token.endsWith("'s") ? token.slice(0, -2) : token))
        .filter((token) => token !== '');
}

/**
 * Whether the WHOLE line is English: at least one word, and every word outside numbers and punctuation is
 * on the allow-list. One unknown word, or a line with no word at all, is not English (D6, precision first). The check
 * runs on an NFC copy, so a decomposed "sauté" passes, and the line itself is never changed. A ligature such as "ﬁ" is
 * not folded: NFC, not NFKC, so "ﬁnely" fails.
 *
 * DESIGN PATTERN: Specification over a Registry vocabulary (`englishWords.ts`).
 *
 * @param line - A step line.
 * @returns `true` only when every word is English by the list. Pure.
 */
export function isEnglishLine(line: string): boolean {
    const words = wordsOf(line);

    return words.length > 0 && words.every((word) => ENGLISH_LINE_WORDS.has(word));
}
