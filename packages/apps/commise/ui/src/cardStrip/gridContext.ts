/** @module cardStrip/gridContext — the grid a native `CardStrip` lays its cards in, which the strip hands to them. */
import { createContext } from 'react';

/** The grid of each wide class: its columns, its gap, and a column's share of the row. */
export const GRID = {
    regular: { columns: 2, gap: 16, column: '50%' },
    wide: { columns: 3, gap: 24, column: '33.3333%' },
} as const;

/** The grid the cards are cells of; `undefined` in the sideways strip. */
export const GridContext = createContext<(typeof GRID)[keyof typeof GRID] | undefined>(undefined);
