'use client';

/**
 * @module @commise/ui/card-strip — the web {@link CardStrip} (`specs/008-cooking-mode`, Home cards).
 *
 * One `ul`, laid out by CSS alone, with no measuring and no state. Below the `main` container's regular width it scrolls
 * sideways and settles on one card for each swipe, the next card's edge being the only hint; from the regular width it is
 * a grid of two columns, and of three from the wide one. The strip reaches 16 px over each side of its column and keeps
 * 16 px of room inside, so a card rests on the column's edge; 8 px above and below keep its shadow and focus ring.
 *
 * @pattern Compound Component — the list, its cards and its closing tile nest as plain children
 */
import type { FC, FocusEvent } from 'react';

import { SIDEWAYS_SCROLLBAR_CLASS } from '../horizontalScroller/scrollbarClass.js';
import { scrollBehaviorOf } from '../motion/scrollBehaviorOf.js';
import type { CardStripItemProps, CardStripProps } from './props.js';

const STRIP =
    `${SIDEWAYS_SCROLLBAR_CLASS} flex list-none gap-3 -mx-4 -my-2 px-4 py-2 scroll-px-4 snap-x snap-mandatory ` +
    '@regular/main:grid @regular/main:grid-cols-2 @regular/main:gap-4 @regular/main:mx-0 @regular/main:my-0 ' +
    '@regular/main:p-0 @regular/main:overflow-visible @regular/main:snap-none ' +
    '@wide/main:grid-cols-3 @wide/main:gap-6';

/** A card is the column less 24 px, so the next card shows; alone it is the column. `grid` stretches the card. */
const ITEM =
    'grid min-w-0 grid-cols-[minmax(0,1fr)] shrink-0 basis-[calc(100%-24px)] only:basis-full snap-start snap-always';

const WIDE = `${ITEM} @regular/main:col-span-full`;

/**
 * Bring the whole card that holds the focused control into view, sideways only: the page never moves up or down. The
 * first card's offset is the resting place, so the difference is the scroll position, negative from right to left.
 *
 * @param event - The focus event, which bubbles from the control.
 * @sideEffect Scrolls the strip.
 */
function bringCardIntoView(event: FocusEvent<HTMLUListElement>): void {
    const cards = Array.from(event.currentTarget.children);
    // A card's menu is a portal: its focus bubbles here, but no card of the list holds it.
    const card = cards.find((child) => child.contains(event.target));

    if (card instanceof HTMLElement && cards[0] instanceof HTMLElement) {
        event.currentTarget.scrollTo({ left: card.offsetLeft - cards[0].offsetLeft, behavior: scrollBehaviorOf() });
    }
}

/**
 * The web card strip.
 *
 * @componentKind render
 */
export const CardStrip: FC<CardStripProps> = ({ label, children }) => (
    // `role="list"`: Safari drops the list of a `list-none` element.
    <ul role="list" aria-label={label} onFocus={bringCardIntoView} className={STRIP}>
        {children}
    </ul>
);

/**
 * One card of the strip.
 *
 * @componentKind render
 */
export const CardStripItem: FC<CardStripItemProps> = ({ children }) => <li className={ITEM}>{children}</li>;

/**
 * The closing tile: a card in the strip, a whole row under the grid.
 *
 * @componentKind render
 */
export const CardStripWide: FC<CardStripItemProps> = ({ children }) => <li className={WIDE}>{children}</li>;
