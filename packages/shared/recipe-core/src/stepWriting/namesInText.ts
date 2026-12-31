/**
 * Where the names of a recipe's ingredient lines stand in a text, without the case. A name is a whole word: no letter
 * of a script that separates its words, and no mark, stands directly before or after it.
 *
 * ⚠️ A word with an ending or an article written onto it is not found (Russian, Korean, Arabic, Hebrew; "eggs" for
 * "egg"), and neither is a shorter name than the list has ("flour" for "all-purpose flour").
 */
import { escapeRegExp } from '../parsing/escapeRegExp.js';

import type { OutputLanguage } from './outputLanguage.js';
import { readingFormOf } from './readingCopy.js';

/** A name of the list that stands in a text, at its place. */
export interface NameFound {
    readonly at: number;
    readonly name: string;
}

/** A letter of a script that writes no space between its words, so that a name may touch it. */
const NO_SPACE_LETTER = ['Han', 'Hiragana', 'Katakana', 'Thai', 'Lao', 'Khmer', 'Myanmar']
    .map((script) => String.raw`\p{Script_Extensions=${script}}`)
    .join('');
const JOINED_LETTER = String.raw`(?![${NO_SPACE_LETTER}])\p{L}`;
const WORD_START = String.raw`(?<!\p{M})(?<!${JOINED_LETTER})`;
const WORD_END = String.raw`(?!\p{M})(?!${JOINED_LETTER})`;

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
            const group = match.slice(1).findIndex((part) => part !== undefined);

            return { at: match.index, name: longestFirst[group]?.[1] ?? '' };
        });
}
