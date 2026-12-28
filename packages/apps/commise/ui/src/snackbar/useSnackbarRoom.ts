/**
 * @module @commise/ui/snackbar — the web host's hold on the room controller (`snackbarRoom`).
 *
 * @pattern Adapter — the controller's lifetime over React's effects
 */
import { useLayoutEffect, useState } from 'react';

import { createSnackbarRoom } from './snackbarRoom.js';

/**
 * Makes the page's room for the snackbar the host draws.
 *
 * @param region - The host's status region, `null` before it mounts.
 * @param height - The bar's measured height, 0 when the region draws none.
 * @param bottom - Where the host draws the bar. A move at the same height measures it again.
 * @param left - The bar's offset from the viewport's left edge.
 * @param right - Its offset from the right edge.
 * @sideEffect Drives the room controller: CSS variables, document listeners and a reveal scroll.
 */
export function useSnackbarRoom(
    region: HTMLElement | null,
    height: number,
    bottom: number,
    left: number,
    right: number,
): void {
    const [room] = useState(createSnackbarRoom);

    useLayoutEffect(() => {
        room.update(region, height);
    }, [room, region, height, bottom, left, right]);

    useLayoutEffect(() => room.dispose, [room]);
}
