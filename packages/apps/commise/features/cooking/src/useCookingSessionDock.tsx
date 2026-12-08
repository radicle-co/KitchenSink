'use client';

/**
 * @module useCookingSessionDock — the timer dock both session screens wire the same way: the focus-request store the
 * screen owns, the dock hook fed with the step the cook is on, and the dock drawn from its rows.
 *
 * @pattern Headless hook — the dock wiring of the two session screens, written once
 * @pattern Inversion of Control — it creates the focus-request store and returns it, so the screen provides it to the
 *     controls and the dock never reaches for them
 */
import { useLocale } from '@commise/i18n/react';
import { createFocusRequestStore, type FocusRequestStore } from '@commise/ui/focus-request';
import { useState, type ReactNode } from 'react';

import { CookingTimerDock } from './CookingTimerDock.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { stepOfferMs } from './timer/stepOfferMs.js';
import { timerDockRows } from './timer/timerDockRows.js';
import { useCookingTimerDock, type TimerDock } from './timer/useCookingTimerDock.js';

/** What the session dock needs. */
export interface CookingSessionDockInput {
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'>;
    /** The 1-based place of the step the cook is on. */
    readonly position: number;
    /** Whether the session is on Done. */
    readonly finished: boolean;
}

/** What the screen draws and provides. */
export interface CookingSessionDock {
    /** The store the screen provides to the controls. */
    readonly focusStore: FocusRequestStore;
    /** The dock's offer and its Done-title signal. */
    readonly timerDock: TimerDock;
    /** The dock drawn from its rows, or `null` when no timer is live. */
    readonly dock: ReactNode;
}

/**
 * Wire the timer dock for the step the cook is on.
 *
 * @param input - The recipe, the place and whether the session is on Done.
 * @returns The focus store, the dock model and the drawn dock.
 * @sideEffect Creates the focus-request store once, and runs the dock hook's timers and snackbars.
 */
export function useCookingSessionDock({ recipe, position, finished }: CookingSessionDockInput): CookingSessionDock {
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
    const dock =
        timerDock.rows.length === 0 ? null : <CookingTimerDock>{timerDockRows(timerDock.rows)}</CookingTimerDock>;

    return { focusStore, timerDock, dock };
}
