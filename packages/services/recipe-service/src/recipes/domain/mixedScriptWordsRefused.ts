/**
 * The first word that mixes scripts and is not one of the honest cases (FR-053): a number with a unit symbol, or a
 * word whose parts each show themselves as foreign.
 *
 * @pattern Specification
 */
import { classifyUnit, LENGTH_UNIT_VOCABULARY } from '@kitchensink/recipe-core/units';
import { mixedScriptSegments, mixesHonestly } from '@kitchensink/wording-fingerprint/script-mix';

import { pronouncedOffsetsOf, type WordSpan } from './pronunciations.js';

/** A number, then the unit that is written against it. */
const NUMBER_AND_UNIT = /^\p{Nd}+(?:[.,\u066b]\p{Nd}+)*(\u00b5g|\u03bcg|\p{Script=Latin}+)/u;
/** The microgram, with the micro sign and with the Greek mu. */
const MICROGRAMS: ReadonlySet<string> = new Set(['\u00b5g', '\u03bcg']);
/** The three Greek letters that a pronunciation also writes as Latin sound signs: θ, β and χ. */
const SOUND_SIGNS = /[\u03b8\u03b2\u03c7]/gu;

/**
 * Signs that cooks type for another one, each read as the sign it stands for. Every one is replaced by a character of
 * the same length, so that each offset stays.
 */
const READ_AS: readonly (readonly [pattern: RegExp, sign: string])[] = [
    // An x or a Cyrillic х between two digits is a times sign.
    [/(?<=\p{Nd})[x\u0445](?=\p{Nd})/giu, '\u00d7'],
    // The ordinal sign after a digit is a degree sign.
    [/(?<=\p{Nd})\u00ba/gu, '\u00b0'],
    // A middle dot joins two words, and its script data names only some scripts: the hyphenation point names none.
    [/\u00b7/gu, '\u2027'],
    // A full stop or a colon between letters parts two words.
    [/(?<=[\p{L}\p{M}])[.:](?=\p{L})/gu, ' '],
];

function readingOf(text: string): string {
    return READ_AS.reduce((reading, [pattern, sign]) => reading.replace(pattern, sign), text);
}

function isUnit(unit: string): boolean {
    return (
        MICROGRAMS.has(unit) ||
        LENGTH_UNIT_VOCABULARY.includes(unit.toLowerCase()) ||
        classifyUnit(unit) === 'canonical'
    );
}

/** The word without a number and its unit at the start, which is honest before any script. */
function withoutMeasure(word: string): string {
    const [measure, unit] = NUMBER_AND_UNIT.exec(word) ?? [];

    return measure !== undefined && unit !== undefined && isUnit(unit) ? word.slice(measure.length) : word;
}

/** The text with each sound sign of a pronunciation read as a Latin letter. */
function soundedOf(reading: string, pronounced: ReadonlySet<number>): string {
    return reading.replace(SOUND_SIGNS, (sign, offset: number) => (pronounced.has(offset) ? 't' : sign));
}

function isRefused(word: string): boolean {
    return mixedScriptSegments(withoutMeasure(word)).some((segment) => !mixesHonestly(segment.word));
}

/**
 * The first refused mixed word of a cleaned text. In a pronunciation a sound sign counts as Latin or as Greek, so a
 * word there is refused only when both readings refuse it.
 *
 * @param text - A text with no invisible sign.
 * @returns Where the word stands, or `undefined` when no word is refused.
 */
export function mixedScriptSpan(text: string): WordSpan | undefined {
    const reading = readingOf(text);
    const sounded = soundedOf(reading, pronouncedOffsetsOf(text));
    const refused = mixedScriptSegments(reading).find(
        ({ word, index }) => isRefused(word) && isRefused(sounded.slice(index, index + word.length)),
    );

    return refused === undefined ? undefined : [refused.index, refused.index + refused.word.length];
}
