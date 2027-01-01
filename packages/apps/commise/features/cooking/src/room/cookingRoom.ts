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
