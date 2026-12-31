'use client';

/**
 * @module useAlarmSoundOfCook — the web's alarm sound for the signed-in cook: the audio element behind the lock that
 * lets one open tab play it (KTD9a).
 */
import { createAlarmSound, createOneTabAlarmSound } from '@commise/features-cooking/web';
import { useMemo } from 'react';

import { withBasePath } from '@/lib/basePath';
import { reportErrorToSentry } from '@/lib/sentryErrorReporter';

/**
 * The cook's alarm sound, the same instance for as long as the cook is, so the one a tap primes is the one that rings.
 *
 * @param subject - Clerk's `userId`.
 * @returns The sound.
 */
export function useAlarmSoundOfCook(subject: string | null | undefined) {
    return useMemo(
        () =>
            createOneTabAlarmSound({
                soundOf: (onFailure, onRefused) =>
                    createAlarmSound(withBasePath('/sounds/cookingAlarm.wav'), onFailure, onRefused),
                onFailure: reportErrorToSentry,
                // Its own check, not `browserLocks()`: a steal and a signal need the browser's whole `LockManager`.
                locks: typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : undefined,
                lockName: `cook.v2.alarm.${subject ?? ''}`,
            }),
        [subject],
    );
}
