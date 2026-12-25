/**
 * The kind of run the ledger records. Only a `tier` run can be evidence, so a run that was told which flows to run, or
 * to run them under another text size or locale, is a `oneOff`, and a diagnosis run stays a diagnosis whatever it was
 * told.
 */
import type { LaneArgs } from './lanePlanning.js';
import type { ReadyVerdict } from './readyGate.js';

/**
 * A `changed` run is a `tier` run too: the planner selected its flows by impact, and `evidenceVerdict` judges the base
 * it selected from.
 *
 * @param verdict - The ready gate's verdict kind for this run.
 * @param args - What the command line asked for.
 * @returns The run kind. Pure.
 */
export const runKindOf = (
    verdict: Exclude<ReadyVerdict['kind'], 'refused'>,
    args: Pick<LaneArgs, 'selection' | 'oneOffs' | 'textSize' | 'locale'>,
): 'tier' | 'oneOff' | 'diagnosis' => {
    if (verdict === 'diagnosis') {
        return 'diagnosis';
    }

    const asDefault = (args.textSize ?? 'default') === 'default' && (args.locale ?? 'default') === 'default';

    return args.oneOffs !== undefined || typeof args.selection !== 'string' || !asDefault ? 'oneOff' : 'tier';
};
