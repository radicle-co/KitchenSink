'use client';

/**
 * @module useFocusAfterEmptied — web: the open section closed because another tab ended its last row, with no press
 * here. A one-row dock then mounts its buttons anew, so the focus can fall to the body. The phone has no other tab, and
 * nothing there can read where a screen reader stands, so it has no such hook.
 *
 * @pattern Observer — an effect on the section's count of such closes
 */
import { useEffect, useEffectEvent } from 'react';

/**
 * @param emptied - How many times the section closed with no row left.
 * @param focusAfterGone - The screen's rule for the place after the last timer.
 * @sideEffect Reads the focused element, and asks for focus only when no element holds it.
 */
export function useFocusAfterEmptied(emptied: number, focusAfterGone: () => void): void {
    const place = useEffectEvent(focusAfterGone);

    useEffect(() => {
        if (emptied > 0 && (document.activeElement === null || document.activeElement === document.body)) {
            place();
        }
    }, [emptied]);
}
