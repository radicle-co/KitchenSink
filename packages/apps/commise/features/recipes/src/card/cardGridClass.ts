/**
 * @module @commise/features-recipes/card — the web grid rhythms recipe cards sit in, stated once so a populated grid and
 * its skeleton can never reflow against each other (`docs/design/uiOverhaul/buildSpec.md` §4.1–§4.3, `homeCardsB.md`
 * §2.2).
 *
 * - The library grid: `auto-fill` columns of at least 15 rem; each card is a subgrid four rows tall, so its rows line up
 *   with its neighbours' across one grid row (an empty row keeps its track).
 * - The library list: one column of row cards, 8 px apart.
 * - Home: two columns below a 600 container (2 × 2), four from 600, and from 960 exactly four columns of full cards —
 *   never `auto-fill`, which would give a fourth recipe a row of its own at 960 and an empty fifth column at 1440.
 *
 * Web-only class strings; native lays its rows out in `cardGridLayout.native.ts`.
 */
import type { CardVariant } from './cardVariant.js';

/** The library's grid of full cards. */
export const LIBRARY_GRID_CLASS = 'grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4 @regular/main:gap-6';

/**
 * One cell of a grid of full cards: a subgrid spanning the card's four rows, so the rows align across the grid row. Its
 * one column is `minmax(0, 1fr)`, never the implicit `auto`, which grows to the min-content of a long unbroken word.
 */
export const GRID_CELL_CLASS = 'row-span-4 grid grid-cols-[minmax(0,1fr)] grid-rows-subgrid gap-0';

/** The library's list of row cards. */
export const LIBRARY_LIST_CLASS = 'flex flex-col gap-2';

/** Home's recent recipes: 2 × 2 below a 600 container, one row of four from 600 (compact, then full from 960). */
export const HOME_GRID_CLASS = 'grid grid-cols-2 gap-3 @regular/main:grid-cols-4 @regular/main:gap-4 @wide/main:gap-6';

/** Compact cards (Discover's results, a collection's members) in two columns below a 600 container, where a full card needs more than half the width. */
export const COMPACT_GRID_CLASS = 'grid grid-cols-2 gap-3';

/** The list's class for a variant: a column of rows, a grid of full cards, or two-up compact tiles. The one lookup for every web card list. */
export const CARD_LIST_CLASS: Readonly<Record<CardVariant, string>> = {
    row: LIBRARY_LIST_CLASS,
    grid: LIBRARY_GRID_CLASS,
    compact: COMPACT_GRID_CLASS,
};

/** The web row's thumbnail: a fixed 80 px, because an image is not text and the root text size must not grow it (#558). */
export const ROW_THUMBNAIL_CLASS = 'size-[80px] shrink-0';

/**
 * The web row's text column: it takes the free width and keeps `7em` of the BODY text size (not of the title), never more
 * than the row, so the box that wraps the cover and the column drops it under the thumbnail only when 7em does not fit.
 */
export const ROW_TEXT_COLUMN_CLASS = 'flex min-w-[min(7em,100%)] flex-1 flex-col';

/** The box that wraps the row's cover and text column, so a trailing control sits outside it, at the top end. */
export const ROW_WRAP_CLASS = 'flex min-w-0 flex-1 flex-wrap content-start gap-3';
