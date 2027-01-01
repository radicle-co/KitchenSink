'use client';

/**
 * @module useCookingSectionScreen — what the timer section needs from a session screen, the same on web and native: the
 * step it starts from, where the focus goes, the moves that close it, and the Finish question (R31).
 *
 * @pattern Mediator — the section, the session model and the focus store meet here, so neither screen wires them twice
 */
import { useLocale, useMessages, useRouteLocale } from '@commise/i18n/react';
import { createFocusRequestStore, type FocusRequestStore } from '@commise/ui/focus-request';
import { cookingStepsOf, stepDigestsOf } from '@kitchensink/cooking-core';
import { useState } from 'react';

import { quoteLanguageOf } from './alarm/quoteLanguage.js';
import { COOKING_DONE_TITLE_FOCUS_ID, COOKING_FORWARD_FOCUS_ID, COOKING_STEP_FOCUS_ID } from './cookingFocusIds.js';
import type { CookingRecipe } from './cookingViewProps.js';
import { cookingMessages } from './messages.js';
import type { CookingDockActionsProps } from './page/dockProps.js';
import { useCookingRoom } from './room/useCookingRoom.js';
import { usePressWord } from './room/usePressWord.js';
import { useTimerStore } from './timer/useTimerStore.js';
import type { FinishChoiceProps } from './timerSection/sectionProps.js';
import { sectionLayoutOf } from './timerSection/sectionLayout.js';
import { startOffer } from './timerSection/startOffer.js';
import type { SectionRoom } from './timerSection/timerSectionElement.js';
import {
    TIMER_FINISH_FOCUS_ID,
    TIMER_SECTION_FOCUS_ID,
    TIMER_TRAY_HEADING_FOCUS_ID,
    TIMER_START_FOCUS_ID,
} from './timerSection/timerFocusIds.js';
import { timerSectionMessages } from './timerSection/timerSectionMessages.js';
import { useTimerSection, type TimerSectionModel, type TimerSectionInput } from './timerSection/useTimerSection.js';
import { useCookingFocus } from './useCookingFocus.js';
import { useFinishQuestion } from './useFinishQuestion.js';
import type { CookingSessionScreenModel } from './useCookingSessionScreen.js';

/** The step on screen, as the section starts a timer from it. */
function stepOf(recipe: Pick<CookingRecipe, 'steps'>, stepIndex: number): TimerSectionInput['step'] {
    const step = cookingStepsOf(recipe.steps)[stepIndex];

    return {
        stepIndex,
        lines: step?.lines ?? [],
        timerSeconds: recipe.steps.find(({ stepNumber }) => stepNumber === step?.stepNumber)?.timerSeconds,
        stepDigest: stepDigestsOf(recipe.steps)[stepIndex] ?? '',
    };
}

/** What the screen draws and does around the timer section. */
export interface CookingSectionScreen {
    /** The store the screen provides to the controls. */
    readonly focusStore: FocusRequestStore;
    readonly section: TimerSectionModel;
    /** The room the section is drawn in, with the Finish question where it stands. */
    readonly space: SectionRoom;
    /** The layout of the open section, or `undefined` while it is closed. */
    readonly layout: ReturnType<typeof sectionLayoutOf> | undefined;
    /** Whether this step's offered timer is started or done. */
    readonly started: boolean;
    /** Back and the step forward: they close the section, and Finish asks first. */
    readonly actions: CookingDockActionsProps;
    /** Done's two buttons, once every step is done: they close the section too. */
    readonly doneActions: CookingDockActionsProps | undefined;
    /** The Finish question, while it stands in the place of the buttons. */
    readonly question: FinishChoiceProps | undefined;
    /** The keys' and the swipe's moves: they close the section. */
    readonly goForward: () => void;
    readonly goBack: () => void;
    /** Where the focus goes once no timer is left to hold it. */
    readonly focusAfterGone: () => void;
    readonly placeLostFocus: (lost: string | null) => void;
}

/**
 * Wire the timer section into a session screen.
 *
 * @param recipe - The recipe being cooked.
 * @param model - The session screen's model.
 * @returns The section, its layout and the screen's actions around it.
 * @sideEffect Creates the focus-request store once, asks for focus, and finishes the session when the Finish question
 *   has no timer left.
 */
