'use client';

/**
 * @module screenEnvironment/useMediaQuery (web) — whether the browser answers a media query, followed live. The server
 * render and the hydration pass read `false`.
 *
 * @pattern Observer, through `useSyncExternalStore` subscribed to the browser's media query list
 */
import { useCallback, useSyncExternalStore } from 'react';

/** @returns The media query list, or `undefined` where there is no `matchMedia` (a server render, an embedded view). */
function listOf(query: string): MediaQueryList | undefined {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(query)
        : undefined;
}

/** @returns What the server and hydration read. */
const serverSnapshot = (): boolean => false;

/**
 * @param query - A CSS media query.
 * @returns Whether it matches now.
 * @sideEffect Subscribes to the browser's media query.
 */
export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback(
        (listener: () => void) => {
            const list = listOf(query);

            list?.addEventListener('change', listener);

            return () => list?.removeEventListener('change', listener);
        },
        [query],
    );

    return useSyncExternalStore(subscribe, () => listOf(query)?.matches === true, serverSnapshot);
}
