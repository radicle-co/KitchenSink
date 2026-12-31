/**
 * The one check of the words that a public text must not hold (FR-053): a control that changes the direction of
 * writing, a sign that stands in place of a letter, and a word that mixes scripts. It changes nothing in the text.
 *
 * @pattern Specification
 */
import { holdsDirectionControl, withoutInvisible } from '@kitchensink/recipe-core/step-writing/invisible-characters';

import { lookAlikeSpan } from './lookAlikeSignsRefused.js';
import { mixedScriptSpan } from './mixedScriptWordsRefused.js';

/** Why a word of a public text is refused. */
export type UnsafeReason = 'direction' | 'mixedScripts' | 'lookAlike';

/** The refused word, as the text holds it, and why. */
interface UnsafeWord {
    readonly reason: UnsafeReason;
    readonly word: string;
}

/** The two joiners: honest in a text, and removed for the check so that they cannot part a sign from its word. */
const JOINERS: ReadonlySet<string> = new Set(['\u200c', '\u200d']);

/** The text to check, and for each of its code units where its character stands in the text as written. */
function cleanedOf(text: string): { cleaned: string; starts: number[]; ends: number[] } {
    const starts: number[] = [];
    const ends: number[] = [];
    let cleaned = '';
    let offset = 0;

    for (const written of text) {
        const kept = JOINERS.has(written) ? '' : withoutInvisible(written);
        const next = offset + written.length;

        for (let unit = 0; unit < kept.length; unit += 1) {
            starts.push(offset);
            ends.push(next);
        }

        cleaned += kept;
        offset = next;
    }

    return { cleaned, starts, ends };
}

/** The stretch between blanks that holds a direction control, without its controls. */
function reversedWordOf(text: string): string | undefined {
    const stretch = text.split(/\s+/u).find(holdsDirectionControl);

    return stretch === undefined
        ? undefined
        : Array.from(stretch)
              .filter((character) => !holdsDirectionControl(character))
              .join('');
}

/**
 * The first word of a text that may not be public.
 *
 * @param text - Any text, as written.
 * @returns A direction control anywhere first; else the refused word that comes first, or `undefined`. For
 *   `direction` the word can be empty.
 */
export function unsafeWordOf(text: string): UnsafeWord | undefined {
    const reversed = reversedWordOf(text);

    if (reversed !== undefined) {
        return { reason: 'direction', word: reversed };
    }

    const { cleaned, starts, ends } = cleanedOf(text);
    const sign = lookAlikeSpan(cleaned);
    const mixed = mixedScriptSpan(cleaned);
    const isMixedFirst = mixed !== undefined && (sign === undefined || mixed[0] <= sign[0]);
    const first = isMixedFirst ? mixed : sign;

    if (first === undefined) {
        return undefined;
    }

    const [start, end] = first;

    return {
        reason: isMixedFirst ? 'mixedScripts' : 'lookAlike',
        word: text.slice(starts.at(start), ends.at(end - 1)),
    };
}
