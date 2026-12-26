/**
 * Format 1 of the wording comparison: two texts that a reader sees as the same wording give the same words. The rules
 * are fixed with the first stored fingerprint, and a change to them is a new format beside this one. ADR-0112 holds
 * the rules.
 *
 * @pattern Pipeline
 */
import { isInRanges } from '../codePointRanges.js';
import { DEFAULT_IGNORABLE, UNASSIGNED } from '../unicode17/classes.generated.js';
import { cleanText } from './cleanText.js';
import { cutWords } from './cutWords.js';
import { foldWord } from './foldWord.js';

/** A code point that 17.0.0 does not assign, and does not list as default-ignorable. */
function isUnknown(character: string): boolean {
    const codePoint = character.codePointAt(0) ?? 0;

    return isInRanges(UNASSIGNED, codePoint) && !isInRanges(DEFAULT_IGNORABLE, codePoint);
}

function wordsOfKnown(text: string): string[] {
    return text === '' ? [] : cutWords(cleanText(text)).map(foldWord);
}

/**
 * The words of a text, for comparing wording. An unknown code point is a word of its own, kept as it is: no later step
 * reads a character that a later Unicode version defines.
 *
 * @param text - Any string.
 * @returns The words.
 */
export function comparisonWords(text: string): string[] {
    const words: string[][] = [];
    let known = '';

    for (const character of text) {
        if (isUnknown(character)) {
            words.push(wordsOfKnown(known), [character]);
            known = '';
        } else {
            known += character;
        }
    }

    words.push(wordsOfKnown(known));

    return words.flat();
}

/**
 * The words of a text joined by one space. The result must not be folded or cut again: a second pass can give other
 * words.
 *
 * @param text - Any string.
 * @returns The form.
 */
export function comparisonForm(text: string): string {
    return comparisonWords(text).join(' ');
}
