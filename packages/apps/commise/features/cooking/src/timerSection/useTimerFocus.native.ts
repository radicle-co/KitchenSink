/**
 * @module useTimerFocus.native — the screen-reader cursor of a node of the timer section.
 *
 * @pattern Observer — the node answers the screen's focus-request store; the ref is the native node the move needs
 */
import { useFocusTarget, type FocusTargetHandlers } from '@commise/ui/focus-request';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { useRef, type RefObject } from 'react';
import type { View } from 'react-native';

/**
 * The ref and handlers of a node of the timer section.
 *
 *
 * @param focusId - The id the node answers to.
 * @returns What the node takes.
 * @sideEffect Moves the screen reader when the screen asks for it.
 */
export function useTimerFocus<Node extends View = View>(
    focusId: string,
): FocusTargetHandlers & { readonly ref: RefObject<Node | null> } {
    const ref = useRef<Node>(null);
    // Native reports no keyboard focus for a screen-reader move, so `take` says false.
    const handlers = useFocusTarget(focusId, () => {
        moveScreenReaderFocus(ref.current);

        return false;
    });

    return { ref, ...handlers };
}
