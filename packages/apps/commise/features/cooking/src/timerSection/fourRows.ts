/**
 * @module fourRows — how high the first four rows of the open section are, with the fade under them, so that the top
 * edge of the fifth shows and says that there is more (R19, D159). By arithmetic on the approved page's pads; no
 * screen measures first. No branch for sideways: there the room is always less than four rows.
 *
 * @pattern Specification — one pure rule with every pad of a row
 */
import { isNarrowestPage, isNarrowPage } from './narrowPage.js';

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

interface Page {
    readonly width: number;
    readonly scale: number;
}

type Row<Kind extends FourRowsRow['kind']> = Extract<FourRowsRow, { readonly kind: Kind }>;

const ROWS = 4;

const button = (scale: number): number => Math.max(48, 24 * scale + 16);

/** A running or paused row between its pads. The line of the time is 36 high, the line under the row 5. */
function liveHeight({ nameLines, placeLines, fitsOneLine }: Row<'live'>, { width, scale }: Page): number {
    const words = (24 * nameLines + 20 * placeLines) * scale;

    if (!isNarrowPage(width, scale)) {
        return Math.max(button(scale), words) + 8 + 5;
    }

    return (fitsOneLine ? 24 * scale : words) + 4 + Math.max(36 * scale, button(scale)) + 4 + 8 + 5;
}

/** A done row from its top to the end of its words and range note. */
function doneHeight({ wordsTop, wordsLines, rangeLines, agoLines }: Row<'done'>, { width, scale }: Page): number {
    const words = isNarrowestPage(width, scale)
        ? 24 * scale * wordsLines + 4 + 20 * scale * agoLines
        : Math.max(48, 24 * scale * wordsLines + 16) - 8;
    const gap = isNarrowPage(width, scale) ? 4 : 0;
    const range = rangeLines === 0 ? 0 : gap + 20 * scale * rangeLines;

    return wordsTop + words + range;
}

/** A row with its pads, which depend on the row before it. */
function rowHeight(row: FourRowsRow, before: FourRowsRow | undefined, page: Page): number {
    const above = before === undefined ? 8 : 12;
    const afterDone = before?.kind === 'done';

    switch (row.kind) {
        case 'live':
            return above + liveHeight(row, page) + 12;

        case 'cancelled':
            return (afterDone ? 12 : 8) + Math.max(button(page.scale), 44 * page.scale) + 12;

        case 'done': {
            // `wordsTop` holds the pad above. The narrowest page has 4 more after a done row.
            const more = afterDone && isNarrowestPage(page.width, page.scale) ? 4 : 0;

            return (afterDone ? 1 : 0) + more + doneHeight(row, page) + 12;
        }
    }
}

/**
 * The height that shows four whole rows.
 *
 * @param rows - Every row of the section, in order.
 * @param page - The page's width and the text scale.
 * @returns The height in px, or `undefined` with four rows or fewer, where the room alone limits them. Pure.
 */
export function fourRows(rows: readonly FourRowsRow[], page: Page): number | undefined {
    if (rows.length <= ROWS) {
        return undefined;
    }

    const heights = rows.slice(0, ROWS).map((row, at) => rowHeight(row, rows[at - 1], page));

    return heights.reduce((sum, height) => sum + height, Math.max(28, 20 * page.scale));
}
