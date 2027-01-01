import { KeptSessionContext, type KeptSessionStore } from '@commise/features-recipes/session';
import { BackInterceptProvider } from '@commise/ui/back-intercept';
import { SnackbarHost } from '@commise/ui/snackbar';
import { useState, type FC, type ReactNode } from 'react';

import { makeKeptStore } from './makeKeptStore.js';

import { TimerStoreContext } from '../timer/timerContext.js';
import { createTimerStore, type TimerStore } from '../timer/timerStore.js';

/** What a cooking screen test mounts the screen in: the app's own providers around it. */
export interface CookingWrapper {
    /** The timer store the screen reads, for a test that starts a timer. */
    readonly store: TimerStore;
    /** The wrapper to pass to `render`. */
    readonly Wrapper: FC<{ readonly children: ReactNode }>;
}

/** Hardware Back that no screen took: the navigator would handle it, and these tests have none. */
const unhandled = (): boolean => false;

/**
 * The providers the native cooking screen needs above it, as the app mounts them: the kept session, the session's timer
 * store, the one snackbar host and the hardware-back seam. A test names the store only when it starts a timer.
 *
 * @param store - The timer store the screen reads. A new, empty one by default.
 * @param keptStore - A kept store that the test also writes to from outside the screen. A new one per mount by default.
 * @returns The store and the wrapper that provides it. Pure.
 */
export function makeCookingWrapper(
    store: TimerStore = createTimerStore(),
    keptStore?: KeptSessionStore,
): CookingWrapper {
    // A store per mount: one shared by every render of a test file would hand the next test this one's kept step.
    const Wrapper: CookingWrapper['Wrapper'] = ({ children }) => {
        const [kept] = useState(() => {
            if (keptStore !== undefined) {
                return keptStore;
            }

            const { kept: store } = makeKeptStore();
            void store.scope('user_test');

            return store;
        });

        return (
            <KeptSessionContext value={kept}>
                <TimerStoreContext value={store}>
                    <SnackbarHost>
                        <BackInterceptProvider onUnhandled={unhandled}>{children}</BackInterceptProvider>
                    </SnackbarHost>
                </TimerStoreContext>
            </KeptSessionContext>
        );
    };

    return { store, Wrapper };
}
