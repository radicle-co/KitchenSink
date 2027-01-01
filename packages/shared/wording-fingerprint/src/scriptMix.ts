/**
 * The words of a text that mix scripts, by the resolved script set of UTS #39. A cook cannot see which letter of a word
 * comes from another script, so the whole word is named. It stores nothing, and removes nothing.
 *
 * @pattern Specification
 */
import { scriptsOf } from './unicode17/scriptsOf.js';
import { TWIN_CLASSES } from './unicode17/standIns.generated.js';

/** The augmented sets of UTS #39: a writing system that uses Han with other scripts counts as one script. */
const AUGMENTED: Readonly<Record<string, readonly string[]>> = {
    Han: ['Han_with_Bopomofo', 'Japanese', 'Korean'],
    Bopomofo: ['Han_with_Bopomofo'],
    Hiragana: ['Japanese'],
    Katakana: ['Japanese'],
    Hangul: ['Korean'],
};

/**
 * The scripts that can write a character, or `undefined` when every script can. A code point that 17.0.0 does not assign
 * has one script, `Unknown`.
 */
function scriptSetOf(character: string): ReadonlySet<string> | undefined {
    const scripts = scriptsOf(character.codePointAt(0) ?? 0);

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

/** A word that mixes scripts, and where it starts in the text. */
interface MixedScriptSegment {
    readonly word: string;
    readonly index: number;
}

/**
 * The words of a text that mix scripts, each with its place.
 *
 * @param text - Any string.
 * @returns The flagged words in order, as the text holds them.
 */
export function mixedScriptSegments(text: string): MixedScriptSegment[] {
    return Array.from(SEGMENTER.segment(text), ({ segment, index }) => ({ word: segment, index })).filter(({ word }) =>
        mixes(word),
    );
}

/**
 * The words of a text that mix scripts.
 *
 * @param text - Any string.
 * @returns The flagged words, in order and as the text holds them.
 */
export function mixedScriptWords(text: string): string[] {
    return mixedScriptSegments(text).map(({ word }) => word);
}

/** Each letter and digit that looks like others, to the group of them. */
const TWINS: ReadonlyMap<string, string> = new Map(
    TWIN_CLASSES.flatMap((members) => Array.from(members, (member): [string, string] => [member, members])),
);

/** A letter or a digit: what can be read as part of a word. */
const WRITTEN = /^[\p{L}\p{Nd}]$/u;
const DIGIT = /^\p{Nd}$/u;

/** A run of letters, or of digits, that one script can write. */
interface Part {
    scripts: ReadonlySet<string>;
    readonly isDigits: boolean;
    readonly characters: string[];
}

function partsOf(word: string): Part[] {
    const parts: Part[] = [];

    for (const character of word) {
        const scripts = WRITTEN.test(character) ? scriptSetOf(character) : undefined;

        if (scripts === undefined) {
            continue;
        }

        const isDigits = DIGIT.test(character);
        const open = parts.at(-1);
        const shared =
            open?.isDigits === isDigits ? Array.from(open.scripts).filter((script) => scripts.has(script)) : [];

        if (open === undefined || shared.length === 0) {
            parts.push({ scripts, isDigits, characters: [character] });
        } else {
            open.scripts = new Set(shared);
            open.characters.push(character);
        }
    }

    return parts;
}

/** Whether one of the scripts has a letter or digit that looks like this one. */
function hasTwinIn(character: string, scripts: ReadonlySet<string>): boolean {
    return Array.from(TWINS.get(character) ?? '').some(
        (twin) => twin !== character && Array.from(scriptSetOf(twin) ?? []).some((script) => scripts.has(script)),
    );
}

/** Whether every letter of the part could be taken for one of its neighbour's script. */
function passesFor(part: Part, neighbour: Part | undefined): boolean {
    return neighbour !== undefined && part.characters.every((character) => hasTwinIn(character, neighbour.scripts));
}

/**
 * Whether a word that mixes scripts holds no part that stands there in disguise. Latin, Greek and Cyrillic are never an
 * honest pair. A word whose mixing comes from marks alone has one part, and is not excused.
 *
 * @param word - A flagged word.
 * @returns True when each part has a letter that shows it as foreign to the parts beside it.
 */
export function mixesHonestly(word: string): boolean {
    const parts = partsOf(word);

    return (
        parts.length > 1 &&
        !parts.some(({ scripts }) => scripts.has('Greek') || scripts.has('Cyrillic')) &&
        !parts.some((part, index) => passesFor(part, parts[index - 1]) || passesFor(part, parts[index + 1]))
    );
}
