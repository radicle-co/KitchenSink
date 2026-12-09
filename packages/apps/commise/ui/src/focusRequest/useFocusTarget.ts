'use client';

/**
 * @module @commise/ui/focus-request — a focus target's side of the focus-request store: the ui controls, and a
 * feature's non-control target such as a screen title.
 *
 * The control reads one boolean, "is my id the pending request", and feeds it to the shared `useFocusRequest` with the
 * `take` it already has. The store, not a prop, says when.
 *
 * @pattern Observer — a selector projection of the store, composed with `useFocusRequest`
 */
import { useContext, useEffect, useSyncExternalStore } from 'react';

import { FocusRequestContext } from './focusRequestContext.js';
import { useFocusRequest } from './useFocusRequest.js';

/** The handlers a control puts on its node. */
export interface FocusTargetHandlers {
    readonly onFocus: () => void;
    readonly onBlur: () => void;
}

const NEVER = (): boolean => false;
const NO_SUBSCRIPTION = (): (() => void) => () => undefined;

/**
 * Take focus while this control's id is the pending request, then settle it. Does nothing without an id, and nothing
 * without a provider: a frame that only draws a control (the loading frame's disabled Back and Next) has no screen to
 * ask it.
 *
 * @param focusId - The id this control answers to, if any.
 * @param take - Moves focus: the control's own `.focus()`. Returns whether the control now holds focus on its own node
 *     (web: it is the active element), so the store can name it. Native returns false: it reports keyboard focus only.
 * @returns The focus and blur handlers the control puts on its node, which report to the store where focus is.
 * @sideEffect Subscribes to the store; calls `take` and settles the request.
 */
export function useFocusTarget(focusId: string | undefined, take: () => boolean): FocusTargetHandlers {
    const store = useContext(FocusRequestContext);

    const pending = useSyncExternalStore(
        store?.subscribe ?? NO_SUBSCRIPTION,
        focusId === undefined || store === null ? NEVER : () => store.isPending(focusId),
        NEVER,
    );

    // A node removed from the page may never deliver its blur (and native does not report programmatic moves), so the
    // store would keep naming a control that is gone. The report is cleared here, when the control leaves.
    useEffect(
        () => () => {
            if (focusId !== undefined) {
                store?.reportBlur(focusId);
            }
        },
        [store, focusId],
    );

    // Under StrictMode the effect, its cleanup and the effect run again on mount, and the second `.focus()` lands on a
    // node that already has focus, so no focus event reports it. The report is made here, from what `take` says.
    useFocusRequest(pending, () => {
        const held = take();

        if (focusId !== undefined) {
            store?.settle(focusId);

            if (held) {
                store?.reportFocus(focusId);
            }
        }
    });

    return {
        onFocus: () => {
            if (focusId !== undefined) {
                store?.reportFocus(focusId);
            }
        },
        onBlur: () => {
            if (focusId !== undefined) {
                store?.reportBlur(focusId);
            }
        },
    };
}
