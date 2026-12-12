/**
 * @module cookingFocusIds — the ids the cooking screen's controls answer to in its focus-request store
 * (`@commise/ui/focus-request`): one source, read by the controls that carry them and by the dock that requests them.
 */

/** The forward control (Next, Start step n, Finish). */
export const COOKING_FORWARD_FOCUS_ID = 'cooking-forward';

/** The "Time 20 min" offer under a step. */
export const TIMER_OFFER_FOCUS_ID = 'cooking-timer-offer';

/**
 * A timer row's first control: Pause, Resume or Stop. One id for all three, because each state is its own component and
 * the focus has to reach whichever one mounts.
 *
 * @param timerId - The timer's id.
 * @returns The focus id. Pure.
 */
export function timerPrimaryFocusId(timerId: string): string {
    return `cooking-timer-primary:${timerId}`;
}

/**
 * A timer row's Cancel. Nothing requests it; it carries an id so the store knows where focus is when a timer ends.
 *
 * @param timerId - The timer's id.
 * @returns The focus id. Pure.
 */
export function timerCancelFocusId(timerId: string): string {
    return `cooking-timer-cancel:${timerId}`;
}

/** Done's title: the heading that takes the focus a Cancel or Stop lost when it took the last row off Done. */
export const COOKING_DONE_TITLE_FOCUS_ID = 'cooking-done-title';

/** The alarm dialog's Stop control: the first thing a cook reaches when an alarm opens. */
export const ALARM_STOP_FOCUS_ID = 'cooking-alarm-stop';

/** The open sheet's title (Ingredients): where the cursor goes when an alarm closes over the sheet on the phone. */
export const COOKING_SHEET_TITLE_FOCUS_ID = 'cooking-sheet-title';
