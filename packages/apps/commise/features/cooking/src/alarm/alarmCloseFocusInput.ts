/**
 * @module alarmCloseFocusInput — what the platform rule for focus after the alarm closes is told.
 */
import type { FocusRequestStore } from '@commise/ui/focus-request';

/** What happened to the ringing timer when the alarm closed, and what the screen holds. */
export interface AlarmCloseFocusInput {
    /** Stop took the timer away (`stopped`), or + time gave it more (`extended`). */
    readonly outcome: 'stopped' | 'extended';
    readonly timerId: string;
    /** Whether a sheet is open under the alarm. */
    readonly sheetOpen: boolean;
    readonly focus: Pick<FocusRequestStore, 'request'>;
    /** The dock's rule for where focus goes once a timer's row is gone. */
    readonly focusAfterGone: (timerId: string) => void;
}
