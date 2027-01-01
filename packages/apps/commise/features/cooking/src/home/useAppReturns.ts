'use client';

/**
 * @module useAppReturns — how often the app came back into view, for Home's visit count.
 *
 * @pattern Adapter — TanStack's `focusManager`, which each platform already drives, to a count
 */
import { focusManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/**
 * How many times the app came back into view while the caller was mounted.
 *
 * @sideEffect Listens to the app's focus.
 */
export function useAppReturns(): number {
    const [returns, setReturns] = useState(0);

    // A subscription to a store outside React, whose changes are counted, not read.
    useEffect(
        () =>
            focusManager.subscribe((focused) => {
                if (focused) {
                    setReturns((last) => last + 1);
                }
            }),
        [],
    );

    return returns;
}
