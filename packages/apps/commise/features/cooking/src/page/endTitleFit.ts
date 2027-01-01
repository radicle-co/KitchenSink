/**
 * @module page/endTitleFit — the end page's title where its count does not fit (D215).
 */
import { typeRole } from '@commise/ui/typography';

import type { CookingRoom } from '../room/cookingRoom.js';
import { lineCount } from '../timerSection/lineCount.js';
import { frameEdges } from './pageLayout.js';

/** One line stands whole above the dock with the section open (R34). A smaller size is no choice: titles grow to 2x. */
const LINES = 1;

/**
 * @param full - The title with the count of steps.
 * @param short - The words with no count.
 * @param room - The window and the cook's text size.
 * @returns `full` while it takes one line, else `short`. Pure.
 *
 * @pattern Specification — one measured rule says which words stand
 */
export function endTitleFit(full: string, short: string, room: CookingRoom): string {
    const width = room.width - 2 * frameEdges(room).header.side;
    const lines = lineCount(full, 'manropeSemibold', typeRole.largeTitle.size.narrow * room.scale, width);

    return lines > LINES ? short : full;
}
