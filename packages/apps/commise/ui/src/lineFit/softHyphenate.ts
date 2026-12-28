/**
 * @module lineFit/softHyphenate — soft hyphens (U+00AD) for a word that cannot fit its row, the one hyphenation
 * mechanism on every platform. English patterns give the break points (the one catalog language, which a cooking test
 * holds); a piece they leave too wide breaks between letters.
 */
import { hyphenateSync } from 'hyphen/en-us';

import { SOFT_HYPHEN } from './breaks.js';
import { wordWidthEm } from './wordWidth.js';

/** A letter with its combining marks. Not `Intl.Segmenter`, which Hermes lacks. */
const CLUSTERS = /\P{M}\p{M}*|\p{M}+/gu;

/** The fewest letters either side of a letter-by-letter break. */
const EDGE = 2;

/** A piece's letter-by-letter break, for a piece the patterns leave wider than the row. Pure. */
function betweenLetters(piece: string): string {
    const letters = piece.match(CLUSTERS) ?? [];

    return letters
        .map((letter, index) => (index < EDGE || index > letters.length - EDGE ? letter : `${SOFT_HYPHEN}${letter}`))
        .join('');
}

/**
 * The word with a soft hyphen at each point it may break. Pure.
 *
 * @param word - One word, with any punctuation attached to it.
 * @param maxEm - The widest a piece may be, its hyphen included, in em of the size it is set at.
 * @returns The word, unchanged but for the soft hyphens.
 */
export function softHyphenate(word: string, maxEm: number): string {
    return hyphenateSync(word, { hyphenChar: SOFT_HYPHEN })
        .split(SOFT_HYPHEN)
        .map((piece) => (wordWidthEm(`${piece}-`) > maxEm ? betweenLetters(piece) : piece))
        .join(SOFT_HYPHEN);
}
