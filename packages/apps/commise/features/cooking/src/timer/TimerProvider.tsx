'use client';

/**
 * @module TimerProvider — makes the session's one timer store and ends it with the cook (S3a.U3, ADR-0094), and holds
 * the screen on, on every page, while a timer counts down. A ringing timer holds it only in cooking mode (the screen's
 * own hold): no other page can stop the alarm yet.
 *
 * Mounted once, high in the app (web `RecipeProviders`, mobile `RecipeServiceGate`), fed Clerk's raw `userId`, so a
 * timer outlives every screen and every route and ends only with the cook who started it: a change from a cook to
 * nobody or to another cook clears it, and Clerk's loading `undefined` changes nothing.
 *
 * It renders only its children. What it constructs is the point: the store, its connection to the clock and the app
 * focus, the rule that ends it, and the screen-on hold (its own, beside the cooking screen's). The alarm sound is built
 * by the app root and handed down, so the one instance the cook's tap primes is the one that rings, across every exit
 * from and return to cooking mode.
 *
 * @pattern Composition root (Facade) over the timer store, which a hook reads through context
 * @pattern Observer — the store is read with `useSyncExternalStore`, here for the screen-on hold and in `useCookingTimers`
 */
import type { KeptSessionStore } from '@commise/features-recipes/session';
import { useKeepAwake } from '@commise/ui/keep-awake';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactElement, ReactNode } from 'react';

import { CookingHintContext } from '../timerSection/hintContext.js';
import type { CookingHintRecord } from '../timerSection/hintRecord.js';
import { AlarmSoundContext, type AlarmSound } from './alarmSound.js';
import { TimerStoreContext } from './timerContext.js';
import { createTimerStore } from './timerStore.js';

/** What the provider is given. */
export interface TimerProviderProps {
    /** Clerk's `userId`: a cook, `null` when signed out, `undefined` while it loads. */
    readonly subject: string | null | undefined;
    /** The device's kept session store: the record every timer change is written through to. */
    readonly kept: KeptSessionStore;
    /**
     * The session's one alarm sound, built by the app root. Required, with no silent default, so a root that forgets
     * it fails to compile instead of shipping an alarm that makes no sound.
     */
    readonly sound: AlarmSound;
    /** The device's record of the first timer's hint, built by the app root. Required, as the sound is. */
    readonly hint: CookingHintRecord;
    readonly children: ReactNode;
}

/**
 * Provide the timer store to the subtree. It constructs the store and decides when it ends, and draws
 * only its children.
 *
 * @param props - The cook, the kept store, the alarm sound, the hint record and the subtree.
 * @returns The subtree under the store.
 * @sideEffect Connects the store to the clock and the app focus while mounted, tells it who is signed in, and holds
 * and releases a screen-on lock.
 * @componentKind orchestration
 */
export function TimerProvider({ subject, kept, sound, hint, children }: TimerProviderProps): ReactElement {
    const [store] = useState(() => createTimerStore(undefined, kept));

    useEffect(() => store.connect(), [store]);
    useEffect(() => {
        store.observeCook(subject);
    }, [store, subject]);
    // A boolean snapshot, so the provider renders again only when the hold turns on or off. The server holds nothing.
    useKeepAwake(
        useSyncExternalStore(
            store.subscribe,
            () => store.getSnapshot().timers.some((timer) => timer.kind === 'running'),
            () => false,
        ),
    );

    return (
        <TimerStoreContext value={store}>
            <AlarmSoundContext value={sound}>
                <CookingHintContext value={hint}>{children}</CookingHintContext>
            </AlarmSoundContext>
        </TimerStoreContext>
    );
}
