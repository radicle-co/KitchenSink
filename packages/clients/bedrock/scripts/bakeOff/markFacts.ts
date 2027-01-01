/**
 * Where the facts of a recipe stand in its steps, as our own readers find them, for the owner's page. A step is cut
 * into pieces; the marked ones are facts.
 */
import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { factCheck, factKey, type FactValue } from '@kitchensink/recipe-core/step-writing/fact-check';
import { buildFactsSheet, stepReader } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { parseOutputLanguage, type OutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';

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

interface Marked {
    readonly steps: readonly (readonly Segment[])[];
    /** Every value that has a mark. */
    readonly shown: ReadonlySet<string>;
}

/** Cut `text` at the places. Of two places that cross, the first one stands. Pure. */
function cut(text: string, places: readonly Place[]): { readonly taken: readonly Place[]; readonly rest: string } {
    const taken: Place[] = [];
    let done = 0;

    for (const place of [...places].sort((a, b) => a.at - b.at || b.length - a.length)) {
        if (place.at >= done) {
            taken.push(place);
            done = place.at + place.length;
        }
    }

    return { taken, rest: text.slice(done) };
}

/** The pieces of one text, each taken place with its mark. Pure. */
function segmentsOf(
    text: string,
    taken: readonly Place[],
    rest: string,
    differing: ReadonlySet<string>,
): readonly Segment[] {
    const segments = taken.flatMap(({ at, length, value }, index): Segment[] => {
        const before = taken.slice(0, index).at(-1);

        return [
            { text: text.slice(before === undefined ? 0 : before.at + before.length, at) },
            { text: text.slice(at, at + length), mark: differing.has(value) ? 'one' : 'found' },
        ];
    });

    return [...segments, { text: rest }].filter((segment) => segment.text !== '');
}

/** The owner reads English only. Pure. */
function english(): OutputLanguage {
    const language = parseOutputLanguage('en');

    if (language === undefined) {
        throw new RangeError('en is no output language');
    }

    return language;
}

/** The marked pieces of each step of one side, and every value that got a mark. Pure. */
function marked(steps: readonly string[], names: readonly string[], differing: ReadonlySet<string>): Marked {
    const read = stepReader({ language: english(), ingredientNames: names }, digitTimesOf);
    const cuts = steps.map((step) => {
        const { copy, facts } = read(step);
        const places = facts.map((found) => ({ at: found.at, length: found.length, value: factKey(found) }));

        return { copy, ...cut(copy, places) };
    });

    return {
        steps: cuts.map(({ copy, taken, rest }) => segmentsOf(copy, taken, rest, differing)),
        shown: new Set(cuts.flatMap(({ taken }) => taken.map((place) => place.value))),
    };
}

/**
 * @param steps - The steps of one side.
 * @param names - The names of the recipe's ingredient lines.
 * @returns The pieces of each step of the copy our check reads. Pure.
 */
export function markFacts(steps: readonly string[], names: readonly string[]): readonly (readonly Segment[])[] {
    return marked(steps, names, new Set()).steps;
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
        const { steps: pieces, shown } = marked(steps, names, differing);

        if ([...differing].some((value) => !shown.has(value))) {
            throw new BakeOffRefusal(`${recipeId}: a difference gets no mark`);
        }

        return pieces;
    };

    return { source: side(sourceSteps, differs.missing), version: side(versionSteps, differs.added) };
}
