/**
 * Whether a written step holds a link or a site's address, in any script.
 *
 * A site is a dotted word whose ending is a real public suffix (the Public Suffix List, through `tldts`), so an
 * abbreviation such as `z.B.` is not one. A forgotten space can look like one (`Stir.In`): that is refused too.
 *
 * @pattern Adapter
 */
import { parse } from 'tldts';

import { withoutInvisible } from './invisibleCharacters.js';

/** A link with its scheme. */
const LINK = /https?:|mailto:/iu;

/** An IPv4 number. */
const IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?!\.?\d)/u;

/**
 * The places where a dot can be an address's, each capturing the ending after it. Three, because a text without spaces
 * between words puts an ending against the next word:
 * - a word in any script, which may end in a digit, then an ending in any script;
 * - ASCII letters on both sides, where the ideographic full stop is a dot too;
 * - any letter, mark or digit, then an ending in ASCII.
 */
const DOTTED_ENDINGS = [
    /(?<=[\p{L}\p{M}\p{N}])\.([\p{L}\p{M}]+)/gu,
    /(?<=[a-z])[.\u3002]([a-z]+)/giu,
    /(?<=[\p{L}\p{M}\p{N}])\.(xn--[a-z0-9-]+|[a-z]+(?![a-z0-9]))/giu,
];

/** Whether the ending is a real public suffix. Pure. */
function isPublicSuffix(ending: string): boolean {
    return parse(`a.${ending.toLowerCase()}`, { extractHostname: false, validateHostname: false }).isIcann === true;
}

/**
 * Whether the text holds an address.
 *
 * @param text - Any text. It is read through a copy and never changed.
 * @returns True when it holds a link with a scheme, an IPv4 number or a site's name. Pure.
 */
export function holdsAddress(text: string): boolean {
    // The copy drops the two joiners as well: between two letters of a site's name they show as nothing.
    const copy = withoutInvisible(text.normalize('NFKC')).replace(/[\u200c\u200d]/gu, '');

    return (
        LINK.test(copy) ||
        IPV4.test(copy) ||
        DOTTED_ENDINGS.some((dotted) =>
            Array.from(copy.matchAll(dotted)).some(([, ending = '']) => isPublicSuffix(ending)),
        )
    );
}
