/**
 * @module room/cookingRoom — the room the cooking page has, as one value (plan 0019, KTD4). Pure rules decide every fit
 * from it.
 *
 * @pattern Value Object — the three facts every cooking fit reads
 */

/** The room, in px, and the cook's text size. */
export interface CookingRoom {
    /** The window less its side safe areas. */
    readonly width: number;
    /** The window less its top and bottom safe areas. */
    readonly height: number;
    /** The cook's text size, 1 at the default, with no cap. */
    readonly scale: number;
}

/**
 * The smallest room the page is drawn for: what the server draws, so the first HTML shows the shortest labels and never
 * a cut one.
 */
export const SMALLEST_ROOM: CookingRoom = { width: 320, height: 568, scale: 2 };
