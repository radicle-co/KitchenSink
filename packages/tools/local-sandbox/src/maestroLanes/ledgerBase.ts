/**
 * The ledger's base for a platform's run, from what the planner said it measured from.
 *
 * Before merge-base selection exists, a run is measured from this branch's own pass record or from nothing (the whole
 * tier). A ref is never recorded as a merge base here: the door did not compute one, and the evidence verdict accepts a
 * `mergeBase` base only when its commit is the merge base with the fetched base.
 */
import type { BaseJson, GreenStamp } from '@kitchensink/e2e-plan/runPlan';
import type { StampStart } from '@kitchensink/e2e-plan/stampRun';
import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';

/** What a `start` event says its selection was measured from. */
export type LedgerBase = Extract<LedgerEvent, { ev: 'start' }>['base'];

/**
 * @param base - What the planner measured the change from.
 * @param previous - The stamp the run started from, if any.
 * @returns The base the `start` event records.
 */
export function ledgerBaseOf(base: BaseJson, previous: GreenStamp | null): LedgerBase {
    if (base.kind === 'stamp') {
        return previous !== null && /^[0-9a-f]{40}$/u.test(previous.head)
            ? { kind: 'passRecord', commit: previous.head }
            : { kind: 'none', reason: 'the planner named a pass record the door could not read back' };
    }

    return base.kind === 'none'
        ? { kind: 'none', reason: base.reason }
        : { kind: 'none', reason: `measured from the ref ${base.ref}, not from a merge base the door computed` };
}

/**
 * What a run keeps for its pass record: nothing for a diagnosis run, which never writes one whatever it earned (it is
 * for finding a cause, not for proof). Pure.
 *
 * @param verdict - The ready gate's verdict kind for this run.
 * @param start - The start the planner gave, if any.
 * @returns The start to settle with, or `undefined` for no pass record.
 */
export const stampStartOf = (verdict: 'ready' | 'diagnosis', start: StampStart | undefined): StampStart | undefined =>
    verdict === 'diagnosis' ? undefined : start;
