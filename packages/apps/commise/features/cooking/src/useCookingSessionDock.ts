'use client';

/**
 * @module useCookingSessionDock — the timer dock both session screens wire the same way: the focus-request store
 * the dock and the controls share, and the dock hook fed with the step the cook is on. Each screen draws the rows with
 * its own platform's dock, so no platform file is imported here.
 *
 * @pattern Headless hook — the dock and focus wiring of the two session screens, written once
 * @pattern Inversion of Control — it creates the focus-request store and returns it, so the screen provides it to the
 *     controls and the dock never reaches for them
 */
import { useLocale } from '@commise/i18n/react';
import { createFocusRequestStore, type FocusRequestStore } from '@commise/ui/focus-request';
import { useEffect, useState } from 'react';

import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_STEP_FOCUS_ID } from './cookingFocusIds.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { stepOfferMs } from './timer/stepOfferMs.js';
import { useCookingTimerDock, type TimerDock } from './timer/useCookingTimerDock.js';

/** What the session dock needs. */
export interface CookingSessionDockInput {
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'>;
    /** The 1-based place of the step the cook is on. */
    readonly position: number;
    /** Whether the session is on Done. */
    readonly finished: boolean;
    /** How many times the cook has moved between steps. */
    readonly moves: number;
}

/** What the screen draws and provides. */
export interface CookingSessionDock {
    /** The store the screen provides to the controls, and the dock asks for focus through. */
    readonly focusStore: FocusRequestStore;
    /** The dock's rows, offer and Done-title signal. */
    readonly timerDock: TimerDock;
}

/**
 * Wire the timer dock for the step the cook is on.
 *
 * @param input - The recipe, the place and whether the session is on Done.
 * @returns The focus store and the dock model.
 * @sideEffect Creates the focus-request store once, and runs the dock hook's timers and snackbars.
 */
export function useCookingSessionDock({
    recipe,
    position,
    finished,
    moves,
}: CookingSessionDockInput): CookingSessionDock {
    const stepIndex = position - 1;
    const [focusStore] = useState(createFocusRequestStore);
    const timerDock = useCookingTimerDock({
        recipe,
        stepIndex,
        offerMs: stepOfferMs(recipe.steps, stepIndex),
        locale: useLocale(),
        finished,
        focus: focusStore,
    });

    // After a move the focus goes to the new step's words, and to the title on Done
    // (`specs/008-cooking-mode/plan.md` section 11). Opening moves nothing. An effect, so the new step's words are
    // mounted and listening when the request is made.
    useEffect(() => {
        if (finished) {
            focusStore.request(COOKING_DONE_TITLE_FOCUS_ID);
        } else if (moves > 0) {
            focusStore.request(COOKING_STEP_FOCUS_ID);
        }
    }, [focusStore, finished, moves]);

    return { focusStore, timerDock };
}
