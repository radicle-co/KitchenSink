import type { ReactNode } from 'react';

/** The strip: a named list whose cards nest as its children. */
export interface CardStripProps {
    /** The list's spoken name, the words of the heading above it. */
    readonly label: string;
    /** `CardStripItem`s, and at most a closing `CardStripWide`, each a direct child: native counts them. */
    readonly children: ReactNode;
}

/** One card of the strip, or the tile that takes a whole row of the grid. */
export interface CardStripItemProps {
    /** The card. All cards of a row are as tall as the tallest; on native the card needs `flexGrow: 1` to fill that. */
    readonly children: ReactNode;
}
