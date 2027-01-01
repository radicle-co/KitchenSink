/**
 * @module page/useStepFocus (native) — makes the step's words the place the screen reader goes after a move.
 *
 * @pattern Adapter over the screen-reader focus API — a focus request from the screen's store moves the cursor
 */
import { useFocusTarget } from '@commise/ui/focus-request';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { useRef, type RefObject } from 'react';
import type { View } from 'react-native';

import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';

/**
 * The ref of the node that takes the screen reader. `active` is false on a line that is not the current one.
 *
 * @param active - Whether these words answer the request.
 * @returns The ref to put on the node.
 * @sideEffect Moves the screen reader when the screen asks for it.
 */
export function useStepFocus(active: boolean): RefObject<View | null> {
    const node = useRef<View>(null);

    // Native reports no keyboard focus for a screen-reader move, so `take` says false.
    useFocusTarget(active ? COOKING_STEP_FOCUS_ID : undefined, () => {
        moveScreenReaderFocus(node.current);

        return false;
    });

    return node;
}
