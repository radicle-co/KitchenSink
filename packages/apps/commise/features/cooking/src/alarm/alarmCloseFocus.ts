/**
 * @module alarmCloseFocus — where focus goes once the alarm's own Stop or + time closes it, on the web: nowhere to ask.
 * Radix's `onCloseAutoFocus` returns focus to where the cook was and calls `onFocusLost` only when that place is gone
 * (see `CookingAlarm.tsx`), so the action itself requests nothing. The phone twin is `alarmCloseFocus.native.ts`.
 *
 * @pattern Strategy — one platform file per behaviour, chosen by the bundler's file resolution
 */
import type { AlarmCloseFocusInput } from './alarmCloseFocusInput.js';

/**
 * Nothing: the web dialog hands focus back itself.
 *
 * @param _input - Unused on the web.
 */
export function requestFocusAfterAlarm(_input: AlarmCloseFocusInput): void {
    // Radix owns the web return of focus.
}
