/**
 * @module @commise/ui/cooking-timer-row — the shared contract of the cooking timer rows: a Running, a Paused and a Done
 *     row, each a frame that holds a body and its own actions, and one summary part for the body. Every string comes
 *     from the caller, already localised.
 *
 * Each row owns its actions and the layout; the body is its children, and the screen chooses the row. S3a nests a
 * {@link CookingTimerSummaryProps} summary in it; a later row that opens another recipe nests a pressable part there
 * instead, composed of the same summary.
 */
import type { ReactNode } from 'react';

/** One action on the row: its accessible name and what it does. */
export interface TimerRowAction {
    /** The control's accessible name, already localised ("Pause Roast timer"). */
    readonly label: string;
    /** Called once per press. */
    readonly onPress: () => void;
    /**
     * The id this action's button answers to in the screen's focus-request store (`@commise/ui/focus-request`). Every
     * action names one, so the screen can ask for it and see where focus is.
     */
    readonly focusId: string;
}

/** What the summary part is given. */
export interface CookingTimerSummaryProps {
    /** The time, already formatted ("4:30", "1:09:50"). Never wraps, never truncates. */
    readonly figure: string;
    /** A word for the state ("Paused", "Done"), or absent while the timer runs. */
    readonly status?: string;
    /** What the timer is for and where ("Roast, step 4"). It wraps. */
    readonly meta: string;
    /** The whole summary's accessible name, in words ("Roast, 4 minutes 30 seconds left"). */
    readonly accessibilityLabel: string;
}

/** What the Running row is given: Pause and Cancel, and the body as children. */
export interface RunningTimerRowProps {
    readonly pause: TimerRowAction;
    readonly cancel: TimerRowAction;
    readonly children: ReactNode;
}

/** What the Paused row is given: Resume and Cancel, and the body as children. */
export interface PausedTimerRowProps {
    readonly resume: TimerRowAction;
    readonly cancel: TimerRowAction;
    readonly children: ReactNode;
}

/** What the Done row is given: Stop alone, and the body as children. */
export interface DoneTimerRowProps {
    readonly stop: TimerRowAction;
    readonly children: ReactNode;
}
