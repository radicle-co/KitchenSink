/**
 * @module useTimerFocus — the focus of a node of the timer section on web.
 *
 * @pattern Observer — the node answers the screen's focus-request store; the ref is the DOM node `.focus()` needs
 */
import { useFocusTarget, type FocusTargetHandlers } from '@commise/ui/focus-request';
import { useRef, type RefObject } from 'react';

/**
 * The ref and handlers of a node of the timer section.
 *
 *
 * @param focusId - The id the node answers to.
 * @returns What the node takes.
 * @sideEffect Takes focus when the screen asks for it.
 */
export function useTimerFocus<Node extends HTMLElement = HTMLElement>(
    focusId: string,
): FocusTargetHandlers & { readonly ref: RefObject<Node | null> } {
    const ref = useRef<Node>(null);
    const handlers = useFocusTarget(focusId, () => {
        ref.current?.focus();

        return document.activeElement === ref.current;
    });

    return { ref, ...handlers };
}
