import type { OneReading, ReadingSpan } from './durationReading.js';

/**
 * STUB for the red step (0016-U1): reads no cue. The reader replaces it after the labels are second-checked.
 */
export function readDonenessCue(_line: string, _reading: OneReading): ReadingSpan | undefined {
    return undefined;
}
