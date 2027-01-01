'use client';

/**
 * @module useCookingFocus — the focus-request store of a session screen, and where the focus goes as the cook moves.
 *
 * @pattern Inversion of Control — it makes the store the screen provides, so the controls never reach for their asker
 */
import { createFocusRequestStore, type FocusRequestStore } from '@commise/ui/focus-request';
import { useEffect, useState } from 'react';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID } from './cookingFocusIds.js';

/** Where the cook stands. */
export interface CookingFocusPlace {
    /** Whether the session is on Done. */
    readonly finished: boolean;
    /** How many times the cook has moved between steps. */
    readonly moves: number;
}

/**
 * The store, with the focus after a move.
 *
 * @param place - Whether the session is on Done, and the count of moves.
 * @returns The store, the same one for the whole session.
 * @sideEffect Asks for focus after a move and on Done.
 */
export function useCookingFocus({ finished, moves }: CookingFocusPlace): FocusRequestStore {
    const [store] = useState(createFocusRequestStore);

    // After a move the focus goes to the new step's words, and to the title on Done
    // (`specs/008-cooking-mode/plan.md` section 11). Opening moves nothing. An effect, so the new step's words are
    // mounted and listening when the request is made.
    useEffect(() => {
        if (finished) {
            store.request(COOKING_DONE_TITLE_FOCUS_ID);
        } else if (moves > 0) {
            store.request(COOKING_STEP_FOCUS_ID);
        }
    }, [store, finished, moves]);

    return store;
}
