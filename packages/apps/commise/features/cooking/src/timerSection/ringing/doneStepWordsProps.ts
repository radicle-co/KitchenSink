/**
 * @module ringing/doneStepWordsProps — the contract of `DoneStepWords`, one for both platforms.
 */
import type { DoneWords } from '../doneRow.js';

export interface DoneStepWordsProps extends DoneWords {
    /** "Step 3"; absent when the timer's name already says it. */
    readonly label: string | undefined;
    /** The words' column in px: the width they were counted in. */
    readonly width: number;
    /** Goes to the step. */
    readonly onOpen: () => void;
}
