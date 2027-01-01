/**
 * Where the facts of a recipe stand in its steps, as our own readers find them, for the owner's page. A step is cut
 * into pieces; the marked ones are facts.
 */
import { digitMeasuresOf, TEMPERATURE_SCALES } from '@kitchensink/recipe-core/step-writing/digit-measures';
import { digitTimesOf } from '@kitchensink/recipe-core/step-writing/digit-times';
import { factCheck } from '@kitchensink/recipe-core/step-writing/fact-check';
import { buildFactsSheet } from '@kitchensink/recipe-core/step-writing/facts-sheet';
import { nameFinder } from '@kitchensink/recipe-core/step-writing/names-in-text';
import { parseOutputLanguage, type OutputLanguage } from '@kitchensink/recipe-core/step-writing/output-language';
import { readingCopyOf } from '@kitchensink/recipe-core/step-writing/reading-copy';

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

/** Times to a thousandth, as the check compares them. Pure. */
const timeValue = (low: number, high: number): string =>
    JSON.stringify(['time', Math.round(low * 1_000), Math.round(high * 1_000)]);

/** With the ingredient it ties to, as the check has it: 4 tomatoes are not 4 cups. Pure. */
const amountValue = (low: unknown, high: unknown, unit: unknown, ingredient: string | null): string =>
    JSON.stringify(['amount', low, high, unit, ingredient]);

const temperatureValue = (low: unknown, high: unknown, scale: unknown): string =>
    JSON.stringify(['temperature', low, high, scale]);

const nameValue = (name: string): string => JSON.stringify(['ingredient', name]);

/** Cut `text` at the places. Of two places that cross, the first one stands. Pure. */
function cut(text: string, places: readonly Place[], differing: ReadonlySet<string>): readonly Segment[] {
    const segments: Segment[] = [];
    let done = 0;

    for (const { at, length, value } of [...places].sort((a, b) => a.at - b.at || b.length - a.length)) {
        if (at >= done) {
            const mark = differing.has(value) ? 'one' : 'found';

            segments.push({ text: text.slice(done, at) }, { text: text.slice(at, at + length), mark });
            done = at + length;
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
 * @returns The pieces of each step of the copy our check reads. Pure.
 */
export function markFacts(
    steps: readonly string[],
    names: readonly string[],
    differing: ReadonlySet<string> = new Set(),
): readonly (readonly Segment[])[] {
    const language = english();
    const findNames = nameFinder(names, language);
    // The sheet knows which ingredient each amount ties to, in the reading order of the amounts.
    const sheet = buildFactsSheet({ language, ingredientNames: names, steps }, digitTimesOf);

    return steps.map((step, index) => {
        const copy = readingCopyOf(step);
        const times = digitTimesOf(copy).map((time) => ({
            ...time,
            value: timeValue(time.lowSeconds, time.highSeconds),
        }));
        const found = findNames(copy).map((hit) => ({ ...hit, value: nameValue(hit.name) }));
        const amounts = [...(sheet.steps.at(index)?.amounts ?? [])];
        const inTime = (at: number): boolean => times.some((time) => at >= time.at && at < time.at + time.length);
        const measures = digitMeasuresOf(copy)
            .filter(({ at }) => !inTime(at))
            .map(({ at, length, low, high, unit }) => {
                const scale = TEMPERATURE_SCALES.get(unit);
                const value =
                    scale === undefined
                        ? amountValue(low, high, unit, amounts.shift()?.ingredient ?? null)
                        : temperatureValue(low, high, scale);

                return { at, length, value };
            });

        // A time comes before the numbers inside it, so the whole time is one mark.
        return cut(copy, [...times, ...found, ...measures], differing);
    });
}

type Differences = ReturnType<typeof factCheck>;
type Fact = Extract<Differences, { kind: 'differs' }>['missing'][number];

function valueOf(placed: Fact): string {
    switch (placed.kind) {
        case 'amount':
            return amountValue(placed.fact.low, placed.fact.high, placed.fact.unit, placed.fact.ingredient);
        case 'temperature':
            return temperatureValue(placed.fact.low, placed.fact.high, placed.fact.scale);
        case 'time':
            return timeValue(placed.fact.lowSeconds, placed.fact.highSeconds);
        case 'ingredient':
            return nameValue(placed.fact);
    }
}

/**
 * Both sides of one recipe. Which fact stands on one side only is the judgement of the product's fact check, not a
 * second one. Pure.
 */
export function markPair(
    sourceSteps: readonly string[],
    versionSteps: readonly string[],
    names: readonly string[],
): { readonly source: readonly (readonly Segment[])[]; readonly version: readonly (readonly Segment[])[] } {
    const sheet = buildFactsSheet({ language: english(), ingredientNames: names, steps: sourceSteps }, digitTimesOf);
    const check = factCheck(sheet, versionSteps, digitTimesOf);
    const differs = check.kind === 'differs' ? check : { missing: [], added: [] };

    return {
        source: markFacts(sourceSteps, names, new Set(differs.missing.map(valueOf))),
        version: markFacts(versionSteps, names, new Set(differs.added.map(valueOf))),
    };
}
