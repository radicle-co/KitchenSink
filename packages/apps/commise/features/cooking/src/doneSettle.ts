'use client';

import { useEffect, useState } from 'react';

/** How long Done ignores a press after it appears, in milliseconds. The ONE place the number is written (S24, D15). */
export const DONE_SETTLE_MS = 400;

/**
 * Whether Done may take a press. The tap that finishes the last step must not also choose "Cook it again" or "Back to
 * the recipe", so Done waits {@link DONE_SETTLE_MS} after it appears. Leaving Done starts the wait too: the second tap of
 * a double tap on "Cook it again" lands where Back to the recipe stands. A screen that opens on a step never waits.
 *
 * @pattern Headless hook — a timer over a flag, the same shape as `useLoadingPhase`
 * @param finished - Whether the cook is on Done. Each change of it starts the wait over.
 * @returns `true` when presses count: at once on a screen that opens on a step, else after the wait.
 * @sideEffect Sets one timer while it waits, and clears it when `finished` changes or the screen goes away.
 */
export function useDoneSettled(finished: boolean): boolean {
    const [wait, setWait] = useState({ finished, settled: !finished });

    // A change starts unsettled on the render that shows it, not after an effect.
    if (wait.finished !== finished) {
        setWait({ finished, settled: false });
    }

    useEffect(() => {
        if (wait.settled) {
            return undefined;
        }

        const timer = setTimeout(() => {
            setWait({ finished: wait.finished, settled: true });
        }, DONE_SETTLE_MS);

        return () => clearTimeout(timer);
    }, [wait.finished, wait.settled]);

    return wait.settled;
}
