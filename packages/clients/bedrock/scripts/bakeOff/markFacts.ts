/**
 * Where the facts of a recipe stand in its steps, as our own readers find them, for the owner's page. A step is cut
 * into pieces; the marked ones are facts.
 */
import { digitMeasuresOf, TEMPERATURE_SCALES } from '@kitchensink/recipe-core/step-writing/digit-measures';
import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { factCheck, factKey, type FactValue } from '@kitchensink/recipe-core/step-writing/fact-check';
import { buildFactsSheet } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { nameFinder } from '@kitchensink/recipe-core/step-writing/names-in-text';
import { parseOutputLanguage, type OutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { readingCopyOf } from '@kitchensink/recipe-core/step-writing/reading-copy';

import { BakeOffRefusal } from './refusal.js';

export interface Segment {
    readonly text: string;
    /** `one`: the check finds this value more often on this side than on the other. */
    readonly mark?: 'found' | 'one';
}

interface Place {
    readonly at: number;
    readonly length: number;
    /** What the check knows the value by. */
    readonly value: string;
}

/** Cut `text` at the places. Of two places that cross, the first one stands. Pure. */
function cut(
    text: string,
    places: readonly Place[],
    differing: ReadonlySet<string>,
    shown: Set<string>,
): readonly Segment[] {
    const segments: Segment[] = [];
    let done = 0;

    for (const { at, length, value } of [...places].sort((a, b) => a.at - b.at || b.length - a.length)) {
        if (at >= done) {
            const mark = differing.has(value) ? 'one' : 'found';

            segments.push({ text: text.slice(done, at) }, { text: text.slice(at, at + length), mark });
            done = at + length;
            shown.add(value);
        }
    }

    segments.push({ text: text.slice(done) });

    return segments.filter((segment) => segment.text !== '');
}

/** The owner reads English only. Pure. */
function english(): OutputLanguage {
    const language = parseOutputLanguage('en');

    if (language === undefined) {
        throw new RangeError('en is no output language');
    }

    return language;
}

/**
 * @param steps - The steps of one side.
 * @param names - The names of the recipe's ingredient lines.
 * @param differing - The values that get the other mark.
 * @param shown - Gets every value that has a mark.
 * @returns The pieces of each step of the copy our check reads. Pure but for `shown`.
 */
export function markFacts(
    steps: readonly string[],
    names: readonly string[],
    differing: ReadonlySet<string> = new Set(),
    shown: Set<string> = new Set(),
): readonly (readonly Segment[])[] {
    const language = english();
    const findNames = nameFinder(names, language);
    // The sheet knows which ingredient each amount ties to, in the reading order of the amounts.
    const sheet = buildFactsSheet({ language, ingredientNames: names, steps }, digitTimesOf);

    return steps.map((step, index) => {
        const copy = readingCopyOf(step);
        const times = digitTimesOf(copy).map((time) => ({
            ...time,
            value: factKey({ kind: 'time', fact: time }),
        }));
        const found = findNames(copy).map((hit) => ({
            ...hit,
            value: factKey({ kind: 'ingredient', fact: hit.name }),
        }));
        const amounts = [...(sheet.steps.at(index)?.amounts ?? [])];
        const inTime = (at: number): boolean => times.some((time) => at >= time.at && at < time.at + time.length);
        const measures = digitMeasuresOf(copy)
            .filter(({ at }) => !inTime(at))
            .map(({ at, length, low, high, unit }) => {
                const scale = TEMPERATURE_SCALES.get(unit);
                const value =
                    scale === undefined
                        ? factKey({
                              kind: 'amount',
                              fact: { low, high, unit, ingredient: amounts.shift()?.ingredient ?? null },
                          })
                        : factKey({ kind: 'temperature', fact: { low, high, scale } });

                return { at, length, value };
            });

        // A time comes before the numbers inside it, so the whole time is one mark.
        return cut(copy, [...times, ...found, ...measures], differing, shown);
    });
}

/**
 * Both sides of one recipe. Which fact stands on one side only is the judgement of the product's fact check, not a
 * second one.
 *
 * @throws {BakeOffRefusal} When the page cannot show one of those facts: it would call the side whole. Pure.
 */
export function markPair(
    sourceSteps: readonly string[],
    versionSteps: readonly string[],
    names: readonly string[],
    recipeId = 'a recipe',
): { readonly source: readonly (readonly Segment[])[]; readonly version: readonly (readonly Segment[])[] } {
    const sheet = buildFactsSheet({ language: english(), ingredientNames: names, steps: sourceSteps }, digitTimesOf);
    const check = factCheck(sheet, versionSteps, digitTimesOf);
    const differs = check.kind === 'differs' ? check : { missing: [], added: [] };

    const side = (steps: readonly string[], facts: readonly FactValue[]): readonly (readonly Segment[])[] => {
        const differing = new Set(facts.map(factKey));
        const shown = new Set<string>();
        const marked = markFacts(steps, names, differing, shown);

        if ([...differing].some((value) => !shown.has(value))) {
            throw new BakeOffRefusal(`${recipeId}: a difference gets no mark`);
        }

        return marked;
    };

    return { source: side(sourceSteps, differs.missing), version: side(versionSteps, differs.added) };
}
