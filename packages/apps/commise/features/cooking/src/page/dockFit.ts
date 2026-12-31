/**
 * @module page/dockFit — whether the two buttons of the dock keep their glyphs: they go where the pair with them would
 * not stand in one row, and the words stay whole.
 *
 * @pattern Specification — one pure rule for both platforms
 */
import { labelWidth } from '@commise/ui/label-fit';

import type { CookingRoom } from '../room/cookingRoom.js';
import { frameEdges, pageLayout } from './pageLayout.js';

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
const LABEL = 16;
const PADDING = 12;
const GLYPH = 20;
const GLYPH_GAP = 8;
const GAP = 12;

/** The buttons' room where they share a sideways row with the section, and the recipe column of a desktop. */
const SIDEWAYS_ROW_PX = 340;
const RECIPE_PX = 640;

/** A button's width with its words and, where it has one, its glyph. */
const widthOf = (room: CookingRoom, { label, icon }: DockButtonWords): number =>
    2 * PADDING +
    labelWidth(label, 'interSemibold', LABEL * room.scale) +
    (icon === undefined ? 0 : GLYPH * room.scale + GLYPH_GAP);

/** The room of the pair: a row of the dock beside the timer section, or the dock's own width. */
const roomOfPair = (room: CookingRoom): number => {
    const { dockIsOneRow, hasAside } = pageLayout(room);
    const { side, gap } = frameEdges(room).dock;
    const inside = room.width - 2 * side;

    if (hasAside) {
        return inside - RECIPE_PX - gap;
    }

    return dockIsOneRow ? SIDEWAYS_ROW_PX : inside;
};

/**
 * @param room - The window less its safe areas, and the cook's text size.
 * @param buttons - The two buttons' words.
 * @returns Whether both keep their glyphs. Pure.
 */
export function dockShowsGlyphs(room: CookingRoom, buttons: readonly [DockButtonWords, DockButtonWords]): boolean {
    return widthOf(room, buttons[0]) + GAP + widthOf(room, buttons[1]) <= roomOfPair(room);
}

/**
 * @param room - The window less its safe areas, and the cook's text size.
 * @param button - The forward button's words, with its short form where it has one.
 * @returns The words to draw: the short ones only where the full ones do not fit a row of their own. Pure.
 */
export function dockPrimaryLabel(room: CookingRoom, { label, shortLabel }: PrimaryDockWords): string {
    return shortLabel === undefined || widthOf(room, { label }) <= roomOfPair(room) ? label : shortLabel;
}
