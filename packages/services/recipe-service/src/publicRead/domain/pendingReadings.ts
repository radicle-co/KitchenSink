/**
 * The readings while specs 016 and 020 are not built: the feature ships dark, so the rule answers `notAvailable` for
 * every recipe. ⛔ There is no switch and no test door.
 *
 * `restriction: 'none'` is the one reading that is open here: 016's task L121-01 must fill it before the feature can be
 * switched on.
 *
 * @pattern Null Object — `restriction: 'none'`, "no moderation exists yet"
 */
import type { ContentReadings } from './openToWebInputs.js';

/** The dark build's readings. */
export const PENDING_READINGS: ContentReadings = {
    hold: 'unknown',
    rightsLabel: 'unknown',
    licence: 'unknown',
    restriction: 'none',
};
