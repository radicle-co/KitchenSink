/**
 * @module useTrayPull — a pull up or down on web, judged at its release.
 *
 * @pattern Adapter — pointer events to the sheet's pure swipe predicates
 */
import { isDismissingSwipe, isDownwardDrag } from '@commise/ui/sheet';
import { useState, type PointerEvent as ReactPointerEvent } from 'react';

import { PULL_SLOP } from './pullSlop.js';

/** The press being followed. */
interface Press {
    readonly id: number;
    readonly x: number;
    readonly y: number;
    readonly at: number;
}

/** The handlers a pulled area takes. */
export interface TrayPullHandlers {
    readonly onPointerDown: (event: ReactPointerEvent) => void;
    readonly onPointerMove: (event: ReactPointerEvent) => void;
    readonly onPointerUp: (event: ReactPointerEvent) => void;
    readonly onPointerCancel: (event: ReactPointerEvent) => void;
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
    const [press, setPress] = useState<Press | undefined>(undefined);
    const way = direction === 'down' ? 1 : -1;

    return {
        onPointerDown: (event) => {
            // The first finger or the main button only. A newer such press replaces one whose release never arrived.
            if (event.isPrimary && event.button === 0) {
                setPress({ id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp });
            }
        },
        onPointerMove: (event) => {
            if (press?.id !== event.pointerId) {
                return;
            }

            const travel = (event.clientY - press.y) * way;

            // Captured only once it is a drag: a captured press sends its click here and not to the button under it.
            // A test DOM has no capture.
            if (
                event.buttons !== 0 &&
                travel > PULL_SLOP &&
                isDownwardDrag(event.clientX - press.x, travel) &&
                'setPointerCapture' in event.currentTarget
            ) {
                event.currentTarget.setPointerCapture(event.pointerId);
            }
        },
        onPointerUp: (event) => {
            if (press?.id !== event.pointerId) {
                return;
            }

            setPress(undefined);
            const travel = (event.clientY - press.y) * way;

            if (
                isDownwardDrag(event.clientX - press.x, travel) &&
                isDismissingSwipe(travel, travel / Math.max(event.timeStamp - press.at, 1))
            ) {
                onPull();
            }
        },
        onPointerCancel: (event) => {
            if (press?.id === event.pointerId) {
                setPress(undefined);
            }
        },
    };
}
