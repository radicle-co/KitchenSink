/**
 * @module page/endTitleFit — the end page's title where its count does not fit (D215).
 */
import { typeRole } from '@commise/ui/typography';

import type { CookingRoom } from '../room/cookingRoom.js';
import { lineCount } from '../timerSection/lineCount.js';
import { frameEdges } from './pageLayout.js';

/** The title stands above the dock only this high (R34). A smaller size is not a choice: titles grow to 2x. */
const LINES = 2;

/**
 * @param full - The title with the count of steps.
 * @param short - The words with no count.
 * @param room - The window and the cook's text size.
 * @returns `full` while it takes no more than two lines, else `short`. Pure.
 *
 * @pattern Specification — one measured rule says which words stand
 */
export function endTitleFit(full: string, short: string, room: CookingRoom): string {
    const width = room.width - 2 * frameEdges(room).header.side;
    const lines = lineCount(full, 'manropeSemibold', typeRole.largeTitle.size.narrow * room.scale, width);

    return lines > LINES ? short : full;
}
