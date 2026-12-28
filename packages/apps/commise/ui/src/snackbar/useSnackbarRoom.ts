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
 * @param looks - The placement store's count of re-placings: the bar or the page under it may have changed.
 * @param pages - The store's count of pages arriving and leaving.
 * @sideEffect Drives the room controller: CSS variables, document listeners and a reveal scroll.
 */
export function useSnackbarRoom(region: HTMLElement | null, height: number, looks: number, pages: number): void {
    const [room] = useState(createSnackbarRoom);

    useLayoutEffect(() => {
        room.update(region, height, pages);
    }, [room, region, height, looks, pages]);

    useLayoutEffect(() => room.dispose, [room]);
}
