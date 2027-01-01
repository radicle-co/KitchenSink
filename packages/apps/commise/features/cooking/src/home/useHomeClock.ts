'use client';

/**
 * @module useHomeClock — Home's clock: one timeout to the next instant a card shows something else (R5), and never longer
 * than a minute, because a device that slept runs a long timeout hours late.
 *
 * @pattern Observer — an external clock that `useSyncExternalStore` reads
 */
import type { KeptDocument } from '@commise/features-recipes/session';
import { useCallback, useState, useSyncExternalStore } from 'react';

import { homeSessionsOf } from './homeSessions.js';
import { nextHomeBoundary } from './nextHomeBoundary.js';

/** The longest one timeout waits, in ms. */
const MAX_WAIT_MS = 60_000;

/** The time of the last reading, and the visit it was read in. */
export interface HomeClockReading {
    readonly nowMs: number;
    readonly visit: number;
}

function createClock(visit: number): { readonly read: () => HomeClockReading; readonly refresh: (of: number) => void } {
    let reading: HomeClockReading = { nowMs: Date.now(), visit };

    return {
        read: () => reading,
        refresh: (of) => {
            reading = { nowMs: Date.now(), visit: of };
        },
    };
}

/**
 * The clock for Home's cards. It reads the time again when the record or the visit changes, and when a card is due to
 * change.
 *
 * @param doc - The kept record, or `undefined` while there is none.
 * @param visit - Counts the visits of Home. A reading carries the visit it was taken in, so an order made for a visit is
 *   made with that visit's time.
 * @returns The last reading.
 * @sideEffect Runs one timeout while a session is open, and clears it on change and unmount.
 */
export function useHomeClock(doc: KeptDocument | undefined, visit: number): HomeClockReading {
    const [clock] = useState(() => createClock(visit));
    const subscribe = useCallback(
        (notify: () => void) => {
            let timeout: ReturnType<typeof setTimeout> | undefined;

            const tick = (): void => {
                clock.refresh(visit);
                notify();

                if (doc === undefined) {
                    return;
                }

                const { nowMs } = clock.read();
                const next = nextHomeBoundary(homeSessionsOf(doc, new Date(nowMs).toISOString()), nowMs);

                if (next !== undefined) {
                    timeout = setTimeout(tick, Math.min(MAX_WAIT_MS, Math.max(0, next - nowMs)));
                }
            };

            tick();

            return () => {
                clearTimeout(timeout);
            };
        },
        [clock, doc, visit],
    );

    return useSyncExternalStore(subscribe, clock.read, clock.read);
}
