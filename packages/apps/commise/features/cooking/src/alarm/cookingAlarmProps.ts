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
    /** The phone's one reading group: "{headline}. {overline}. {body}. {rangeNote}", each part only when there is one. */
    readonly groupLabel: string;
    /**
     * What a screen reader says when the dialog stays up for the NEXT ringing timer: "{headline}. {overline}. {body}",
     * without ". {body}" when there is none. Empty for the first ring, which the dialog's own name and description say.
     */
    readonly announcement: string;
    /** How many rings the dialog has moved on to since it opened: 0 for the first. Each change says the announcement. */
    readonly occurrence: number;
    /** A ring is on screen, the first or the next: the host moves the reading cursor to the alarm's first stop. */
    readonly onShown: () => void;
    /** The dialog closed and the place the cook came from is gone, so focus sits on nothing. */
    readonly onFocusLost: () => void;
}
