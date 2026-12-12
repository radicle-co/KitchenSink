import { ENGLISH_LINE_WORDS } from './englishWords.js';

/** A temperature written as a unit: "180 °C", "180°F" and the glued "180C". These are not words. */
const TEMPERATURE = /\d\s*[°º]\s*[cf]\b|\d[cf]\b/giu;

/** Everything that is not a letter, a combining mark, an apostrophe or a hyphen separates words. */
const NOT_WORD = /[^\p{L}\p{M}'-]+/u;

/** The words of a line, as the allow-list reads them. */
function wordsOf(line: string): readonly string[] {
    return line
        .normalize('NFC')
        .toLowerCase()
        .replace(/[‘’ʼ]/gu, "'")
        .replace(TEMPERATURE, ' ')
        .split(NOT_WORD)
        .flatMap((token) => token.split('-'))
        .map((token) => token.replace(/^'+|'+$/gu, '').replace(/'s$/u, ''))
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
