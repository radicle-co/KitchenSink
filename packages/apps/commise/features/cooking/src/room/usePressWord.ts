'use client';

/**
 * @module room/usePressWord — the web word for a press: "click" where the primary pointer is a mouse. It chooses words
 * only, never a layout. The server and the hydration pass read "tap".
 *
 * @pattern Adapter — the pointer in, a word out
 */
import { useMediaQuery } from '@commise/ui/media-query';

/** A primary pointer that can point at a small target: a mouse or a trackpad. */
const FINE_POINTER = '(pointer: fine)';

/**
 * @returns The word a press takes, following the pointer live.
 * @sideEffect Subscribes to the browser's media query.
 */
export function usePressWord(): 'tap' | 'click' {
    return useMediaQuery(FINE_POINTER) ? 'click' : 'tap';
}
