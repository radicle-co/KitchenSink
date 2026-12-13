'use client';

/**
 * @module useAlarmSoundDriver — starts the alarm sound while a timer rings and stops it the moment that ends. The caller
 * passes `ringing` true only while a dialog with a Stop control is on screen (designer D101), so no sound plays
 * without one.
 *
 * @pattern Observer — the app's focus events (`focusManager`: web `visibilitychange`, phone `AppState`) replay a ring
 *     the OS paused while the app was away
 */
import { focusManager } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useAlarmSound } from '../timer/alarmSound.js';

/**
 * Sound the alarm while `ringing` holds.
 *
 * @param ringing - Whether a dialog with a Stop control is on screen for a ringing timer.
 * @sideEffect Calls `play` when ringing starts and on each return to the app; calls `stop` when ringing ends, on
 *     unmount and when the sound changes. Stop, +5 min, +10 min, leaving cooking mode and a change of cook all end it
 *     through this one cleanup.
 */
export function useAlarmSoundDriver(ringing: boolean): void {
    const sound = useAlarmSound();

    useEffect(() => {
        if (!ringing) {
            return undefined;
        }

        sound.play();

        const unsubscribe = focusManager.subscribe((focused) => {
            if (focused) {
                sound.play();
            }
        });

        return () => {
            unsubscribe();
            sound.stop();
        };
    }, [ringing, sound]);
}
