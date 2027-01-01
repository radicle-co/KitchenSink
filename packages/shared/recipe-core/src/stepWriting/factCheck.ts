/**
 * Holds written steps against the facts sheet of their source, in both directions, over the whole recipe: how often each
 * amount, temperature, time and ingredient name stands on each side. Steps may merge, split and move. Both sides are
 * read by the same reader, and no model judges anything. No unit is converted.
 *
 * Known limits, by class. The list is not complete.
 *
 * - Passes though changed: what the reader takes for no fact, such as a unit that is no listed symbol ("2 EL" for
 *   "2 TL"), a C or F that it reads as no unit ("180c" for "180f"), a number in words or a name that is not on the
 *   list; and facts that change places where nothing ties them, such as amounts without a name, times, temperatures,
 *   and amounts or names of one ingredient.
 * - Refused though honest: a fact written another way, such as a unit word for a symbol, a number word for digits, a
 *   word between an amount and its name, "2 or 3" for "2–3"; a name said more or less often, as after a merge; and a
 *   sheet stored by an older reader.
 *
 * @pattern Specification
 */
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

/** What makes a fact a fact, without its step and its written words: a reader's hit has these too. */
export type FactValue =
    | { readonly kind: 'amount'; readonly fact: Pick<AmountFact, 'low' | 'high' | 'unit' | 'ingredient'> }
    | { readonly kind: 'temperature'; readonly fact: Pick<TemperatureFact, 'low' | 'high' | 'scale'> }
    | { readonly kind: 'time'; readonly fact: Pick<TimeFact, 'lowSeconds' | 'highSeconds'> }
    | { readonly kind: 'ingredient'; readonly fact: string };

/** Every fact of a sheet: by step, then amount, temperature, time and name, then reading order. Pure. */
function placedFacts(sheet: FactsSheet): PlacedFact[] {
    return sheet.steps.flatMap((step, stepIndex): PlacedFact[] => [
        ...step.amounts.map((fact) => ({ kind: 'amount' as const, stepIndex, fact })),
        ...step.temperatures.map((fact) => ({ kind: 'temperature' as const, stepIndex, fact })),
        ...step.times.map((fact) => ({ kind: 'time' as const, stepIndex, fact })),
        ...step.ingredients.map((fact) => ({ kind: 'ingredient' as const, stepIndex, fact })),
    ]);
}

/**
 * What makes two facts equal: never the written words or the step. Each value is picked one by one, because a stored
 * sheet can come back with its fields in another order. Pure.
 */
export function factKey(placed: FactValue): string {
    switch (placed.kind) {
        case 'amount': {
            const { low, high, unit, ingredient } = placed.fact;

            return JSON.stringify([placed.kind, low, high, unit, ingredient]);
        }

        case 'temperature': {
            const { low, high, scale } = placed.fact;

            return JSON.stringify([placed.kind, low, high, scale]);
        }

        case 'time': {
            const { lowSeconds, highSeconds } = placed.fact;

            // To a thousandth: a stored sheet, or another reader, can hold 1.1 h as 3960.0000000000005 s.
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
        const key = factKey(placed);
        unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
    }

    return from.filter((placed) => {
        const key = factKey(placed);
        const left = unmatched.get(key) ?? 0;
        unmatched.set(key, left - 1);

        return left <= 0;
    });
}

/**
 * Compare the facts of `resultSteps` with those of `source`.
 *
 * `stepIndex` is ONE place of a fact and not the place of the mistake: when a fact stands twice, the last place is
 * named, which can be the honest line. A caller that shows a place reads every place from the sheets: `source` for a
 * lost fact, `buildFactsSheet` over `resultSteps` for an added one. Both lists count steps with text, as `hasStepText`
 * has them, in the order the caller gave.
 *
 * The lists can hold recipe text: show them to the cook, and never log them.
 *
 * @param source - The sheet of the source's steps with text. It may have been stored as JSON and read back.
 * @param resultSteps - The written steps. Their sheet gets the source's language and ingredient names.
 * @param readTimes - The time reader that built `source`.
 * @returns The facts that are lost and added, and whether the number of result steps is in `stepCountRange`. A caller
 *     that lets a cook join or split steps ignores the second, and must then itself ask for at least one step: a source
 *     without facts and no result step are `faithful`. Pure when `readTimes` is.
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
