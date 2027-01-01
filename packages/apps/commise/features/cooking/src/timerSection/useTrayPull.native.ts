/**
 * @module useTrayPull.native — a pull up or down on native, judged at its release.
 *
 * @pattern Adapter — `PanResponder` to the sheet's pure swipe predicates
 */
import { isDismissingSwipe, isDownwardDrag } from '@commise/ui/sheet';
import { useMemo } from 'react';
import { PanResponder, type GestureResponderHandlers } from 'react-native';

/** Travel before a touch is a drag and no longer a tap. */
const TAP_SLOP_DP = 4;

/**
 * The handlers of an area that can be pulled.
 *
 * @param direction - The way that counts.
 * @param onPull - Called once for a pull far or fast enough that way.
 * @returns The handlers.
 * @sideEffect Calls `onPull`.
 */
export function useTrayPull(direction: 'up' | 'down', onPull: () => void): GestureResponderHandlers {
    return useMemo(() => {
        const way = direction === 'down' ? 1 : -1;

        return PanResponder.create({
            // Captured only once it is a drag, so a tap still reaches the button under the finger.
            onMoveShouldSetPanResponderCapture: (_event, { dx, dy }) =>
                isDownwardDrag(dx, dy * way) && dy * way > TAP_SLOP_DP,
            onPanResponderRelease: (_event, { dx, dy, vy }) => {
                if (isDownwardDrag(dx, dy * way) && isDismissingSwipe(dy * way, vy * way)) {
                    onPull();
                }
            },
        }).panHandlers;
    }, [direction, onPull]);
}
