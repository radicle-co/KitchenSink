/**
 * The copy of a text that the facts of a step are read from. The writer's prompt and the fingerprint get the text as it
 * is. A result goes through the same copy, so that a character nobody sees cannot give the two sides different facts.
 *
 * ⚠️ Not NFKC: it makes "1½" into "11⁄2" and "180⁰C" into "1800C".
 */
import { withoutInvisible } from './invisibleCharacters.js';

/**
 * A link, to the first space, comma, semicolon, bracket, quote or character outside ASCII. It starts with a scheme,
 * `www.`, or two slashes before a dotted name whose last part starts with a letter ("Flour//2.5 kg" is no link).
 *
 * ⚠️ No `u` flag: with `iu`, the Kelvin sign and the long s fold to "k" and "s", so they would count as ASCII letters.
 */
const LINK = /(?:https?:|www\.|\/\/(?=(?:[a-z0-9_-]+\.)+[a-z]))[!#-&*+\-./0-9:=?@a-z\\^_|~]*/gi;

/** U+FF01 to U+FF5E, the full-width writing of the ASCII signs. */
const FULL_WIDTH = /[\uff01-\uff5e]/gu;
const FULL_WIDTH_OFFSET = 0xfee0;

/** A ring above and a superscript zero, which cooks write for the degree sign. */
const DEGREE_LOOKALIKE = /[\u02da\u2070]/gu;

/** A Cyrillic Es after a degree sign, which is read as C. */
const CYRILLIC_ES = /(?<=[°º] ?)\u0421/gu;

/** The text without what nobody sees, with its letters composed. */
function composed(text: string): string {
    return withoutInvisible(text).normalize('NFC');
}

/** Other writings of a listed sign as that sign. */
function listedSigns(text: string): string {
    return text
        .replace(FULL_WIDTH, (sign) => String.fromCharCode(sign.charCodeAt(0) - FULL_WIDTH_OFFSET))
        .replace(DEGREE_LOOKALIKE, '°')
        .replace(CYRILLIC_ES, 'C');
}

/**
 * The reading form of a name: a text with no link step.
 *
 * @param text - Any text.
 * @returns The text as the facts read it. Pure.
 */
export function readingFormOf(text: string): string {
    return listedSigns(composed(text));
}

/**
 * The reading copy of a step. Each link is one space, so that its numbers and words are no facts.
 *
 * @param text - A step.
 * @returns The text as the facts read it. Pure.
 */
export function readingCopyOf(text: string): string {
    // The links go before the signs: a full-width number straight after a link ends it only while it is not ASCII yet.
    return listedSigns(composed(text).replace(LINK, ' '));
}
