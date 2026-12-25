/**
 * The kind of run the ledger records. Only a `tier` run can be evidence, so a run that was told which flows to run is a
 * `oneOff`, and a diagnosis run stays a diagnosis whatever it was told to run.
 */
import type { LaneArgs } from './lanePlanning.js';
import type { ReadyVerdict } from './readyGate.js';

/**
 * A `changed` run is a `tier` run too. It is evidence only when its selection digest is the whole tier's, so a run that
 * selected less never is.
 *
 * @param verdict - The ready gate's verdict kind for this run.
 * @param args - The flows the command line named, if any.
 * @returns The run kind. Pure.
 */
export const runKindOf = (
    verdict: Exclude<ReadyVerdict['kind'], 'refused'>,
    args: Pick<LaneArgs, 'selection' | 'oneOffs'>,
): 'tier' | 'oneOff' | 'diagnosis' => {
    if (verdict === 'diagnosis') {
        return 'diagnosis';
    }

    return args.oneOffs !== undefined || typeof args.selection !== 'string' ? 'oneOff' : 'tier';
};
