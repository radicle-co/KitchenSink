/**
 * The characters that can stand in for a letter inside a word, at Unicode 17.0.0. Which of them stands in for one in a
 * given text is the caller's rule.
 *
 * @pattern Specification
 */
import { isInRanges } from './codePointRanges.js';
import { BOXED_LATIN, STAND_IN_LETTERS, STAND_IN_SIGNS } from './unicode17/standIns.generated.js';

/** A Latin letter of no living alphabet, such as a small capital. */
export function isStandInLetter(codePoint: number): boolean {
    return isInRanges(STAND_IN_LETTERS, codePoint);
}

/** A sign or punctuation mark that looks like Latin letters. */
export function isStandInSign(codePoint: number): boolean {
    return isInRanges(STAND_IN_SIGNS, codePoint);
}

/** A boxed or circled Latin letter, or a regional indicator. */
export function isBoxedLatin(codePoint: number): boolean {
    return isInRanges(BOXED_LATIN, codePoint);
}
