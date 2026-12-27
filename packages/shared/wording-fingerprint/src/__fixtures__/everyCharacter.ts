/**
 * Every character of Unicode, for the tests that walk them all.
 */

/** Each code point but the surrogates, in order, as a string of one character. */
export const EVERY_CHARACTER: readonly string[] = Array.from({ length: 0x110000 }, (_, codePoint) => codePoint)
    .filter((codePoint) => codePoint < 0xd800 || codePoint > 0xdfff)
    .map((codePoint) => String.fromCodePoint(codePoint));
