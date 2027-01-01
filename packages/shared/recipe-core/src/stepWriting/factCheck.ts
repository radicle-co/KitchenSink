/**
 * Holds written steps against the facts sheet of their source, in both directions, over the whole recipe: how often each
 * amount, temperature, time and ingredient name stands on each side. Steps may merge, split and move. Both sides are
 * read by the same reader, and no model judges anything. No unit is converted.
 *
 * Known limits, which pass: unit words and number words ("25 minutes" for "25 seconds"); an ingredient that is not on
 * the recipe's list; amounts without a tie, times and temperatures that change places. Refused though honest: "2 or 3" for "2–3", "180 °C–200 °C" for "180–200 °C", and a sheet stored by an older reader.
 *
 * @pattern Specification
 */
import type { FactNumber } from './digitMeasures.js';
import {
    buildFactsSheet,
    type AmountFact,
    type FactsSheet,
    type TemperatureFact,
    type TimeFact,
    type TimeReader,
} from './factsSheet.js';
import { stepCountRange } from './stepCountRange.js';

/** One fact of a sheet and the step it stands in, counted from 0. The fact is the sheet's own entry. */
type PlacedFact = { readonly stepIndex: number } & (
    | { readonly kind: 'amount'; readonly fact: AmountFact }
    | { readonly kind: 'temperature'; readonly fact: TemperatureFact }
    | { readonly kind: 'time'; readonly fact: TimeFact }
    | { readonly kind: 'ingredient'; readonly fact: string }
);

export type FactKind = PlacedFact['kind'];

/** What the check found. `kind` speaks of the facts alone. */
type FactCheck = { readonly stepCountInRange: boolean } & (
    | { readonly kind: 'faithful' }
    | { readonly kind: 'differs'; readonly missing: readonly PlacedFact[]; readonly added: readonly PlacedFact[] }
);

/** Every fact of a sheet: by step, then amount, temperature, time and name, then reading order. Pure. */
function placedFacts(sheet: FactsSheet): PlacedFact[] {
    return sheet.steps.flatMap((step, stepIndex): PlacedFact[] => [
        ...step.amounts.map((fact) => ({ kind: 'amount' as const, stepIndex, fact })),
        ...step.temperatures.map((fact) => ({ kind: 'temperature' as const, stepIndex, fact })),
        ...step.times.map((fact) => ({ kind: 'time' as const, stepIndex, fact })),
        ...step.ingredients.map((fact) => ({ kind: 'ingredient' as const, stepIndex, fact })),
    ]);
}

/** A number as its value, or as its own writing when it has none. Pure. */
function numberKey(value: FactNumber): FactNumber {
    return typeof value === 'number' ? value : { asWritten: value.asWritten };
}

/**
 * What makes two facts equal: never the written words or the step. Each value is picked one by one, because a stored
 * sheet can come back with its fields in another order. Pure.
 */
function keyOf(placed: PlacedFact): string {
    switch (placed.kind) {
        case 'amount': {
            const { low, high, unit, ingredient } = placed.fact;

            return JSON.stringify([placed.kind, numberKey(low), numberKey(high), unit, ingredient]);
        }

        case 'temperature': {
            const { low, high, scale } = placed.fact;

            return JSON.stringify([placed.kind, numberKey(low), numberKey(high), scale]);
        }

        case 'time': {
            const { lowSeconds, highSeconds } = placed.fact;

            // To a thousandth: 1.1 h is not exactly 3960 s in binary.
            return JSON.stringify([placed.kind, Math.round(lowSeconds * 1_000), Math.round(highSeconds * 1_000)]);
        }

        case 'ingredient':
            return JSON.stringify([placed.kind, placed.fact]);
    }
}

/** The places of `from` that `against` has no match for. Each match takes the earliest place, so the last are left. */
function surplus(from: readonly PlacedFact[], against: readonly PlacedFact[]): PlacedFact[] {
    const unmatched = new Map<string, number>();

    for (const placed of against) {
        const key = keyOf(placed);
        unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
    }

    return from.filter((placed) => {
        const key = keyOf(placed);
        const left = unmatched.get(key) ?? 0;
        unmatched.set(key, left - 1);

        return left <= 0;
    });
}

/**
 * Compare the facts of `resultSteps` with those of `source`.
 *
 * `stepIndex` is ONE place of a fact and not the place of the mistake: when a fact stands twice, the last place is
 * named, which can be the honest line. A caller that shows a place reads every place from the sheets. Steps are
 * counted in the list the caller gave, which for both sides is the steps with text.
 *
 * The lists can hold recipe text: show them to the cook, and never log them.
 *
 * @param source - The sheet of the source's steps with text. It may have been stored as JSON and read back.
 * @param resultSteps - The written steps. Their sheet gets the source's language and ingredient names.
 * @param readTimes - The time reader that built `source`.
 * @returns The facts that are lost and added, and whether the result has from half to twice and one of the source's
 *     number of steps. A caller that lets a cook join or split steps ignores the second. Pure when `readTimes` is.
 * @throws {RangeError} When `source` has no step.
 */
export function factCheck(source: FactsSheet, resultSteps: readonly string[], readTimes: TimeReader): FactCheck {
    const sourceCount = source.steps.length;

    if (sourceCount === 0) {
        throw new RangeError('a facts sheet with no step has nothing to check');
    }

    const result = buildFactsSheet(
        { language: source.language, ingredientNames: source.ingredientNames, steps: resultSteps },
        readTimes,
    );
    const sourceFacts = placedFacts(source);
    const resultFacts = placedFacts(result);
    const missing = surplus(sourceFacts, resultFacts);
    const added = surplus(resultFacts, sourceFacts);
    const { least, most } = stepCountRange(sourceCount);
    const stepCountInRange = resultSteps.length >= least && resultSteps.length <= most;

    return missing.length === 0 && added.length === 0
        ? { kind: 'faithful', stepCountInRange }
        : { kind: 'differs', missing, added, stepCountInRange };
}
