/**
 * @module cookingAlarmProps — what the alarm dialog's two leaves (web and phone) are given: the words (`AlarmView`)
 * and the events. Events and data only, so no leaf decides anything.
 */
import type { AlarmView } from './alarmView.js';

/** The alarm's words and what each control does. */
export interface CookingAlarmProps extends AlarmView {
    /** Stop alarm (also Escape on the web). */
    readonly onStop: () => void;
    /** + 5 min. */
    readonly onAddFive: () => void;
    /** + 10 min. */
    readonly onAddTen: () => void;
    /** The dialog is on screen: the host moves the reading cursor to Stop. */
    readonly onShown: () => void;
    /** The dialog closed and the place the cook came from is gone, so focus sits on nothing. */
    readonly onFocusLost: () => void;
}
