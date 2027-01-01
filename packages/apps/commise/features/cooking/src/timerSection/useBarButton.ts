/**
 * @module useBarButton — the focus of the closed section's button on web.
 *
 * @pattern Observer — the button answers the screen's focus-request store; the ref is the DOM node `.focus()` needs
 */
import { useFocusTarget, type FocusTargetHandlers } from '@commise/ui/focus-request';
import { useRef, type RefObject } from 'react';

import { TIMER_SECTION_FOCUS_ID } from './timerFocusIds.js';

/**
 * The ref and handlers of the closed section's button.
 *
 * @returns What the button spreads on its node.
 * @sideEffect Takes focus when the screen asks for it.
 */
export function useBarButton(): FocusTargetHandlers & { readonly ref: RefObject<HTMLButtonElement | null> } {
    const ref = useRef<HTMLButtonElement>(null);
    const handlers = useFocusTarget(TIMER_SECTION_FOCUS_ID, () => {
        ref.current?.focus();

        return document.activeElement === ref.current;
    });

    return { ref, ...handlers };
}
