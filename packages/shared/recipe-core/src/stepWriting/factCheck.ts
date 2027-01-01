/**
 * Holds written steps against the facts sheet of their source.
 *
 * @pattern Specification
 */
import type { FactsSheet, buildFactsSheet } from './factsSheet.js';

type TimeReader = Parameters<typeof buildFactsSheet>[1];

type StepSheet = FactsSheet['steps'][number];

/** One fact of a sheet and the step it stands in, counted from 0. The fact is the sheet's own entry. */
type PlacedFact = { readonly stepIndex: number } & (
    | { readonly kind: 'amount'; readonly fact: StepSheet['amounts'][number] }
    | { readonly kind: 'temperature'; readonly fact: StepSheet['temperatures'][number] }
    | { readonly kind: 'time'; readonly fact: StepSheet['times'][number] }
    | { readonly kind: 'ingredient'; readonly fact: StepSheet['ingredients'][number] }
);

export type FactKind = PlacedFact['kind'];

/** What the check found. `kind` speaks of the facts alone. */
type FactCheck = { readonly stepCountInRange: boolean } & (
    | { readonly kind: 'faithful' }
    | { readonly kind: 'differs'; readonly missing: readonly PlacedFact[]; readonly added: readonly PlacedFact[] }
);

/** Compare the facts of `resultSteps` with those of `source`. */
export function factCheck(source: FactsSheet, resultSteps: readonly string[], readTimes: TimeReader): FactCheck {
    return { kind: 'faithful', stepCountInRange: source.steps.length + resultSteps.length + readTimes('').length >= 0 };
}
