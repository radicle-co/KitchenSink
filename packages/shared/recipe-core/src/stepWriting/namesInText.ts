/**
 * Where the names of a recipe's ingredient lines stand in a text, without the case. A name is a whole word: where the
 * name and its neighbour are both of scripts with spaces, no letter and no mark stands between them. A mark straight
 * after a name always blocks it.
 *
 * ⚠️ A word with an ending or an article written onto it is not found (Russian, Korean, Arabic, Hebrew; "eggs" for
 * "egg"), neither is a shorter name than the list has ("flour" for "all-purpose flour"), and a Persian name inside a
 * joined word is not told apart. In a script without spaces a name is found inside a longer word ("油" in "酱油").
 */
import { escapeRegExp } from '../parsing/escapeRegExp.js';

import { NO_SPACE_SCRIPTS, SPACED_LETTER_OR_MARK } from './characterClasses.js';
import type { OutputLanguage } from './outputLanguage.js';
import { readingFormOf } from './readingCopy.js';

/** A name of the list that stands in a text, at its place. */
export interface NameFound {
    readonly at: number;
    /** How much of the text the name takes there. */
    readonly length: number;
    readonly name: string;
}

const NO_SPACE = `[${NO_SPACE_SCRIPTS}]`;
const WORD_START = `(?:(?=${NO_SPACE})|(?<!${SPACED_LETTER_OR_MARK}))`;
const WORD_END = String.raw`(?!\p{M})(?:(?<=${NO_SPACE})|(?!${SPACED_LETTER_OR_MARK}))`;

/** Lower case by the language. A character whose lower case has another length stays, so that each place holds. */
function lowered(text: string, language: OutputLanguage): string {
    return Array.from(text, (character) => {
        const lower = character.toLocaleLowerCase(language);

        return lower.length === character.length ? lower : character;
    }).join('');
}

/**
 * Make the finder of a list of names.
 *
 * @param names - The names, as the list has them.
 * @param language - The language of the texts.
 * @returns A function from a reading copy to each name that stands in it, in order, in the list's spelling. Where two
 *     names start at one place, it takes the longer one. Pure.
 */
export function nameFinder(names: readonly string[], language: OutputLanguage): (text: string) => readonly NameFound[] {
    const spellings = new Map<string, string>();

    for (const name of names) {
        const key = lowered(readingFormOf(name), language).trim();

        if (key !== '' && !spellings.has(key)) {
            spellings.set(key, name);
        }
    }

    const longestFirst = [...spellings].sort(([first], [second]) => second.length - first.length);

    // An empty group of names would match at each place.
    if (longestFirst.length === 0) {
        return () => [];
    }

    const alternatives = longestFirst.map(([key]) => `(${escapeRegExp(key)})`).join('|');
    const pattern = new RegExp(`${WORD_START}(?:${alternatives})${WORD_END}`, 'giu');

    return (text) =>
        Array.from(lowered(text, language).matchAll(pattern), (match) => {
            const parts: readonly (string | undefined)[] = match.slice(1);
            const group = parts.findIndex((part) => part !== undefined);

            return { at: match.index, length: match[0].length, name: longestFirst.at(group)?.[1] ?? '' };
        });
}
