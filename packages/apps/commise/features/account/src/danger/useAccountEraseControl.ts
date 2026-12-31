/**
 * @module @commise/features-account/danger/useAccountEraseControl — the erase row's surface state, once for both apps:
 * whether the dialog is open, and how often the page has to say that the sign-out failed.
 *
 * Both come from this cook's erasure attempts, so they hold also when the dialog that pressed is gone. When a sign-out
 * fails the dialog is closed (on web it would hold the focus away from the message) and the surface shows its message
 * and the sign-out. The copy is `erase.signOutFailed`, not the dialog's error line: the erasure was accepted, so
 * inviting a new try would be untrue.
 *
 * @pattern State — closed and open as one headless hook over the attempts
 */
import { useState } from 'react';

import { useErasureAttempts } from '../useErasureAttempts.js';
import { erasureClosingsOf } from './erasureProgress.js';

/** The erase row's surface state and its transitions. */
export interface AccountEraseControl {
    /** Whether the erasure dialog is shown. */
    readonly open: boolean;
    /** Zero while the sign-out never failed. It grows with each failure after that, so the message is said again. */
    readonly exitFailures: number;
    readonly openDialog: () => void;
    readonly closeDialog: () => void;
}

/**
 * The state belongs to one cook: a change of cook closes the dialog. Mount it anew per cook, as `useErasureAttempts`
 * asks.
 *
 * @param cook - The signed-in cook, or `undefined` when nobody is signed in.
 * @returns The erase row's state and transitions.
 */
export function useAccountEraseControl(cook: string | undefined): AccountEraseControl {
    const [seen, setSeen] = useState(cook);
    // The count of closings at the opening: the next one closes the dialog, without an effect.
    const [openedAt, setOpenedAt] = useState<number>();
    // With nobody signed in there is no attempt under this key.
    const exitFailures = erasureClosingsOf(useErasureAttempts(cook ?? ''));

    // Adjusted during render (React's "store information from previous renders" pattern), so no effect draws the last
    // cook's dialog first.
    if (cook !== seen) {
        setSeen(cook);
        setOpenedAt(undefined);
    }

    return {
        open: openedAt === exitFailures,
        exitFailures,
        openDialog: () => {
            setOpenedAt(exitFailures);
        },
        closeDialog: () => {
            setOpenedAt(undefined);
        },
    };
}
