/**
 * @module useTapToClose (native) — a completed tap on the page, which a scroll is not (KTD14).
 */
import { useState } from 'react';
import type { GestureResponderEvent } from 'react-native';

/** A touch that travels farther than this is a scroll or a swipe. */
const TAP_SLOP = 10;

/** The touch handlers of a plain view: never a press target, or the page is one element to a screen reader. */
export interface TapHandlers {
    readonly onTouchStart?: (event: GestureResponderEvent) => void;
    readonly onTouchEnd?: (event: GestureResponderEvent) => void;
}

/**
 * The handlers.
 *
 * @param onTap - What a tap does, or `undefined` when a tap does nothing.
 * @returns The handlers to spread on the view.
 */
export function useTapToClose(onTap: (() => void) | undefined): TapHandlers {
    // Held in state, not a ref: nothing is drawn from it.
    const [start] = useState(() => ({ x: 0, y: 0 }));

    return onTap === undefined
        ? {}
        : {
              onTouchStart: ({ nativeEvent }) => {
                  start.x = nativeEvent.pageX;
                  start.y = nativeEvent.pageY;
              },
              onTouchEnd: ({ nativeEvent }) => {
                  if (Math.hypot(nativeEvent.pageX - start.x, nativeEvent.pageY - start.y) <= TAP_SLOP) {
                      onTap();
                  }
              },
          };
}
