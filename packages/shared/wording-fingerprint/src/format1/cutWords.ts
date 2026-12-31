/**
 * Step 8 of format 1: cut a clean text into words and units.
 */
import { isInRanges } from '../codePointRanges.js';
import { DECIMAL_NUMBER, LETTER, MARK, NUMBER } from '../unicode17/classes.generated.js';
import { scriptsOf } from '../unicode17/scriptsOf.js';
import { hasLookAlike } from './foldWord.js';

/**
 * The scripts that put spaces between words. Source: CLDR 49 `scriptMetadata`, the scripts recommended for identifiers
 * with no line break between letters, without Tibetan. It is written by hand because no Unicode property says this:
 * CLDR says the same of Javanese, which has no spaces. A script that is not here is cut letter by letter, so a script
 * that nobody thought of gets the stricter cut.
 */
const SPACED_SCRIPTS: ReadonlySet<string> = new Set([
    'Arabic',
    'Armenian',
    'Bengali',
    'Cyrillic',
    'Devanagari',
    'Ethiopic',
    'Georgian',
    'Greek',
    'Gujarati',
    'Gurmukhi',
    'Hangul',
    'Hebrew',
    'Kannada',
    'Latin',
    'Malayalam',
    'Oriya',
    'Sinhala',
    'Tamil',
    'Telugu',
    'Thaana',
]);

/** Common and Inherited characters belong to every script, so they name none. */
const NO_SCRIPT: ReadonlySet<string> = new Set(['Common', 'Inherited']);

/** Whether a letter or number is a unit of its own. A digit, and a letter that looks Latin, always join the run. */
function standsAlone(character: string, codePoint: number): boolean {
    if (isInRanges(DECIMAL_NUMBER, codePoint) || hasLookAlike(character)) {
        return false;
    }

    const scripts = scriptsOf(codePoint).filter((script) => !NO_SCRIPT.has(script));

    return scripts.length > 0 && scripts.every((script) => !SPACED_SCRIPTS.has(script));
}

/**
 * Cut a text. Letters, marks and numbers make words, and every other character is a gap. A mark stays with the letter or
 * number before it, and one with none before it is dropped.
 *
 * @param text - From `cleanText`.
 * @returns The words and units, in order.
 */
export function cutWords(text: string): string[] {
    const words: string[] = [];
    let open: { alone: boolean } | undefined;

    for (const character of text) {
        const codePoint = character.codePointAt(0) ?? 0;

        if (isInRanges(MARK, codePoint)) {
            if (open !== undefined) {
                words[words.length - 1] += character;
            }
        } else if (!isInRanges(LETTER, codePoint) && !isInRanges(NUMBER, codePoint)) {
            open = undefined;
        } else {
            const alone = standsAlone(character, codePoint);

            if (open === undefined || alone || open.alone) {
                open = { alone };
                words.push(character);
            } else {
                words[words.length - 1] += character;
            }
        }
    }

    return words;
}
