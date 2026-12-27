'use client';

/**
 * @module useAlarmSoundDriver — starts the alarm sound for each ring and stops it the moment that ring ends. The caller
 * passes the ring's key only while a dialog with a Stop control is on screen (designer D101), so no sound plays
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
 * @param ring - The ringing timer's identity (`${id}:${run}`) while a dialog with a Stop control is on screen for it,
 *     else `undefined`. A new key is a new ring: the old one stops and the new one plays, so a second timer that rings
 *     as the first is stopped is not silent.
 * @sideEffect Calls `play` when a ring starts and on each return to the app; calls `stop` when a ring ends, on
 *     unmount and when the sound changes. Stop, +5 min, +10 min, leaving cooking mode and a change of cook all end it
 *     through this one cleanup.
 */
export function useAlarmSoundDriver(ring: string | undefined): void {
    const sound = useAlarmSound();

    useEffect(() => {
        if (ring === undefined) {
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
    }, [ring, sound]);
}
