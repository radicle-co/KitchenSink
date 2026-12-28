/**
 * The kind of run the ledger records. Only a `tier` run can be evidence, so a run that was told which flows to run, or
 * to run them under another text size or locale, is a `oneOff`, and a diagnosis run stays a diagnosis whatever it was
 * told.
 */
import type { AndroidDevice } from './androidDevice.js';
import type { IosDevice } from './iosLane.js';
import type { LaneArgs } from './lanePlanning.js';
import type { ReadyVerdict } from './readyGate.js';

/** Whether a run shows the app at the default text size and locale. Pure. */
export const isDefaultDisplay = ({ textSize, locale }: Pick<LaneArgs, 'textSize' | 'locale'>): boolean =>
    (textSize ?? 'default') === 'default' && (locale ?? 'default') === 'default';

/**
 * A `changed` run is a `tier` run too: the planner selected its flows by impact.
 *
 * @param verdict - The ready gate's verdict kind for this run.
 * @param args - What the command line asked for.
 * @returns The run kind. Pure.
 */
export const runKindOf = (
    verdict: Exclude<ReadyVerdict['kind'], 'refused'>,
    args: Pick<LaneArgs, 'selection' | 'oneOffs' | 'textSize' | 'locale'> & {
        readonly iosDevice?: IosDevice;
        readonly androidDevice?: AndroidDevice;
    },
): 'tier' | 'oneOff' | 'diagnosis' => {
    if (verdict === 'diagnosis') {
        return 'diagnosis';
    }

    // A run at another device class is never evidence for the default one (po, A1-27).
    const otherClass = (args.iosDevice ?? 'iphone') !== 'iphone' || (args.androidDevice ?? 'phone') !== 'phone';
    const partial = args.oneOffs !== undefined || typeof args.selection !== 'string' || otherClass;

    return partial || !isDefaultDisplay(args) ? 'oneOff' : 'tier';
};

/**
 * @param verdict - What the ready gate said.
 * @returns What the `start` line records of it: the pull request, or why this is a diagnosis run. Pure.
 */
export const gateFieldsOf = (
    verdict: Exclude<ReadyVerdict, { kind: 'refused' }>,
): { readonly pr: number } | { readonly diagnosisReason: string } =>
    verdict.kind === 'ready' ? { pr: verdict.pr } : { diagnosisReason: verdict.reason };
