'use client';

/**
 * @module room/usePressWord — the web word for a press: "click" where the primary pointer is a mouse. It chooses words
 * only, never a layout.
 *
 * @pattern Observer, through `useSyncExternalStore` subscribed to the browser's media query list
 */
import { useSyncExternalStore } from 'react';

/** A primary pointer that can point at a small target: a mouse or a trackpad. */
const FINE_POINTER = '(pointer: fine)';

/** @returns The media query list, or `undefined` where there is no `matchMedia` (a server render, an embedded view). */
function queryOrUndefined(): MediaQueryList | undefined {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(FINE_POINTER)
        : undefined;
}

/**
 * @param listener - Called when the answer changes.
 * @returns The unsubscribe function.
 * @sideEffect Adds and removes a `change` listener on the media query list.
 */
function subscribe(listener: () => void): () => void {
    const query = queryOrUndefined();

    query?.addEventListener('change', listener);

    return () => query?.removeEventListener('change', listener);
}

/** @returns The word for the pointer now. */
function snapshot(): 'tap' | 'click' {
    return queryOrUndefined()?.matches === true ? 'click' : 'tap';
}

/** @returns What the server and hydration read. */
function serverSnapshot(): 'tap' | 'click' {
    return 'tap';
}

/**
 * @returns The word a press takes, following the pointer live.
 * @sideEffect Subscribes to the browser's media query.
 */
export function usePressWord(): 'tap' | 'click' {
    return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
