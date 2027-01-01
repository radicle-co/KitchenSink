/** @module trayRowPad — the space above a row of the open section (measured in the approved page). */
import type { TrayRow } from './trayRows.js';

/**
 * The space above a row.
 *
 * @param kind - The row.
 * @param previous - The row before it, `undefined` for the first.
 * @param tight - Whether the page is the narrowest one, or a narrow sideways one.
 * @returns 8 or 12. Pure.
 */
export function trayRowPadOf(kind: TrayRow['kind'], previous: TrayRow['kind'] | undefined, tight: boolean): 8 | 12 {
    // A done row's own pad is 12, save on a tight page.
    if (previous === undefined) {
        return kind === 'done' && !tight ? 12 : 8;
    }

    if (kind === 'cancelled' || (kind === 'done' && tight)) {
        return previous === 'done' ? 12 : 8;
    }

    return 12;
}
