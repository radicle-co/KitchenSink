'use client';

/**
 * @module useCookingSessionScreen — the model of the cooking session screen: the session, the screen-on hold, the
 * step move handlers, the place, the two dock buttons, the count of moves and the Done view. A screen draws it and adds
 * only what is its own.
 *
 * @pattern Presentation Model — the session screen's display state derived once, so a screen only draws it
 */
import { fillTemplate, pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import type { Labels } from '@commise/ui/label-fit';
import type { ActiveTimer } from '@kitchensink/cooking-core';
import { useState } from 'react';

import { exitOf, navOf } from './cookingCopy.js';
import { useDoneSettled } from './doneSettle.js';
import type { CookingDockActionsProps } from './page/dockProps.js';
import type { CookingHeadingProps } from './page/headingProps.js';
import { pageMessages } from './page/pageMessages.js';
import type { CookingDoneProps, CookingRecipe } from './cookingViewProps.js';
import { cookingMessages, type CookingMessages } from './messages.js';
import { timerNameOf } from './timer/timerCopy.js';
import { timerStepOf } from './timer/timerStep.js';
import { useTimerRematch } from './timer/useTimerRematch.js';
import { endTitleFit } from './page/endTitleFit.js';
import { useCookingRoom } from './room/useCookingRoom.js';
import { useCookingKeepAwake } from './useCookingKeepAwake.js';
import { useCookingSession, type UseCookingSessionResult } from './useCookingSession.js';

/** What a screen needs to draw Done: the body's props and the two actions. */
export interface CookingDoneView extends CookingDoneProps {
    /** The two buttons as the page's dock draws them. */
    readonly actions: CookingDockActionsProps;
}

/** What {@link useCookingSessionScreen} hands a screen. */
export interface CookingSessionScreenModel {
    readonly session: UseCookingSessionResult;
    /** "Step 2 of 6", the step region's name. */
    readonly place: string;
    /** The page heading's place, longest first. */
    readonly placeLabels: Labels;
    readonly exit: CookingHeadingProps['exit'];
    /** Back and the step forward, as the page's dock draws them on a step. */
    readonly actions: CookingDockActionsProps;
    /** How many times the cook has moved between steps: the focus follows a move, never a tick. */
    readonly moves: number;
    readonly goForward: () => void;
    /** Back on step 1 leaves through `onLeave`. */
    readonly goBack: () => void;
    readonly hasPrevious: boolean;
    readonly hasNext: boolean;
    /** Done's view, or `null` while the cook is on a step. */
    readonly done: CookingDoneView | null;
}

/**
 * The cooking session screen's model.
 *
 * @param input - The recipe to cook, and where Exit and Back on step 1 go (the recipe page).
 * @returns The model. Opening the session is the hook's, so the recipe is read once.
 * @sideEffect Holds and releases the screen-on lock; opens and advances the session.
 */
export function useCookingSessionScreen({
    recipe,
    onLeave,
    holding = [],
}: {
    readonly recipe: CookingRecipe;
    readonly onLeave: () => void;
    /** The timers that count down or ring (`useHoldingTimers`): they keep the screen on past Done (R12a). */
    readonly holding?: readonly ActiveTimer[];
}): CookingSessionScreenModel {
    const copy = useMessages(cookingMessages);
    const pageCopy = useMessages(pageMessages);
    const locale = useLocale();
    const room = useCookingRoom();
    const session = useCookingSession({ recipeId: recipe.id, steps: recipe.steps });
    useTimerRematch(recipe, session.loading);
    const { keepAwakeAvailable } = useCookingKeepAwake(session.status, holding.length > 0);
    const { place: where } = session;
    const values = { current: where.position, total: where.total };
    const place = fillTemplate(copy.top.place, values);
    // The slash form is for a recipe of ten steps or more only (D199).
    const placeLabels: Labels = [
        place,
        fillTemplate(pageCopy.placeShort, values),
        ...(where.total < 10 ? [] : [fillTemplate(pageCopy.placeSlash, values)]),
    ];
    const finished = session.status === 'complete';
    // A move is a change of the step shown (or into Done), because the kept record answers after the press, and a tick
    // is not a move. State replaced during render when the step changes is the documented way to keep a value from the
    // render it changed in. Done is one place: the step stored under it may change while Cook it again is being written.
    const at = finished ? 'done' : String(where.position);
    const [seen, setSeen] = useState<{ readonly at?: string; readonly moves: number }>({ moves: 0 });

    // Read by this render, not the next: the focus request must see the move and the leaving of Done together.
    let count = seen;

    if (!session.loading && seen.at !== at) {
        count = { at, moves: seen.at === undefined ? 0 : seen.moves + 1 };
        setSeen(count);
    }

    // The tap on Finish must not also choose a Done action (S24, D15), so Done ignores a press until it has settled.
    const settled = useDoneSettled(finished);

    const leaveSettled = (): void => {
        if (settled) {
            onLeave();
        }
    };

    const goBack = (): void => {
        if (where.previous === null) {
            leaveSettled();

            return;
        }

        session.back();
    };

    const pageNav = navOf({ place: where, copy: copy.nav });

    // Starting over lands on step 1 like a Next does, so it counts as a move.
    const cookAgainSettled = (): void => {
        if (settled) {
            session.cookAgain();
        }
    };

    return {
        session,
        place,
        placeLabels,
        actions: {
            quiet: {
                label: pageNav.back.label,
                accessibilityLabel: pageNav.back.a11yName,
                icon: 'chevronLeft',
                onPress: goBack,
            },
            primary: {
                label: pageNav.forward.label,
                accessibilityLabel: pageNav.forward.a11yName,
                ...(pageNav.forward.kind === 'next' ? { icon: 'chevronRight' as const } : {}),
                onPress: session.next,
            },
        },
        exit: exitOf(copy.top, onLeave),
        moves: count.moves,
        goForward: session.next,
        goBack,
        hasPrevious: where.previous !== null,
        hasNext: where.next !== null,
        done: finished
            ? {
                  title: endTitleFit(pluralOf(copy.done.title, where.total, locale), copy.done.titleShort, room),
                  enjoy: fillTemplate(copy.done.enjoy, { recipe: recipe.title }),
                  ...(keepAwakeAvailable ? screenLineOf(holding, recipe, copy) : {}),
                  actions: {
                      quiet: { label: copy.done.cookAgain, onPress: cookAgainSettled },
                      primary: {
                          label: copy.done.backToRecipe,
                          shortLabel: copy.done.backToRecipeShort,
                          onPress: leaveSettled,
                      },
                  },
              }
            : null,
    };
}

/**
 * Done's line about the screen: which timer holds it on, that it waits for the last of several, or that it can turn off.
 *
 * @param holding - The timers that count down or ring.
 * @param recipe - The recipe, to name the timer by its step.
 * @param copy - The screen's copy.
 * @returns The one prop to spread into Done. Pure.
 */
function screenLineOf(
    holding: readonly ActiveTimer[],
    recipe: CookingRecipe,
    copy: CookingMessages,
): Pick<CookingDoneProps, 'screenNote'> {
    const first = holding.at(0);

    if (first === undefined) {
        return { screenNote: copy.done.screenOff };
    }

    if (holding.length > 1) {
        return { screenNote: copy.done.screenOnTimers };
    }

    const label = timerNameOf(first, timerStepOf(first, recipe), copy.timer).text;

    return { screenNote: fillTemplate(copy.done.screenOnTimer, { label }) };
}
