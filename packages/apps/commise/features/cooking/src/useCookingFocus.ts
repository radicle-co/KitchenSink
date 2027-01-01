'use client';

/**
 * @module useCookingFocus — where the focus of a session screen goes as the cook moves.
 *
 * @pattern Specification — one pure choice per move, sent once
 */
import type { FocusRequestStore } from '@commise/ui/focus-request';
import { useEffect, useState } from 'react';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID } from './cookingFocusIds.js';

/** Where the cook stands. */
export interface CookingFocusPlace {
    /** Whether the session is on Done. */
    readonly finished: boolean;
    /** How many times the cook has moved between steps. */
    readonly moves: number;
    /** Whether a control that stays through this move holds the focus: the Undo of a timer on Done (AE45). */
    readonly keepFocus?: boolean;
}

/** After a move, the new step's words; on Done, the title (`specs/008-cooking-mode/plan.md` section 11). */
function targetOf({ finished, moves, keepFocus }: CookingFocusPlace): string | undefined {
    if (finished) {
        return keepFocus === true ? undefined : COOKING_DONE_TITLE_FOCUS_ID;
    }

    // Opening moves nothing.
    return moves > 0 ? COOKING_STEP_FOCUS_ID : undefined;
}

/**
 * Ask for the focus after a move.
 *
 * @param store - The screen's focus store.
 * @param place - Whether the session is on Done, the count of moves, and whether the focus stays.
 * @sideEffect Asks for focus after a move and on Done.
 */
export function useCookingFocus(store: Pick<FocusRequestStore, 'request'>, place: CookingFocusPlace): void {
    const key = `${String(place.finished)}:${String(place.moves)}`;
    // Chosen by the render in which the move shows, so a later change of `keepFocus` asks for nothing.
    const [chosen, setChosen] = useState(() => ({ key, target: targetOf(place) }));

    if (chosen.key !== key) {
        setChosen({ key, target: targetOf(place) });
    }

    // An effect, so the new step's words are mounted and listening when the request is made.
    useEffect(() => {
        if (chosen.target !== undefined) {
            store.request(chosen.target);
        }
    }, [store, chosen]);
}
