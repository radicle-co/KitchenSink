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

/** A button's label size, its inline padding, its glyph and the glyph's gap, and the gap between the two buttons. */
const LABEL = 16;
const PADDING = 12;
const GLYPH = 20;
const GLYPH_GAP = 8;
const GAP = 12;

/** The buttons' room where they share a sideways row with the section, and the recipe column of a desktop. */
const SIDEWAYS_ROW_PX = 340;
const RECIPE_PX = 640;

/**
 * @param room - The window less its safe areas, and the cook's text size.
 * @param buttons - The two buttons' words.
 * @returns Whether both keep their glyphs. Pure.
 */
export function dockShowsGlyphs(room: CookingRoom, buttons: readonly [DockButtonWords, DockButtonWords]): boolean {
    const { dockIsOneRow, hasAside } = pageLayout(room);
    const { side, gap } = frameEdges(room).dock;
    const inside = room.width - 2 * side;
    const available = hasAside ? inside - RECIPE_PX - gap : dockIsOneRow ? SIDEWAYS_ROW_PX : inside;
    const widthOf = ({ label, icon }: DockButtonWords): number =>
        2 * PADDING +
        labelWidth(label, 'interSemibold', LABEL * room.scale) +
        (icon === undefined ? 0 : GLYPH * room.scale + GLYPH_GAP);

    return widthOf(buttons[0]) + GAP + widthOf(buttons[1]) <= available;
}
