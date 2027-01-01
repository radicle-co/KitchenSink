/**
 * @module page/useStepFocus — makes the step's words the place the screen puts the focus after a move (web).
 *
 * @pattern Adapter over the DOM focus API — a focus request from the screen's store moves the focus to the words
 */
import { useFocusTarget, type FocusTargetHandlers } from '@commise/ui/focus-request';

import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';

/**
 * The attributes the focused words carry. `active` is false on a line that is not the current one.
 *
 * @param active - Whether these words answer the request.
 * @returns The id and focus handlers.
 * @sideEffect Moves the focus when the screen asks for it.
 */
export function useStepFocus(active: boolean): FocusTargetHandlers & { readonly id: string | undefined } {
    const id = active ? COOKING_STEP_FOCUS_ID : undefined;
    const handlers = useFocusTarget(id, () => {
        const node = document.getElementById(COOKING_STEP_FOCUS_ID);

        node?.focus();

        return node !== null && document.activeElement === node;
    });

    return { id, ...handlers };
}
