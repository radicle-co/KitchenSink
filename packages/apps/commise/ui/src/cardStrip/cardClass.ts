/** @module cardStrip/cardClass — the web classes of a card of the strip, which the closing tile adds to. */

/** A card is the column less 24 px, so the next card shows; alone it is the column. `grid` stretches the card. */
export const ITEM_CLASS =
    'grid min-w-0 grid-cols-[minmax(0,1fr)] shrink-0 basis-[calc(100%-24px)] only:basis-full snap-start snap-always';
