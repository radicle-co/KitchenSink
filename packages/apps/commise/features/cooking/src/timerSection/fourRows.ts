/**
 * @module fourRows — how high the first four rows of the open section are, with the fade under them, so that the top
 * edge of the fifth shows and says that there is more (R19, D159). By arithmetic on the approved page's pads; no
 * screen measures first. No branch for sideways: there the room is always less than four rows.
 *
 * @pattern Specification — one pure rule with every pad of a row
 */
import { snugButtonHeight } from '@commise/ui/button';
import { fadeLength } from '@commise/ui/fading-scroller';
import { ROOT_FONT_PX } from '@commise/ui/scaled-type';

import type { CookingRoom } from '../room/cookingRoom.js';
import { isNarrowestPage, isNarrowPage } from './narrowPage.js';
import { trayRowPadOf } from './openLayout.js';

/** One row, as the lines it is drawn with. */
export type FourRowsRow =
    | {
          readonly kind: 'live';
          readonly nameLines: number;
          readonly placeLines: number;
          /** Whether the name and the place fit on one line. Read on a narrow page only. */
          readonly fitsOneLine: boolean;
      }
    | { readonly kind: 'cancelled' }
    | {
          readonly kind: 'done';
          /** From the row's top to the cook's words: `wordsTop` of `openLayout`. */
          readonly wordsTop: number;
          readonly wordsLines: number;
          readonly rangeLines: number;
          /** The lines of "Done … ago". Read on the narrowest page only, where it stands after the words. */
          readonly agoLines: number;
      };

type Row<Kind extends FourRowsRow['kind']> = Extract<FourRowsRow, { readonly kind: Kind }>;

const ROWS = 4;

const button = (scale: number): number => snugButtonHeight(scale, 'mdSnug');

/** A running or paused row between its pads. The line of the time is 36 high, the line under the row 5. */
function liveHeight({ nameLines, placeLines, fitsOneLine }: Row<'live'>, { width, scale }: CookingRoom): number {
    const words = (24 * nameLines + 20 * placeLines) * scale;

    if (!isNarrowPage(width, scale)) {
        return Math.max(button(scale), words) + 8 + 5;
    }

    return (fitsOneLine ? 24 * scale : words) + 4 + Math.max(36 * scale, button(scale)) + 4 + 8 + 5;
}

/** A done row from its top to the end of its words and range note. */
function doneHeight(
    { wordsTop, wordsLines, rangeLines, agoLines }: Row<'done'>,
    { width, scale }: CookingRoom,
): number {
    const words = isNarrowestPage(width, scale)
        ? 24 * scale * wordsLines + 4 + 20 * scale * agoLines
        : Math.max(48, 24 * scale * wordsLines + 16) - 8;
    const gap = isNarrowPage(width, scale) ? 4 : 0;
    const range = rangeLines === 0 ? 0 : gap + 20 * scale * rangeLines;

    return wordsTop + words + range;
}

/** A row with its pads, which depend on the row before it. */
function rowHeight(row: FourRowsRow, before: FourRowsRow | undefined, room: CookingRoom): number {
    const above = trayRowPadOf(row.kind === 'live' ? 'running' : row.kind, kindOf(before), room);

    switch (row.kind) {
        case 'live':
            return above + liveHeight(row, room) + 12;

        case 'cancelled':
            return above + Math.max(button(room.scale), 44 * room.scale) + 12;

        case 'done': {
            // `doneWordsTopOf` already holds the pad of a first row, and a done row after another has a line above it.
            const more = before === undefined ? 0 : above - trayRowPadOf('done', undefined, room);

            return (before?.kind === 'done' ? 1 : 0) + more + doneHeight(row, room) + 12;
        }
    }
}

/** The kind of the row before, as the pad rule names it. */
const kindOf = (row: FourRowsRow | undefined) => (row?.kind === 'live' ? 'running' : row?.kind);

/**
 * The height that shows four whole rows.
 *
 * @param rows - Every row of the section, in order.
 * @param room - The room.
 * @returns The height in px, or `undefined` with four rows or fewer, where the room alone limits them. Pure.
 */
export function fourRows(rows: readonly FourRowsRow[], room: CookingRoom): number | undefined {
    if (rows.length <= ROWS) {
        return undefined;
    }

    const heights = rows.slice(0, ROWS).map((row, at) => rowHeight(row, rows[at - 1], room));

    return heights.reduce((sum, height) => sum + height, fadeLength(0, ROOT_FONT_PX * room.scale));
}
