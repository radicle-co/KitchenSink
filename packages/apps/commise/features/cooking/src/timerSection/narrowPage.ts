/**
 * @module narrowPage — when a page is narrow for the size its text is drawn at. The closed bar and the open section
 * ask the same two questions.
 */

/** Up to these page widths per unit of text scale (the mockup page: 15rem and 11rem). */
const NARROW_PX = 240;
const NARROWEST_PX = 176;

/** Whether the page is narrow for its text. Pure. */
export function isNarrowPage(width: number, scale: number): boolean {
    return width <= NARROW_PX * scale;
}

/** Whether the page is as narrow as 320 px with text at 200%. Pure. */
export function isNarrowestPage(width: number, scale: number): boolean {
    return width <= NARROWEST_PX * scale;
}
