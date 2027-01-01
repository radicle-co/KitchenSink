'use client';

/**
 * @module useFinishQuestion — the question Finish asks while a timer of this recipe runs (R31), and the forward control
 * that asks it.
 *
 * @pattern State — the screen is asked or not; the timers alone close the question
 */
import type { FocusRequestStore } from '@commise/ui/focus-request';
import { useEffect, useEffectEvent, useState } from 'react';

import { COOKING_FORWARD_FOCUS_ID } from './cookingFocusIds.js';
import type { CookingDockActionsProps } from './page/dockProps.js';
import type { FinishQuestionProps } from './timerSection/sectionProps.js';
import { TIMER_FINISH_FOCUS_ID } from './timerSection/timerFocusIds.js';
import type { TimerSectionModel } from './timerSection/useTimerSection.js';
import type { CookingSessionScreenModel } from './useCookingSessionScreen.js';

interface FinishQuestionInput {
    readonly model: CookingSessionScreenModel;
    readonly section: TimerSectionModel;
    readonly focus: Pick<FocusRequestStore, 'request'>;
}

/**
 * The question of one screen.
 *
 * @param input - The session, its timer section and the focus command.
 * @returns The question while it stands, and the step-forward control.
 * @sideEffect Finishes the session when the question has no timer left.
 */
export function useFinishQuestion({ model, section, focus }: FinishQuestionInput): {
    readonly question: FinishQuestionProps | undefined;
    readonly primary: CookingDockActionsProps['primary'];
} {
    const [asked, setAsked] = useState(false);
    const last = !model.hasNext && model.done === null;

    // The question belongs to the last step: a move or Done puts it away.
    if (asked && !last) {
        setAsked(false);
    }

    const finish = asked && last ? section.finish : undefined;
    // The question follows the timers: with none left it closes, and the end screen opens.
    const emptied = asked && last && section.finish === undefined;
    const openEnd = useEffectEvent((): void => {
        model.session.next();
    });
    useEffect(() => {
        if (emptied) {
            openEnd();
        }
    }, [emptied]);

    /** An answer that leaves the step: the open section goes first, so no Undo outlives the control that had focus. */
    const answer = (then: () => void) => (): void => {
        section.closeQuietly();
        then();
    };

    const question: FinishQuestionProps | undefined =
        finish === undefined
            ? undefined
            : {
                  words: finish.words,
                  back: {
                      label: model.actions.quiet.label,
                      onPress: () => {
                          setAsked(false);
                          focus.request(COOKING_FORWARD_FOCUS_ID);
                      },
                  },
                  stop: { label: finish.stop[0], onPress: answer(section.stopAll) },
                  keep: {
                      label: finish.keep[0],
                      onPress: answer(() => {
                          setAsked(false);
                          model.session.next();
                      }),
                  },
              };

    const primary: CookingDockActionsProps['primary'] = {
        ...model.actions.primary,
        onPress: () => {
            section.closeQuietly();

            if (last && section.finish !== undefined) {
                setAsked(true);
                focus.request(TIMER_FINISH_FOCUS_ID);

                return;
            }

            model.actions.primary.onPress();
        },
    };

    return { question, primary };
}
