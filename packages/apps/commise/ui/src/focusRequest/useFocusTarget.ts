'use client';

/**
 * @module @commise/ui/focus-request — a control's side of the focus-request store (ui-internal).
 *
 * The control reads one boolean, "is my id the pending request", and feeds it to the shared `useFocusRequest` with the
 * `take` it already has. The store, not a prop, says when.
 *
 * @pattern Observer — a selector projection of the store, composed with `useFocusRequest`
 */
import { useContext, useSyncExternalStore } from 'react';

import { FocusRequestContext, FocusRequestProviderMissingError } from './focusRequestContext.js';
import { useFocusRequest } from './useFocusRequest.js';

const NEVER = (): boolean => false;
const NO_SUBSCRIPTION = (): (() => void) => () => undefined;

/**
 * Take focus while this control's id is the pending request, then settle it. Does nothing without an id.
 *
 * @param focusId - The id this control answers to, if any.
 * @param take - Moves focus: the control's own `.focus()`.
 * @throws FocusRequestProviderMissingError - When `focusId` is set and no provider is above.
 * @sideEffect Subscribes to the store; calls `take` and settles the request.
 */
export function useFocusTarget(focusId: string | undefined, take: () => void): void {
    const store = useContext(FocusRequestContext);

    if (focusId !== undefined && store === null) {
        throw new FocusRequestProviderMissingError();
    }

    const pending = useSyncExternalStore(
        store?.subscribe ?? NO_SUBSCRIPTION,
        focusId === undefined || store === null ? NEVER : () => store.isPending(focusId),
        NEVER,
    );

    useFocusRequest(pending, take, () => {
        if (focusId !== undefined) {
            store?.settle(focusId);
        }
    });
}
