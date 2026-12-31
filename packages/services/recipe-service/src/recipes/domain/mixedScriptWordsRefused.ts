/**
 * The first word that mixes scripts and is not one of the honest cases (FR-053): a number with a unit symbol, or a
 * word whose parts each show themselves as foreign.
 *
 * @pattern Specification
 */
import { classifyUnit, LENGTH_UNIT_VOCABULARY } from '@kitchensink/recipe-core/units';
import { mixedScriptSegments, mixesHonestly } from '@kitchensink/wording-fingerprint/script-mix';

import { pronouncedOffsetsOf, type WordSpan } from './lookAlikeSignsRefused.js';

const NUMBER_FIRST = /^\p{Nd}+(?:[.,٫]\p{Nd}+)*/u;
/** The microgram, with the micro sign and with the Greek mu. recipe-core's units do not know it. */
const MICROGRAMS: ReadonlySet<string> = new Set(['\u00b5g', '\u03bcg']);

function isNumberWithUnit(word: string): boolean {
    const number = NUMBER_FIRST.exec(word)?.[0];

    if (number === undefined) {
        return false;
    }

    const unit = word.slice(number.length);

    return MICROGRAMS.has(unit) || LENGTH_UNIT_VOCABULARY.includes(unit) || classifyUnit(unit) === 'canonical';
}

/** The three Greek letters that a pronunciation also writes as Latin sound signs: θ, β and χ. */
const SOUND_SIGNS = /[\u03b8\u03b2\u03c7]/gu;

/** The text with each sound sign of a pronunciation read as a Latin letter. Every offset stays. */
function soundedOf(text: string): string {
    const pronounced = pronouncedOffsetsOf(text);

    return text.replace(SOUND_SIGNS, (sign, offset: number) => (pronounced.has(offset) ? 't' : sign));
}

function isRefused(text: string): boolean {
    return mixedScriptSegments(text).some(({ word }) => !isNumberWithUnit(word) && !mixesHonestly(word));
}

/**
 * The first refused mixed word of a cleaned text. In a pronunciation a sound sign counts as Latin or as Greek, so a
 * word there is refused only when both readings refuse it.
 *
 * @param text - A text with no invisible sign.
 * @returns Where the word stands, or `undefined` when no word is refused.
 */
export function mixedScriptSpan(text: string): WordSpan | undefined {
    const sounded = soundedOf(text);
    const refused = mixedScriptSegments(text).find(
        ({ word, index }) => isRefused(word) && isRefused(sounded.slice(index, index + word.length)),
    );

    return refused === undefined ? undefined : [refused.index, refused.index + refused.word.length];
}
