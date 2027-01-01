/**
 * @module page/dockFit — whether the two buttons of the dock keep their glyphs: they go where the pair with them would
 * not stand in one row, and the words stay whole.
 *
 * @pattern Specification — one pure rule for both platforms
 */
import { snugButtonWidth } from '@commise/ui/button';

import type { CookingRoom } from '../room/cookingRoom.js';
import { COLUMN_PX, frameEdges, pageLayout, SIDEWAYS_DOCK_PX } from './pageLayout.js';

/** A button of the dock, as far as its width goes. */
export interface DockButtonWords {
    readonly label: string;
    readonly icon?: string;
}

/** The forward button's words. */
export interface PrimaryDockWords extends DockButtonWords {
    readonly shortLabel?: string;
}

/** A button's label size, its inline padding, its glyph and the glyph's gap, and the gap between the two buttons. */
const GAP = 12;

/** A button's width with its words and, where it has one, its glyph. */
const widthOf = (room: CookingRoom, { label, icon }: DockButtonWords): number =>
    snugButtonWidth(room.scale, label, icon !== undefined);

/** The room the two buttons have, in px. */
export const dockPairRoom = (room: CookingRoom): number => {
    const { dockIsOneRow, hasAside } = pageLayout(room);
    const { side, gap } = frameEdges(room).dock;
    const inside = room.width - 2 * side;

    if (hasAside) {
        return inside - COLUMN_PX - gap;
    }

    return dockIsOneRow ? SIDEWAYS_DOCK_PX : inside;
};

/** Whether the two buttons, as worded, stand in one row. */
const inOneRow = (room: CookingRoom, buttons: readonly [DockButtonWords, DockButtonWords]): boolean =>
    widthOf(room, buttons[0]) + GAP + widthOf(room, buttons[1]) <= dockPairRoom(room);

/**
 * @param room - The window less its safe areas, and the cook's text size.
 * @param buttons - The two buttons' words.
 * @returns Whether both keep their glyphs. Pure.
 */
export function dockShowsGlyphs(room: CookingRoom, buttons: readonly [DockButtonWords, DockButtonWords]): boolean {
    return inOneRow(room, buttons);
}

/**
 * The dock gives way in one order: the glyphs, then the short words, then a second row (D199).
 *
 * @param room - The window less its safe areas, and the cook's text size.
 * @param buttons - The two buttons' words, the forward one with its short form where it has one.
 * @returns The forward button's words: the short ones where they keep the pair in one row, or where the full ones do
 *   not fit a row of their own. Pure.
 */
export function dockPrimaryLabel(
    room: CookingRoom,
    [quiet, { label, shortLabel }]: readonly [DockButtonWords, PrimaryDockWords],
): string {
    const bare = { label: quiet.label };

    if (shortLabel === undefined || inOneRow(room, [bare, { label }])) {
        return label;
    }

    if (inOneRow(room, [bare, { label: shortLabel }])) {
        return shortLabel;
    }

    return widthOf(room, { label }) <= dockPairRoom(room) ? label : shortLabel;
}
