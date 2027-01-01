'use client';

/**
 * @module room/useCookingRoom — the web room: the window and the root font size, which is the cook's text size. A change
 * of the browser's font setting with no resize is read at the next resize or reload (`specs/008-cooking-mode/plan.md` section 11).
 *
 * @pattern Adapter — the window and the root font size in, a room out
 */
import { ROOT_FONT_PX } from '@commise/ui/scaled-type';
import { useSyncExternalStore } from 'react';

import { SMALLEST_ROOM, type CookingRoom } from './cookingRoom.js';

/** The last room read, so the snapshot keeps its identity until a value changes. */
let last: CookingRoom = SMALLEST_ROOM;

/**
 * @returns The room now.
 * @sideEffect Reads the window and the root element's computed style, and keeps the room it read.
 */
function snapshot(): CookingRoom {
    const { innerWidth: width, innerHeight: height } = window;
    // An engine that computes no size is at the default.
    const scale = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize) / ROOT_FONT_PX || 1;

    if (width !== last.width || height !== last.height || scale !== last.scale) {
        last = { width, height, scale };
    }

    return last;
}

/**
 * @param listener - Called when the window changes size.
 * @returns The unsubscribe function.
 * @sideEffect Adds and removes a `resize` listener on the window.
 */
function subscribe(listener: () => void): () => void {
    window.addEventListener('resize', listener);

    return () => {
        window.removeEventListener('resize', listener);
    };
}

/** @returns What the server and hydration read. */
function serverSnapshot(): CookingRoom {
    return SMALLEST_ROOM;
}

/**
 * @returns The room the cooking page has, following the window live.
 * @sideEffect Subscribes to the window's resize.
 */
export function useCookingRoom(): CookingRoom {
    return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
