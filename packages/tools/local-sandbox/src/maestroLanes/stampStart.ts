/**
 * What a run keeps for its pass record: nothing for a diagnosis run, which never writes one whatever it earned (it is
 * for finding a cause, not for proof).
 */
import type { StampStart } from '@kitchensink/e2e-plan/stampRun';

import type { ReadyVerdict } from './readyGate.js';

/**
 * @param verdict - The ready gate's verdict kind for this run.
 * @param start - The start the planner gave, if any.
 * @returns The start to settle with, or `undefined` for no pass record. Pure.
 */
export const stampStartOf = (
    verdict: Exclude<ReadyVerdict['kind'], 'refused'>,
    start: StampStart | undefined,
): StampStart | undefined => (verdict === 'diagnosis' ? undefined : start);
