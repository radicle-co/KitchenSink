/**
 * @module useTrayPull — a pull up or down on web, judged at its release.
 *
 * @pattern Adapter — pointer events to the sheet's pure swipe predicates
 */
import { isDismissingSwipe, isDownwardDrag } from '@commise/ui/sheet';
import { useState, type PointerEvent as ReactPointerEvent } from 'react';

/** A press that moves less than this is a tap. */
const TAP_SLOP_PX = 4;

/** The handlers a pulled area takes. */
export interface TrayPullHandlers {
    readonly onPointerDown: (event: ReactPointerEvent) => void;
    readonly onPointerMove: (event: ReactPointerEvent) => void;
    readonly onPointerUp: (event: ReactPointerEvent) => void;
}

/**
 * The handlers of an area that can be pulled.
 *
 * @param direction - The way that counts.
 * @param onPull - Called once for a pull far or fast enough that way.
 * @returns The handlers.
 * @sideEffect Calls `onPull`.
 */
export function useTrayPull(direction: 'up' | 'down', onPull: () => void): TrayPullHandlers {
    const [start] = useState(() => ({ x: 0, y: 0, at: 0 }));
    const way = direction === 'down' ? 1 : -1;

    return {
        onPointerDown: (event) => {
            Object.assign(start, { x: event.clientX, y: event.clientY, at: event.timeStamp });
        },
        onPointerMove: (event) => {
            const travel = (event.clientY - start.y) * way;

            // Captured only once it is a drag: a captured press sends its click here and not to the button under it.
            // A test DOM has no capture.
            if (
                event.buttons !== 0 &&
                travel > TAP_SLOP_PX &&
                isDownwardDrag(event.clientX - start.x, travel) &&
                'setPointerCapture' in event.currentTarget
            ) {
                event.currentTarget.setPointerCapture(event.pointerId);
            }
        },
        onPointerUp: (event) => {
            const travel = (event.clientY - start.y) * way;

            if (
                isDownwardDrag(event.clientX - start.x, travel) &&
                isDismissingSwipe(travel, travel / Math.max(event.timeStamp - start.at, 1))
            ) {
                onPull();
            }
        },
    };
}
