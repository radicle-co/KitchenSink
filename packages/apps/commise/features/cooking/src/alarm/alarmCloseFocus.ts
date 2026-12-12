/**
 * @module alarmCloseFocus — where focus goes once the alarm has closed: the one rule both platforms apply, each at its
 * own trigger (the web dialog's `onCloseAutoFocus`, the phone dialog's leaving). The rule is the same on both, so it is
 * written once; only WHEN it runs differs.
 *
 * @pattern Specification — one pure predicate over what the screen holds says which place takes focus
 */

/** The three places focus can go. */
export type AlarmCloseFocusTarget = 'sheetTitle' | 'timerPause' | 'afterGone';

/** What the rule reads. */
export interface AlarmCloseFocusInput {
    /** The timer that rang is still in the list: it was given more time. */
    readonly timerPresent: boolean;
    /** A sheet (Ingredients) is open under the alarm. */
    readonly sheetOpen: boolean;
}

/**
 * Where focus goes after the alarm closes (designer D109, D111).
 *
 * @param input - Whether the ringing timer is still in the list, and whether a sheet is open.
 * @returns `sheetTitle` with a sheet open, never the dock behind it; else `timerPause` for a timer given more time;
 *     else `afterGone` for the dock's rule once a row is gone. Pure.
 */
export function alarmCloseFocusTarget({ timerPresent, sheetOpen }: AlarmCloseFocusInput): AlarmCloseFocusTarget {
    if (sheetOpen) {
        return 'sheetTitle';
    }

    return timerPresent ? 'timerPause' : 'afterGone';
}
