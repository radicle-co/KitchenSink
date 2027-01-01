/**
 * @module focusSuccessor — which control takes the place of one that left the page. A control here is a component for
 * one state, so each change of state removes the control that the cook is on. This rule is the one owner of the answer.
 */
import {
    COOKING_DONE_TITLE_FOCUS_ID,
    COOKING_FORWARD_FOCUS_ID,
    timerCancelFocusId,
    timerPrimaryFocusId,
} from './cookingFocusIds.js';
import type { StartOffer } from './timerSection/startOffer.js';
import type { TrayRow } from './timerSection/trayRows.js';
import {
    TIMER_FINISH_FOCUS_ID,
    TIMER_SECTION_FOCUS_ID,
    TIMER_START_FOCUS_ID,
    TIMER_STARTED_FOCUS_ID,
    TIMER_TRAY_HEADING_FOCUS_ID,
} from './timerSection/timerFocusIds.js';

/** What the page shows now. */
export interface FocusPage {
    readonly question: boolean;
    readonly finished: boolean;
    readonly section: 'none' | 'closed' | 'open';
    /** The open section's rows; none while it is not open. */
    readonly rows: readonly Pick<TrayRow, 'id' | 'kind'>[];
    readonly offer: StartOffer['kind'];
}

/**
 * The control that takes the place. The first line that fits wins.
 *
 * @pattern Specification — one ordered rule over what left and what stands
 *
 * @param lost - The focus id of the control that left, or `null`.
 * @param page - What the page shows now.
 * @returns One focus id. Pure.
 */
export function focusSuccessor(lost: string | null, page: FocusPage): string {
    // The same button again: another one under a held Enter would do what nobody pressed.
    if (lost === COOKING_FORWARD_FOCUS_ID && !page.question) {
        return COOKING_FORWARD_FOCUS_ID;
    }

    if (lost === TIMER_STARTED_FOCUS_ID && page.offer === 'start') {
        return TIMER_START_FOCUS_ID;
    }

    if (lost === TIMER_START_FOCUS_ID && page.offer === 'started') {
        return TIMER_STARTED_FOCUS_ID;
    }

    const row = page.rows.find(({ id }) => lost === timerPrimaryFocusId(id) || lost === timerCancelFocusId(id));

    if (row !== undefined) {
        // A lost Cancel stays a Cancel where the row still has one: the next Enter must not resume a paused timer.
        const keptCancel = lost === timerCancelFocusId(row.id) && (row.kind === 'running' || row.kind === 'paused');

        return keptCancel ? lost : timerPrimaryFocusId(row.id);
    }

    if (page.question) {
        return TIMER_FINISH_FOCUS_ID;
    }

    if (page.section === 'open') {
        return TIMER_TRAY_HEADING_FOCUS_ID;
    }

    if (page.section === 'closed') {
        return TIMER_SECTION_FOCUS_ID;
    }

    if (page.finished) {
        return COOKING_DONE_TITLE_FOCUS_ID;
    }

    return page.offer === 'start' ? TIMER_START_FOCUS_ID : COOKING_FORWARD_FOCUS_ID;
}
