/**
 * @module room/cookingRoom — the room the cooking page has, as one value (`specs/008-cooking-mode/plan.md` section 11). Pure rules decide every fit
 * from it.
 *
 * @pattern Value Object — the three facts every cooking fit reads
 */

/** The room, in px, and the size its text is drawn at. A rule multiplies by `scale` and never caps it. */
export interface CookingRoom {
    /** The window less its side safe areas. */
    readonly width: number;
    /** The window less its top and bottom safe areas. */
    readonly height: number;
    /** The size the text is drawn at, 1 at the default: a phone stops at 200%, the web does not. */
    readonly scale: number;
}

/**
 * The smallest room the page is drawn for: what the server draws, so the first HTML shows the shortest labels and never
 * a cut one.
 */
export const SMALLEST_ROOM: CookingRoom = { width: 320, height: 568, scale: 2 };

/** A side column of ingredients: a desktop's width, and room for its own text (62rem). */
const ASIDE = { minPx: 1024, minPxPerScale: 62 * 16 } as const;

/** A phone held sideways: wide and short. */
const SIDEWAYS = { minWidth: 640, maxHeight: 416 } as const;

/** Whether the room holds the ingredients in a column beside the step. */
export const hasAsideColumn = ({ width, scale }: CookingRoom): boolean =>
    width >= ASIDE.minPx && width >= ASIDE.minPxPerScale * scale;

/** Whether the room is a phone held sideways. A short desktop window with the side column is not one. */
export const isSideways = (room: CookingRoom): boolean =>
    room.width >= SIDEWAYS.minWidth && room.height <= SIDEWAYS.maxHeight && !hasAsideColumn(room);

/** Below this many px of normal text a sideways page has one column. */
const ONE_COLUMN_BELOW_PX = 832;

/** Whether the room is a phone held sideways that is too narrow for two columns. */
export const isNarrowSideways = (room: CookingRoom): boolean =>
    isSideways(room) && room.width < ONE_COLUMN_BELOW_PX * room.scale;
