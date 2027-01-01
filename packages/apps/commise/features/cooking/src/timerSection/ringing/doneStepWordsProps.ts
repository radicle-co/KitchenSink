/**
 * @module ringing/doneStepWordsProps — the contract of `DoneStepWords`, one for both platforms.
 */
import type { DoneWords } from '../doneRow.js';

export interface DoneStepWordsProps extends DoneWords {
    /** "Step 3"; absent when the timer's name already says it. */
    readonly label: string | undefined;
    /** Goes to the step. */
    readonly onOpen: () => void;
}
