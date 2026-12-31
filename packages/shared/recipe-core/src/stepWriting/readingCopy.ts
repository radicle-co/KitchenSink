/**
 * The copy of a text that the facts of a step are read from. A result goes through the same copy as its source, so that
 * a character nobody sees cannot give the two sides different facts.
 *
 * ⚠️ Not NFKC over the whole text: it makes "1½" into "11⁄2" and "180⁰C" into "1800C".
 *
 * Known limits: a Cyrillic С with no degree sign stays; a full-width comma between two numbers becomes a decimal comma;
 * U+200C and U+200D beside a digit stay; a link ends at a letter outside ASCII.
 */
import { withoutInvisible } from './invisibleCharacters.js';

/**
 * A link, to the first space, comma, semicolon, bracket, quote or character outside ASCII. It starts with a scheme,
 * `www.`, or two slashes before a dotted name whose last part starts with a letter ("Flour//2.5 kg" is no link).
 *
 * ⚠️ No `u` flag: with `iu`, the Kelvin sign and the long s fold to "k" and "s", so they would count as ASCII letters.
 */
const LINK = /(?:https?:|www\.|\/\/(?=(?:[a-z0-9_-]+\.)+[a-z]))[!#-&*+\-./0-9:=?@a-z\\^_|~]*/gi;

/**
 * The scripts that write no space between words, as the inside of a character class. A letter or a mark of one of them
 * may touch a name or a minus sign.
 */
export const NO_SPACE_SCRIPTS = ['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar']
    .map((script) => String.raw`\p{Script_Extensions=${script}}`)
    .join('');

/** A letter or mark of a script with spaces, as a pattern. */
export const SPACED_LETTER_OR_MARK = String.raw`(?![${NO_SPACE_SCRIPTS}])[\p{L}\p{M}]`;

/** The full-width writing of the ASCII signs, and the unit signs that are one character. */
const COMPATIBILITY_SIGN = /[\uff01-\uff5e\u2113\u338e\u338f\u3396\u3397\u339c\u339d]/gu;

/** A ring above and a superscript zero, which cooks write for the degree sign. */
const DEGREE_LOOKALIKE = /[\u02da\u2070]/gu;

/** A Cyrillic Es after a degree sign, which is read as C when no letter follows it. */
const CYRILLIC_ES = /(?<=[°º] ?)\u0421(?!\p{L})/gu;

/** A run of spaces that are no line break. */
const SPACES = /[^\S\n\r\u2028\u2029]+/gu;

/** The text without what nobody sees, with its letters composed. */
function composed(text: string): string {
    return withoutInvisible(text).normalize('NFC');
}

/** Other writings of a listed sign as that sign, and each run of spaces as one. */
function listedSigns(text: string): string {
    return text
        .replace(COMPATIBILITY_SIGN, (sign) => sign.normalize('NFKC'))
        .replace(DEGREE_LOOKALIKE, '°')
        .replace(/\u2019/gu, "'")
        .replace(SPACES, ' ')
        .replace(CYRILLIC_ES, 'C');
}

/** The reading form of a name: a text with no link step. Pure. */
export function readingFormOf(text: string): string {
    return listedSigns(composed(text));
}

/** The reading copy of a step, each link one space. Pure. */
export function readingCopyOf(text: string): string {
    // The links go before the signs: a full-width number straight after a link ends it only while it is not ASCII yet.
    return listedSigns(composed(text).replace(LINK, ' '));
}
