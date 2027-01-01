'use client';

/**
 * @module useAlarmSoundOfCook — the web's alarm sound for the signed-in cook: the audio element behind the lock that
 * lets one open tab play it (KTD9a).
 */
import { createAlarmSound, createOneTabAlarmSound, watchBrowserPage } from '@commise/features-cooking/web';
import { keptAlarmLockName } from '@commise/features-recipes/session';
import { useState } from 'react';

import { withBasePath } from '@/lib/basePath';
import { reportErrorToSentry } from '@/lib/sentryErrorReporter';

/** One watcher for the page's life, so that building a sound during a render adds no listener. */
const readPage = watchBrowserPage();

/** The sound of one cook, with the cook it was built for. */
const soundFor = (subject: string | null | undefined) => ({
    subject,
    sound: createOneTabAlarmSound({
        soundOf: (onFailure, onRefused) =>
            createAlarmSound(withBasePath('/sounds/cookingAlarm.wav'), onFailure, onRefused),
        onFailure: reportErrorToSentry,
        // Its own check, not `browserLocks()`: a steal and a signal need the browser's whole `LockManager`.
        locks: typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : undefined,
        lockName: keptAlarmLockName(subject ?? ''),
        page: readPage,
    }),
});

/**
 * The cook's alarm sound, the same instance for as long as the cook is, so the one a tap primes is the one that rings.
 *
 * @param subject - Clerk's `userId`.
 * @returns The sound.
 */
export function useAlarmSoundOfCook(subject: string | null | undefined) {
    const [held, setHeld] = useState(() => soundFor(subject));

    if (held.subject !== subject) {
        // Reset on a new cook while rendering, as React documents it: no effect and no memo to lose.
        const next = soundFor(subject);

        setHeld(next);

        return next.sound;
    }

    return held.sound;
}
