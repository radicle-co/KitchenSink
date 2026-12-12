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
import { useMessages } from '@commise/i18n/react';
import type { FocusRequestStore } from '@commise/ui/focus-request';

import { ALARM_STOP_FOCUS_ID, timerPrimaryFocusId } from '../cookingFocusIds.js';
import type { CookingRecipe } from '../cookingViewProps.js';
import { cookingMessages } from '../messages.js';
import { useAlarmSound } from '../timer/alarmSound.js';
import { useCookingTimers } from '../timer/useCookingTimers.js';
import { useSecondTick } from '../timer/useSecondTick.js';
import { useTimerStore } from '../timer/useTimerStore.js';
import { requestFocusAfterAlarm } from './alarmCloseFocus.js';
import { alarmView } from './alarmView.js';
import type { CookingAlarmProps } from './cookingAlarmProps.js';
import { useAlarmSoundDriver } from './useAlarmSoundDriver.js';

const MINUTE_MS = 60_000;

/** What the alarm needs from the screen. */
export interface CookingAlarmInput {
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'>;
    /** Whether a sheet (Ingredients) is open under the alarm: focus then stays with it, never the dock behind it. */
    readonly sheetOpen: boolean;
    /** The screen's focus store. */
    readonly focus: Pick<FocusRequestStore, 'request'>;
    /** The dock's rule for where focus goes once a timer's row is gone. */
    readonly focusAfterGone: (timerId: string) => void;
}

/**
 * The alarm for the first ringing timer.
 *
 * @param input - The open recipe, whether a sheet is open, the focus store and the dock's after-row-gone rule.
 * @returns What the alarm dialog draws and does, or `undefined` when no timer rings.
 * @sideEffect Starts and stops the alarm sound with the dialog, sends timer commands, and asks for focus.
 */
export function useCookingAlarm({
    recipe,
    sheetOpen,
    focus,
    focusAfterGone,
}: CookingAlarmInput): CookingAlarmProps | undefined {
    const copy = useMessages(cookingMessages);
    const store = useTimerStore();
    const sound = useAlarmSound();
    const { alarmQueue, command } = useCookingTimers();
    const head = alarmQueue.at(0);
    const nowMs = useSecondTick(head !== undefined);

    useAlarmSoundDriver(head === undefined ? undefined : `${head.id}:${head.run}`);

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
        requestFocusAfterAlarm({ outcome: 'extended', timerId: id, sheetOpen, focus, focusAfterGone });
    };

    return {
        ...alarmView({ timer: head, recipe, nowMs, copy }),
        onStop: () => {
            command({ kind: 'stop', id, run });
            requestFocusAfterAlarm({ outcome: 'stopped', timerId: id, sheetOpen, focus, focusAfterGone });
        },
        onAddFive: addTime(5 * MINUTE_MS),
        onAddTen: addTime(10 * MINUTE_MS),
        onShown: () => {
            focus.request(ALARM_STOP_FOCUS_ID);
        },
        onFocusLost: () => {
            if (sheetOpen) {
                return;
            }

            // Read live: the closure above is from the render before the press. A timer still in the list was given
            // more time, so its row's Pause takes focus; a gone one follows the dock's rule.
            if (store.getSnapshot().timers.some((timer) => timer.id === id)) {
                focus.request(timerPrimaryFocusId(id));
            } else {
                focusAfterGone(id);
            }
        },
    };
}
