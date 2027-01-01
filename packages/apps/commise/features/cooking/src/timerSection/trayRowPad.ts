/** @module trayRowPad — the space above a row of the open section (measured in the approved page). */
import type { TrayRow } from './trayRows.js';

/**
 * The space above a row.
 *
 * @param kind - The row.
 * @param previous - The row before it, `undefined` for the first.
 * @param narrowest - Whether the page is the narrowest one.
 * @returns 8 or 12. Pure.
 */
export function trayRowPadOf(kind: TrayRow['kind'], previous: TrayRow['kind'] | undefined, narrowest: boolean): 8 | 12 {
    if (previous === undefined) {
        return 8;
    }

    const afterDone = previous === 'done';

    if (kind === 'cancelled' || (kind === 'done' && narrowest)) {
        return afterDone ? 12 : 8;
    }

    return 12;
}
