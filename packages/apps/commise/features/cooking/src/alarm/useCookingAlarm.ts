'use client';

/**
 * @module useCookingAlarm — the alarm of cooking mode: which ringing timer the dialog shows, the words it says, and
 * what each of its controls does. It is the one caller of the sound driver, and it hands the driver `ringing` exactly
 * when it returns an alarm for the screen to render, so a sound never plays without the Stop dialog (designer D101).
 *
 * @pattern Mediator — the timer store, the sound, the focus store and the copy meet here, so no render leaf knows any
 *     of them
 * @pattern Specification — `alarmQueue` already says which timers ring and in what order; no second "is ringing" exists
 */
import { useMessages, useRouteLocale } from '@commise/i18n/react';
import type { FocusRequestStore } from '@commise/ui/focus-request';
import { useState } from 'react';

import { ALARM_FOCUS_ID, COOKING_SHEET_TITLE_FOCUS_ID, timerPrimaryFocusId } from '../cookingFocusIds.js';
import type { CookingRecipe } from '../cookingViewProps.js';
import { cookingMessages } from '../messages.js';
import { useAlarmSound } from '../timer/alarmSound.js';
import { useCookingTimers } from '../timer/useCookingTimers.js';
import { useSecondTick } from '../timer/useSecondTick.js';
import { useTimerStore } from '../timer/useTimerStore.js';
import { alarmCloseFocusTarget } from './alarmCloseFocus.js';
import { alarmView, spokenLine } from './alarmView.js';
import type { CookingAlarmProps } from './cookingAlarmProps.js';
import { quoteLanguageOf } from './quoteLanguage.js';
import { useAlarmSoundDriver } from './useAlarmSoundDriver.js';
import { TIMER_SECTION_FOCUS_ID } from '../timerSection/timerFocusIds.js';

const MINUTE_MS = 60_000;

/** What the alarm needs from the screen. */
export interface CookingAlarmInput {
    /** The page draws the alarm's Stop. While it does not (the loading frame), nothing rings (D101). */
    readonly shown: boolean;
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'>;
    /** Whether a sheet (Ingredients) is open under the alarm: focus then stays with it, never the dock behind it. */
    readonly sheetOpen: boolean;
    /** Whether the timer section is open: only then has a timer a row of its own to take the focus. */
    readonly sectionOpen: boolean;
    /** The screen's focus store. */
    readonly focus: Pick<FocusRequestStore, 'request'>;
    /** The screen's rule for where focus goes once a timer's row is gone. */
    readonly focusAfterGone: () => void;
}

/**
 * The alarm for the first ringing timer.
 *
 * @param input - The open recipe, whether a sheet is open, the focus store and the screen's after-row-gone rule.
 * @returns What the alarm dialog draws and does, or `undefined` when no timer rings.
 * @sideEffect Starts and stops the alarm sound with the dialog, sends timer commands, and asks for focus.
 */
export function useCookingAlarm({
    shown,
    recipe,
    sheetOpen,
    sectionOpen,
    focus,
    focusAfterGone,
}: CookingAlarmInput): CookingAlarmProps | undefined {
    const copy = useMessages(cookingMessages);
    // The locale `useMessages` reads the copy in, so the quote and the words around it are one language.
    const locale = useRouteLocale();
    const store = useTimerStore();
    const sound = useAlarmSound();
    const { alarmQueue, command } = useCookingTimers();
    const head = shown ? alarmQueue.at(0) : undefined;
    const nowMs = useSecondTick(head !== undefined);

    const ringKey = head === undefined ? undefined : `${head.id}:${String(head.run)}`;

    useAlarmSoundDriver(ringKey);

    // How many rings this dialog has moved on to. It starts at 0 whenever no timer rang just before, so the first ring is
    // left to the dialog's own name and every next one, while the dialog stays up, is said again.
    const [rings, setRings] = useState<{ readonly key: string | undefined; readonly moved: number }>({
        key: undefined,
        moved: 0,
    });

    if (rings.key !== ringKey) {
        setRings({ key: ringKey, moved: ringKey === undefined || rings.key === undefined ? 0 : rings.moved + 1 });
    }

    if (head === undefined) {
        return undefined;
    }

    const { id, run } = head;

    // The press stops the ring first: the port makes `prime` a no-op while ringing, and the driver's own stop runs only
    // after the commit. The driver's later stop is then a no-op.
    const addTime = (addMs: number) => () => {
        sound.stop();
        sound.prime();
        command({ kind: 'addTime', id, run, addMs });
    };

    const language = quoteLanguageOf(cookingMessages, locale);
    const view = alarmView({ timer: head, recipe, nowMs, copy, language });
    const moved = rings.key === ringKey ? rings.moved : 0;

    return {
        ...view,
        groupLabel: spokenLine([view.headline, view.overline, view.body, view.rangeNote]),
        announcement: moved === 0 ? '' : spokenLine([view.headline, view.overline, view.body]),
        occurrence: moved,
        onStop: () => {
            command({ kind: 'stop', id, run });
        },
        onAddFive: addTime(5 * MINUTE_MS),
        onAddTen: addTime(10 * MINUTE_MS),
        onShown: () => {
            focus.request(ALARM_FOCUS_ID);
        },
        onFocusLost: () => {
            // Read live: the closure above is from the render before the press.
            const target = alarmCloseFocusTarget({
                timerPresent: store.getSnapshot().timers.some((timer) => timer.id === id),
                sheetOpen,
            });

            if (target === 'sheetTitle') {
                focus.request(COOKING_SHEET_TITLE_FOCUS_ID);
            } else if (target === 'timerPause') {
                focus.request(sectionOpen ? timerPrimaryFocusId(id) : TIMER_SECTION_FOCUS_ID);
            } else {
                focusAfterGone();
            }
        },
    };
}