export function useCookingSectionScreen(recipe: CookingRecipe, model: CookingSessionScreenModel): CookingSectionScreen {
    const copy = useMessages(cookingMessages);
    const sectionCopy = useMessages(timerSectionMessages);
    const locale = useLocale();
    // The locale the copy is read in, so a quoted step and the words around it are one language.
    const routeLocale = useRouteLocale();
    const room = useCookingRoom();
    const press = usePressWord();
    const timers = useTimerStore();
    const [focusStore] = useState(createFocusRequestStore);
    const finished = model.done !== null;
    const step = stepOf(recipe, model.session.place.position - 1);

    const focusAfterGone = (): void => {
        // The question stands where the buttons were.
        if (question !== undefined) {
            focusStore.request(TIMER_FINISH_FOCUS_ID);

            return;
        }

        if (finished) {
            focusStore.request(COOKING_DONE_TITLE_FOCUS_ID);

            return;
        }

        // The offer of the list as it is now, which the render that holds this press has not seen.
        const offer = startOffer({
            recipeId: recipe.id,
            ...step,
            timers: timers.getSnapshot().timers,
            refused: false,
            copy: sectionCopy,
            duration: copy.duration,
        });

        focusStore.request(offer.kind === 'start' ? TIMER_START_FOCUS_ID : COOKING_FORWARD_FOCUS_ID);
    };

    const section = useTimerSection({
        recipeId: recipe.id,
        recipeOf: (id) => (id === recipe.id ? recipe : undefined),
        language: quoteLanguageOf(cookingMessages, routeLocale),
        locale,
        press,
        room,
        focus: focusStore,
        focusAfterGone,
        step,
    });

    /** Where the focus goes when the control that held it left the page with no press. */
    const placeLostFocus = (lost: string | null): void => {
        // A move to a step or to the end has chosen its own place, and the store keeps only the latest request.
        if (focusStore.isPending(COOKING_STEP_FOCUS_ID) || focusStore.isPending(COOKING_DONE_TITLE_FOCUS_ID)) {
            return;
        }

        // The same button again: another one under a held Enter would do what nobody pressed.
        if (lost === COOKING_FORWARD_FOCUS_ID && question === undefined) {
            focusStore.request(COOKING_FORWARD_FOCUS_ID);
        } else if (question !== undefined) {
            focusStore.request(TIMER_FINISH_FOCUS_ID);
        } else if (section.view.kind === 'open') {
            focusStore.request(TIMER_TRAY_HEADING_FOCUS_ID);
        } else if (section.view.kind === 'closed') {
            focusStore.request(TIMER_SECTION_FOCUS_ID);
        } else {
            focusAfterGone();
        }
    };

    const held = section.view.kind === 'open' && section.view.rows.some((row) => row.kind === 'cancelled');
    useCookingFocus(focusStore, { finished, moves: model.moves, keepFocus: held });

    const goForward = (): void => {
        section.closeQuietly();
        model.goForward();
    };

    const goBack = (): void => {
        section.closeQuietly();
        model.goBack();
    };

    const { question, primary } = useFinishQuestion({ model, section, focus: focusStore });

    const closing = (action: CookingDockActionsProps['quiet']) => ({
        ...action,
        onPress: () => {
            section.closeQuietly();
            action.onPress();
        },
    });
    const actions: CookingDockActionsProps = { quiet: closing(model.actions.quiet), primary };
    const doneActions: CookingDockActionsProps | undefined =
        model.done === null
            ? undefined
            : {
                  ...model.done.actions,
                  quiet: closing(model.done.actions.quiet),
                  primary: closing(model.done.actions.primary),
              };

    const space: SectionRoom =
        question === undefined
            ? { room }
            : {
                  room,
                  question: {
                      words: question.words,
                      stop: question.stop.label,
                      keep: question.keep.label,
                      back: question.back.label,
                  },
              };
    const layout =
        section.view.kind === 'open'
            ? sectionLayoutOf(section.view.rows, section.copy, room, space.question)
            : undefined;

    return {
        focusStore,
        section,
        space,
        layout,
        started: section.offer.kind === 'started' || section.offer.kind === 'done',
        actions,
        doneActions,
        question,
        goForward,
        goBack,
        focusAfterGone,
        placeLostFocus,
    };
}
