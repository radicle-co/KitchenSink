/**
 * The ledger's base for a platform's run, from what the planner said it measured from.
 *
 * A ref is never recorded as a merge base. The planner names a `mergeBase` only for the pull request base the door
 * fetched, and the evidence verdict accepts it only when it is the merge base the door computes with that base.
 */
import type { BaseJson, GreenStamp } from '@kitchensink/e2e-plan/runPlan';
import { isCommit } from '@kitchensink/e2e-plan/commit';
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
        return previous !== null && isCommit(previous.head)
            ? { kind: 'passRecord', commit: previous.head }
            : { kind: 'none', reason: 'the planner named a pass record the door could not read back' };
    }

    if (base.kind === 'mergeBase') {
        return isCommit(base.commit)
            ? { kind: 'mergeBase', commit: base.commit }
            : { kind: 'none', reason: 'the planner named a merge base that is no commit' };
    }

    return base.kind === 'none'
        ? { kind: 'none', reason: base.reason }
        : { kind: 'none', reason: `measured from the ref ${base.ref}, not from a merge base the door computed` };
}
