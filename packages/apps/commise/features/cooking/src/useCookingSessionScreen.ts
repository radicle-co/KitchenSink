'use client';

/**
 * @module useCookingSessionScreen — the model of the cooking session screen: the session, the screen-on hold, the
 * step move handlers, the place, the nav pair, the step view, the words the live region says and the Done view. A screen
 * draws it and adds only what is its own.
 *
 * @pattern Presentation Model — the session screen's display state derived once, so a screen only draws it
 */
import { fillTemplate, pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import type { Labels } from '@commise/ui/label-fit';
import type { ActiveTimer } from '@kitchensink/cooking-core';
import { useState } from 'react';

import { exitOf, navOf, type CookingNav } from './cookingCopy.js';
import { cookingStepViewOf } from './cookingStepView.js';
import { useDoneSettled } from './doneSettle.js';
import type { CookingDockActionsProps } from './page/dockProps.js';
import { pageMessages } from './page/pageMessages.js';
import type {
    CookingAction,
    CookingDoneActionsProps,
    CookingDoneProps,
    CookingPreviewView,
    CookingRecipe,
    CookingStepProps,
} from './cookingViewProps.js';
import { cookingMessages, type CookingMessages } from './messages.js';
import { cookingSessionStateOf } from './screenState.js';
import { timerNameOf } from './timer/timerCopy.js';
import { timerStepOf } from './timer/timerStep.js';
import { useCookingKeepAwake } from './useCookingKeepAwake.js';
import { useCookingSession, type UseCookingSessionResult } from './useCookingSession.js';

/** What a screen needs to draw Done: the body's props and the two actions. */
export interface CookingDoneView extends CookingDoneProps, CookingDoneActionsProps {
    /** The two buttons as the page's dock draws them. */
    readonly actions: CookingDockActionsProps;
}

/** What {@link useCookingSessionScreen} hands a screen. */
export interface CookingSessionScreenModel {
    readonly session: UseCookingSessionResult;
    /** "Step 2 of 6", the step region's name and the top bar's place. */
    readonly place: string;
    /** The page heading's place, longest first. */
    readonly placeLabels: Labels;
    readonly exit: CookingAction;
    readonly nav: CookingNav;
    /** Back and the step forward, as the page's dock draws them on a step. */
    readonly actions: CookingDockActionsProps;
    readonly step: CookingStepProps;
    /** The next step's one-line preview for the pinned foot; absent once every line is ticked and on the last step. */
    readonly preview?: CookingPreviewView;
    /** What the live region says after a move. */
    readonly announcement: string;
    /** How many times the cook has moved between steps: the live region speaks only after a move. */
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
    holding,
}: {
    readonly recipe: CookingRecipe;
    readonly onLeave: () => void;
    /** The first timer that counts down or rings (`useHoldingTimer`): it keeps the screen on past Done (R12a). */
    readonly holding?: ActiveTimer;
}): CookingSessionScreenModel {
    const copy = useMessages(cookingMessages);
    const pageCopy = useMessages(pageMessages);
    const locale = useLocale();
    const session = useCookingSession({ recipeId: recipe.id, steps: recipe.steps });
    const { keepAwakeAvailable } = useCookingKeepAwake(session.status, holding !== undefined);
    // The step whose ticked lines are open. Held as a step, not a flag, so Show is closed again on every other step.
    const [openTickedStep, setOpenTickedStep] = useState<number | null>(null);
    const { place: where } = session;
    const values = { current: where.position, total: where.total };
    const place = fillTemplate(copy.top.place, values);
    // The slash form is for a recipe of ten steps or more only (D199).
    const placeLabels: Labels = [
        place,
        fillTemplate(pageCopy.placeShort, values),
        ...(where.total < 10 ? [] : [fillTemplate(pageCopy.placeSlash, values)]),
    ];
    const { step, preview } = cookingStepViewOf({
        session,
        copy,
        locale,
        label: place,
        expanded: openTickedStep === where.position,
        onToggleShow: () => {
            setOpenTickedStep((open) => (open === where.position ? null : where.position));
        },
    });
    const focusText = session.focusLine === null ? undefined : session.step.lines[session.focusLine];
    const placed =
        focusText === undefined
            ? fillTemplate(copy.step.announceNoLine, { current: where.position, total: where.total })
            : fillTemplate(copy.step.announce, { current: where.position, total: where.total, line: focusText });
    const finished =
        cookingSessionStateOf({ sessionStatus: session.status, everyLineTicked: session.everyLineTicked }).kind ===
        'done';
    // A move is a change of the step shown (or into Done), because the kept record answers after the press. The words are
    // fixed AT the move: a tick changes the focus line, and a tick is not a move. State replaced during render when the
    // step changes is the documented way to keep a value from the render it changed in.
    // Done is one place: the step stored under it may change while Cook it again is being written.
    const at = finished ? 'done' : String(where.position);
    const [spoken, setSpoken] = useState<{ readonly at?: string; readonly moves: number; readonly text: string }>({
        moves: 0,
        text: '',
    });

    const moved = !session.loading && spoken.at !== at;
    // Read by this render, not the next: the focus recovery must see the move and the leaving of Done together.
    let words = spoken;

    if (moved) {
        words = spoken.at === undefined ? { at, moves: 0, text: '' } : { at, moves: spoken.moves + 1, text: placed };
        setSpoken(words);
        setOpenTickedStep(null);
    }

    // The tap on Finish must not also choose a Done action (S24, D15), so Done ignores a press until it has settled.
    const settled = useDoneSettled(finished);

    const goBack = (): void => {
        if (where.previous === null) {
            onLeave();

            return;
        }

        session.back();
    };
    // The dock's words never follow the ticks: Next step stays when every line is ticked (R48).
    const pageNav = navOf({ place: where, everyLineTicked: false, copy: copy.nav });
    const leaveSettled = (): void => {
        if (settled) {
            onLeave();
        }
    };
    // Starting over lands on step 1 like a Next does, so it is announced like one.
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
        nav: navOf({ place: where, everyLineTicked: session.everyLineTicked, copy: copy.nav }),
        step,
        ...(preview === undefined ? {} : { preview }),
        announcement: words.text,
        moves: words.moves,
        goForward: session.next,
        goBack,
        hasPrevious: where.previous !== null,
        hasNext: where.next !== null,
        done: finished
            ? {
                  title: pluralOf(copy.done.title, where.total, locale),
                  enjoy: fillTemplate(copy.done.enjoy, { recipe: recipe.title }),
                  ...(keepAwakeAvailable ? screenLineOf(holding, recipe, copy) : {}),
                  backToRecipe: { label: copy.done.backToRecipe, onPress: leaveSettled },
                  cookAgain: { label: copy.done.cookAgain, onPress: cookAgainSettled },
                  actions: {
                      quiet: { label: copy.done.cookAgain, icon: 'rotateCcw', onPress: cookAgainSettled },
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
 * Done's line about the screen: which timer holds it on, or that it can turn off.
 *
 * @param holding - The first timer that counts down or rings, or `undefined` when none does.
 * @param recipe - The recipe, to name the timer by its step.
 * @param copy - The screen's copy.
 * @returns The one prop to spread into Done. Pure.
 */
function screenLineOf(
    holding: ActiveTimer | undefined,
    recipe: CookingRecipe,
    copy: CookingMessages,
): Pick<CookingDoneProps, 'screenNote'> {
    if (holding === undefined) {
        return { screenNote: copy.done.screenOff };
    }

    const label = timerNameOf(holding, timerStepOf(holding, recipe), copy.timer).text;

    return { screenNote: fillTemplate(copy.done.screenOnTimer, { label }) };
}
