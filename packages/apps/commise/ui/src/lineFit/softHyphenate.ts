/**
 * @module lineFit/softHyphenate — the break points of a word that cannot fit its row, soft hyphens (U+00AD) and
 * zero-width spaces (U+200B), the one hyphenation mechanism on every platform. English patterns give the soft hyphens;
 * a piece they leave too wide breaks between letters.
 */
import { hyphenateSync } from 'hyphen/en-us';

import { AFTER_INNER_DASH, SOFT_HYPHEN, ZERO_WIDTH_SPACE } from './breaks.js';
import { wordWidthEm, type TableFace } from './wordWidth.js';

/**
 * One letter as a reader sees it: with its combining marks and skin tone, a whole flag, or a joined emoji. Not
 * `Intl.Segmenter`, which Hermes lacks.
 */
const CLUSTERS =
    /(?:[\u{1f1e6}-\u{1f1ff}]{2}|\P{M}[\p{M}\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]*)(?:\u200d\P{M}[\p{M}\u{1f3fb}-\u{1f3ff}]*)*|\p{M}+/gu;

/** The fewest letters either side of a letter-by-letter break. */
const EDGE = 2;

/**
 * The longest part that keeps its soft hyphens. Android hyphenates no word over 45 characters, soft hyphens and the
 * zero-width space after a part counted: it breaks one at any letter, with no mark.
 */
const LONGEST_PART = 44;

/**
 * A part too long for Android, with neighbouring pieces joined left to right while the joined piece and its hyphen fill
 * at most half the row, which leaves room for Android's rounding. It joins existing points only. Pure.
 */
function joinPieces(part: string, maxEm: number, face: TableFace): string {
    if (part.length <= LONGEST_PART) {
        return part;
    }

    return part
        .split(SOFT_HYPHEN)
        .reduce<string[]>((joined, piece) => {
            const last = joined.at(-1);

            return last !== undefined && wordWidthEm(`${last}${piece}-`, face) <= maxEm / 2
                ? [...joined.slice(0, -1), `${last}${piece}`]
                : [...joined, piece];
        }, [])
        .join(SOFT_HYPHEN);
}

/** A piece's letter-by-letter break, for a piece the patterns leave wider than the row. Pure. */
function betweenLetters(piece: string): string {
    const letters = piece.match(CLUSTERS) ?? [];

    return letters
        .map((letter, index) => (index < EDGE || index > letters.length - EDGE ? letter : `${SOFT_HYPHEN}${letter}`))
        .join('');
}

/** After a slash, or a dash that follows a letter, a digit, `°` or `)`, where a word may break with no added mark. */
const TYPED_BREAKS = new RegExp(`(?:${AFTER_INNER_DASH}|(?<=/))(?=.)`, 'u');

/** A soft hyphen beside a digit or a typed hyphen, where a drawn hyphen would read as a range. */
const BESIDE_AMOUNT = new RegExp(`(?<=[\\p{N}\\p{Pd}])${SOFT_HYPHEN}|${SOFT_HYPHEN}(?=[\\p{N}\\p{Pd}])`, 'gu');

/**
 * The word with the points it may break: a zero-width space after each typed hyphen or slash that is not a minus
 * sign, and a soft hyphen inside a part that is still too wide. A soft hyphen never touches a digit or a typed
 * hyphen, so a run of digits stays whole here and breaks only as the platform breaks it. Pure.
 *
 * A part longer than Android hyphenates has its pieces joined. A word of about 35 letters or more can still pass that
 * length, and Android then breaks it with no mark.
 *
 * @param word - One word, with any punctuation attached to it.
 * @param maxEm - The widest a piece may be, its hyphen included, in em of the size it is set at.
 * @param face - The face the word is drawn in.
 * @returns The word, unchanged but for the break points.
 */
export function softHyphenate(word: string, maxEm: number, face: TableFace = 'interRegular'): string {
    return word
        .split(TYPED_BREAKS)
        .map((part) =>
            wordWidthEm(part, face) <= maxEm
                ? part
                : hyphenateSync(part, { hyphenChar: SOFT_HYPHEN })
                      .split(SOFT_HYPHEN)
                      .map((piece) => (wordWidthEm(`${piece}-`, face) > maxEm ? betweenLetters(piece) : piece))
                      .join(SOFT_HYPHEN),
        )
        .join(ZERO_WIDTH_SPACE)
        .replaceAll(BESIDE_AMOUNT, '')
        .split(ZERO_WIDTH_SPACE)
        .map((part) => joinPieces(part, maxEm, face))
        .join(ZERO_WIDTH_SPACE);
}
