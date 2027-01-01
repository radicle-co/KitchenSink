'use client';

/**
 * @module useLostFocus — web: a control of the page had the focus and left the page with no press: a row or the bar
 * that changes its kind, another tab's cancel, or a resize that builds another dock. The phone has no such hook: it
 * has no other tab, and nothing there can read where a screen reader stands.
 *
 * @pattern Observer — an effect after each commit over the control that holds the focus
 */
import { useEffect, useEffectEvent, useState, type FocusEvent, type MouseEvent } from 'react';

/** What the page's root listens with. */
export interface LostFocusHandlers {
    readonly onFocus: () => void;
    readonly onBlur: (event: FocusEvent) => void;
    readonly onClickCapture: (event: MouseEvent) => void;
}

/** The control that holds the focus. It is not drawn, so it is no render state, and it outlives the node. */
const createClaim = () => {
    let held: { readonly id: string | null } | undefined;

    return {
        hold: (id: string | null): void => {
            held = { id };
        },
        release: (): void => {
            held = undefined;
        },
        /** The claim, given once. */
        take: (): { readonly id: string | null } | undefined => {
            const taken = held;
            held = undefined;

            return taken;
        },
    };
};

/**
 * @param focusedId - The focus id of the control that holds the focus, or `null`.
 * @param place - Asks for the place the focus goes to, given the id of the control that left. Returns that id.
 * @returns The handlers of the page's root.
 * @sideEffect Reads the focused element after each commit, and asks for focus only when a control left it empty.
 */
export function useLostFocus(
    focusedId: () => string | null,
    place: (lost: string | null) => string | undefined,
): LostFocusHandlers {
    const [claim] = useState(createClaim);
    const goOn = useEffectEvent((): void => {
        if (document.activeElement !== null && document.activeElement !== document.body) {
            return;
        }

        const lost = claim.take();

        if (lost === undefined) {
            return;
        }

        const asked = place(lost.id);

        // A window that is not active gets no focus event, so the claim on the new place is made here.
        if (asked !== undefined && !document.hasFocus()) {
            claim.hold(asked);
        }
    });

    useEffect(() => {
        goOn();
    });

    return {
        onFocus: () => {
            claim.hold(focusedId());
        },
        onBlur: (event) => {
            // Another window takes the focus and the element stays the active one: it still holds its place.
            // React sends no blur for a node that a commit removes, so that claim stays.
            if (document.activeElement !== event.target) {
                claim.release();
            }
        },
        // Safari and VoiceOver press without moving the focus. A press elsewhere is the cook's newer intent, so the
        // control that still holds the focus claims no place when that press removes it.
        onClickCapture: (event) => {
            if (event.target instanceof Node && !document.activeElement?.contains(event.target)) {
                claim.release();
            }
        },
    };
}
