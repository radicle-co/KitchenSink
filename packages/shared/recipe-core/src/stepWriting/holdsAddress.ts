/**
 * Whether a written step holds a link or a site's address, in any script.
 *
 * A site is a dotted word whose ending is a real public suffix (the Public Suffix List, through `tldts`), so an
 * abbreviation such as `z.B.` is not one. A forgotten space can look like one (`Stir.In`): that is refused too.
 *
 * @pattern Specification
 */
import { parse } from 'tldts';

import { withoutInvisible, withoutJoiners } from './invisibleCharacters.js';

/** A link with its scheme: a web or mail link, or any scheme before a double slash. */
const LINK = /https?:|mailto:|[a-z]:\/\//iu;

/** An IPv4 number. Between its four numbers the ideographic full stop is a point too; around them it ends a sentence. */
const IPV4 = /(?<![\d.])(?:\d{1,3}[.\u3002]){3}\d{1,3}(?!\.?\d)/u;

/** A dot after a word of any script, which may end in a digit, then an ending in any script. */
const ANY_SCRIPT_ENDING = /(?<=[\p{L}\p{M}\p{N}])\.([\p{L}\p{M}]+)/gu;

/**
 * The other places where a dot can be an address's, each capturing the ending after it, because a text without spaces
 * between words puts an ending against the next word:
 * - a name in ASCII that holds a letter, then an ASCII ending, where the ideographic full stop is a dot too;
 * - any letter, mark, digit or picture, then an ending in ASCII.
 * An ASCII ending stops before a Latin letter, so that `sel.Préchauffez` is not read as the ending `pr`.
 */
const ASCII_ENDINGS = [
    /[.\u3002](?<=[a-z][a-z0-9-]*.)(xn--[a-z0-9-]+|[a-z]+)(?!\p{Script=Latin})/giu,
    /(?<=[\p{L}\p{M}\p{N}\p{So}\p{Sk}])\.(xn--[a-z0-9-]+|[a-z]+)(?!\p{Script=Latin})/giu,
];

/** An ending in a script that can write the next word with no space before it. */
const UNSPACED_SCRIPT = /^[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Hang}\p{scx=Thai}]/u;

/** The longest beginning of such a word that is asked as an ending. */
const LONGEST_UNSPACED_ENDING = 24;

/** Whether the ending is a real public suffix. Pure. */
function isPublicSuffix(ending: string): boolean {
    return parse(`a.${ending.toLowerCase()}`, { extractHostname: false, validateHostname: false }).isIcann === true;
}

/**
 * What can be the ending in the word after a dot: the word itself, and in a script without spaces also each of its
 * beginnings, from 2 characters. Pure.
 */
function possibleEndings(word: string): readonly string[] {
    if (!UNSPACED_SCRIPT.test(word)) {
        return [word];
    }

    const characters = Array.from(word);
    const beginnings = Array.from({ length: Math.min(characters.length, LONGEST_UNSPACED_ENDING) - 1 }, (_, index) =>
        characters.slice(0, index + 2).join(''),
    );

    return [word, ...beginnings];
}

/** The word after each dot that the pattern finds. Pure. */
function wordsAfterDots(text: string, dotted: RegExp): readonly string[] {
    return Array.from(text.matchAll(dotted), ([, word]) => word);
}

/**
 * Whether the text holds an address.
 *
 * @param text - Any text. It is read through a copy and never changed.
 * @returns True when it holds a link with a scheme, an IPv4 number or a site's name. Pure.
 */
export function holdsAddress(text: string): boolean {
    // The copy drops the two joiners as well: between two letters of a site's name they show as nothing.
    const copy = withoutJoiners(withoutInvisible(text.normalize('NFKC')));

    return (
        LINK.test(copy) ||
        IPV4.test(copy) ||
        wordsAfterDots(copy, ANY_SCRIPT_ENDING).flatMap(possibleEndings).some(isPublicSuffix) ||
        ASCII_ENDINGS.flatMap((dotted) => wordsAfterDots(copy, dotted)).some(isPublicSuffix)
    );
}
