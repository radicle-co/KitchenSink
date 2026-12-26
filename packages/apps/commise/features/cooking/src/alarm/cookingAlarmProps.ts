/**
 * @module cookingAlarmProps — what the alarm dialog's two leaves (web and phone) are given: the words (`AlarmView`)
 * and the events. Events and data only, so no leaf decides anything.
 */
import type { DialogActionsSideBySideFrom } from '@commise/ui/dialog-actions';

import type { AlarmView } from './alarmView.js';

/** The content width, in dp at text scale 1, from which the alarm's two add buttons sit side by side. */
export const ALARM_ADD_ROW_FROM: DialogActionsSideBySideFrom = 400;

/** The alarm's words and what each control does. */
export interface CookingAlarmProps extends AlarmView {
    /** Stop alarm (also Escape on the web). */
    readonly onStop: () => void;
    /** + 5 min. */
    readonly onAddFive: () => void;
    /** + 10 min. */
    readonly onAddTen: () => void;
    /**
     * Phone only: the one reading group's label, "{headline}. {overline}. {body}. {rangeNote}", each part only when there
     * is one. The web leaf names its dialog from its own headline and overline and does not read it.
     */
    readonly groupLabel: string;
    /**
     * What a screen reader says when the dialog stays up for the NEXT ringing timer: "{headline}. {overline}. {body}",
     * without ". {body}" when there is none. Empty for the first ring, which the dialog's own name and description say.
     * Web only: the dialog's live region speaks it. The phone leaf does not read it; it moves the cursor to its group.
     */
    readonly announcement: string;
    /**
     * How many rings the dialog has moved on to since it opened: 0 for the first. Web: each change speaks the
     * announcement. Phone: each change moves the reading cursor back onto the group.
     */
    readonly occurrence: number;
    /**
     * A ring is on screen: the host moves the reading cursor to the alarm's first stop. The web leaf calls it once, when
     * the dialog opens (focus then stays on Stop for a next ring). The phone leaf calls it when the window is shown.
     */
    readonly onShown: () => void;
    /** The dialog closed and the place the cook came from is gone, so focus sits on nothing. */
    readonly onFocusLost: () => void;
}
