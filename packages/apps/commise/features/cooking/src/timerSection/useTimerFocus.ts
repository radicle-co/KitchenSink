/**
 * @module useTimerFocus — the focus of a node of the timer section on web.
 *
 * @pattern Observer — the node answers the screen's focus-request store
 */
import { useFocusTarget, type FocusTargetHandlers } from '@commise/ui/focus-request';

/**
 * The id and handlers of a node of the timer section.
 *
 * @param focusId - The id the node answers to.
 * @returns What the node takes.
 * @sideEffect Takes focus when the screen asks for it.
 */
export function useTimerFocus(focusId: string): FocusTargetHandlers & { readonly id: string } {
    const handlers = useFocusTarget(focusId, () => {
        const node = document.getElementById(focusId);

        node?.focus();

        return node !== null && document.activeElement === node;
    });

    return { id: focusId, ...handlers };
}
