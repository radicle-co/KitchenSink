/**
 * Decides what each platform runs, and what its `start` line records, from the impact selector's plan. Pure.
 *
 * @pattern Adapter — the selector's plan onto the door's selection, stamp start and ledger base
 */
import type { BaseJson, GreenStamp, runPlan } from '@kitchensink/e2e-plan/runPlan';
import type { StampStart } from '@kitchensink/e2e-plan/stampRun';

import type { Selection } from './laneRun.js';
import type { LanePlatform } from './laneTypes.js';
import { ledgerBaseOf, type LedgerBase } from './ledgerBase.js';

/** What the selector said for one platform, and where its green stamp stood when it said it. */
export interface PlatformChoice {
    readonly selection: Selection;
    /** Set only when the selector chose the set (a forced full suite counts); a list named on the command line has none. */
    readonly start?: StampStart;
    /** What the selector measured the change from, as the run's record names it. */
    readonly planned?: {
        readonly base: BaseJson;
        readonly previous: GreenStamp | null;
        readonly reasons: readonly string[];
    };
}

/**
 * @param plan - The selector's answer for one platform.
 * @returns The platform's choice. A plan with no tree starts no stamp.
 */
export function choiceOfPlan(plan: Awaited<ReturnType<typeof runPlan>>): PlatformChoice {
    const { mobile, base, previous, treeAtStart } = plan;

    return {
        selection: mobile.kind === 'all' ? 'all' : mobile.ids,
        planned: { base, previous, reasons: mobile.kind === 'all' ? mobile.reasons : [] },
        ...(treeAtStart === null ? {} : { start: { planTree: treeAtStart, previous: previous ?? undefined } }),
    };
}

/** Each platform's selection, `all` for a platform nobody chose for. */
export const selectionsOf = (
    choices: ReadonlyMap<LanePlatform, Pick<PlatformChoice, 'selection'>>,
): Readonly<Record<LanePlatform, Selection>> => ({
    android: choices.get('android')?.selection ?? 'all',
    ios: choices.get('ios')?.selection ?? 'all',
});

/** The base the `start` line records for a platform. */
export const recordedBaseOf = (choice: PlatformChoice | undefined): LedgerBase =>
    choice?.planned === undefined
        ? { kind: 'none', reason: 'no impact selection was made for this run' }
        : ledgerBaseOf(choice.planned.base, choice.planned.previous);

/** Why the whole tier was selected, as the `start` line records it. */
export const recordedReasonsOf = (choice: PlatformChoice | undefined): readonly string[] =>
    choice?.planned?.reasons ?? [];
