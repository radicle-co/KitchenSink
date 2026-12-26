/**
 * The words of a text that mix scripts, by the resolved script set of UTS #39. A cook cannot see which letter of a word
 * comes from another script, so the whole word is named. It stores nothing, and removes nothing.
 *
 * @pattern Specification
 */
import { isInRanges } from './codePointRanges.js';
import { UNASSIGNED } from './unicode17/classes.generated.js';
import { scriptsOf } from './unicode17/scriptsOf.js';

/** The augmented sets of UTS #39: a writing system that uses Han with other scripts counts as one script. */
const AUGMENTED: Readonly<Record<string, readonly string[]>> = {
    Han: ['Han_with_Bopomofo', 'Japanese', 'Korean'],
    Bopomofo: ['Han_with_Bopomofo'],
    Hiragana: ['Japanese'],
    Katakana: ['Japanese'],
    Hangul: ['Korean'],
};

/** The one script of every code point that 17.0.0 does not assign. */
const UNKNOWN_SCRIPT = 'Unknown';

/** The scripts that can write a character, or `undefined` when every script can. */
function scriptSetOf(character: string): ReadonlySet<string> | undefined {
    const codePoint = character.codePointAt(0) ?? 0;
    const scripts = isInRanges(UNASSIGNED, codePoint) ? [UNKNOWN_SCRIPT] : scriptsOf(codePoint);

    if (scripts.includes('Common') || scripts.includes('Inherited')) {
        return undefined;
    }

    return new Set(scripts.flatMap((script) => [script, ...(AUGMENTED[script] ?? [])]));
}

/** Whether no one script can write the whole word. */
function mixes(word: string): boolean {
    let resolved: ReadonlySet<string> | undefined;

    for (const character of word) {
        const scripts = scriptSetOf(character);

        if (scripts === undefined) {
            continue;
        }

        resolved =
            resolved === undefined ? scripts : new Set(Array.from(resolved).filter((script) => scripts.has(script)));

        if (resolved.size === 0) {
            return true;
        }
    }

    return false;
}

/** A fixed locale, so that the cut does not follow the machine's. */
const SEGMENTER = new Intl.Segmenter('en', { granularity: 'word' });

/**
 * The words of a text that mix scripts.
 *
 * @param text - Any string.
 * @returns The flagged words, in order and as the text holds them.
 */
export function mixedScriptWords(text: string): string[] {
    return Array.from(SEGMENTER.segment(text), ({ segment }) => segment).filter(mixes);
}
