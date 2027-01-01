/**
 * Where the facts of a recipe stand in its steps, as our own readers find them, for the owner's page. A step is cut
 * into pieces; the marked ones are facts.
 */
import { digitMeasuresOf } from '@kitchensink/recipe-core/step-writing/digit-measures';
import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { nameFinder } from '@kitchensink/recipe-core/step-writing/names-in-text';
import { parseOutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { readingCopyOf } from '@kitchensink/recipe-core/step-writing/reading-copy';

export interface Segment {
    readonly text: string;
    readonly mark?: 'found';
}

interface Place {
    readonly at: number;
    readonly length: number;
}

/** Cut `text` at the places. Of two places that cross, the first one stands. Pure. */
function cut(text: string, places: readonly Place[]): readonly Segment[] {
    const segments: Segment[] = [];
    let done = 0;

    for (const { at, length } of [...places].sort((a, b) => a.at - b.at || b.length - a.length)) {
        if (at >= done) {
            segments.push({ text: text.slice(done, at) }, { text: text.slice(at, at + length), mark: 'found' });
            done = at + length;
        }
    }

    segments.push({ text: text.slice(done) });

    return segments.filter((segment) => segment.text !== '');
}

/**
 * @param steps - The steps of one side.
 * @param names - The names of the recipe's ingredient lines.
 * @returns The pieces of each step of the copy our check reads. Pure.
 */
export function markFacts(steps: readonly string[], names: readonly string[]): readonly (readonly Segment[])[] {
    // The owner reads English only.
    const english = parseOutputLanguage('en');
    const findNames = english === undefined ? () => [] : nameFinder(names, english);

    return steps.map((step) => {
        const copy = readingCopyOf(step);

        // A time comes before the numbers inside it, so the whole time is one mark.
        return cut(copy, [...digitTimesOf(copy), ...findNames(copy), ...digitMeasuresOf(copy)]);
    });
}
