/**
 * @module useBarButton.native — the screen-reader cursor of the closed section's button.
 *
 * @pattern Observer — the button answers the screen's focus-request store; the ref is the native node the move needs
 */
import { useFocusTarget, type FocusTargetHandlers } from '@commise/ui/focus-request';
import { moveScreenReaderFocus } from '@commise/ui/screen-reader-focus';
import { useRef, type RefObject } from 'react';
import type { View } from 'react-native';

import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';

/**
 * The ref and handlers of the closed section's button.
 *
 * @returns What the button takes.
 * @sideEffect Moves the screen reader when the screen asks for it.
 */
export function useBarButton(): FocusTargetHandlers & { readonly ref: RefObject<View | null> } {
    const ref = useRef<View>(null);
    // Native reports no keyboard focus for a screen-reader move, so `take` says false.
    const handlers = useFocusTarget(TIMER_SECTION_FOCUS_ID, () => {
        moveScreenReaderFocus(ref.current);

        return false;
    });

    return { ref, ...handlers };
}
