/**
 * @module alarmCloseFocus.native — where the reading cursor goes once the alarm closes on the phone. React Native's
 * Modal has no cross-platform dismiss event, and Back and swipes do nothing, so the action that closes the alarm (Stop,
 * + time) is the close.
 *
 * With a sheet open the cursor goes to that sheet's title, never to the dock behind it (designer D111). Otherwise a
 * stopped timer follows the dock's after-row-gone rule, and a timer given more time gets its row's Pause.
 *
 * @pattern Strategy — the phone's rule for the moment the alarm closes
 */
import { COOKING_SHEET_TITLE_FOCUS_ID, timerPrimaryFocusId } from '../cookingFocusIds.js';
import type { AlarmCloseFocusInput } from './alarmCloseFocusInput.js';

/**
 * Ask for the focus the closed alarm leaves behind.
 *
 * @param input - The outcome, the timer, whether a sheet is open, the focus store and the dock's rule.
 * @sideEffect Asks the focus store (or the dock's rule) to move focus.
 */
export function requestFocusAfterAlarm({
    outcome,
    timerId,
    sheetOpen,
    focus,
    focusAfterGone,
}: AlarmCloseFocusInput): void {
    if (sheetOpen) {
        focus.request(COOKING_SHEET_TITLE_FOCUS_ID);

        return;
    }

    if (outcome === 'stopped') {
        focusAfterGone(timerId);

        return;
    }

    focus.request(timerPrimaryFocusId(timerId));
}
