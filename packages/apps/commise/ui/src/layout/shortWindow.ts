/**
 * @module @commise/ui/layout — when a window is short or narrow: its height or width, in text units, is below a
 * threshold the CALLER names. Keyed on rem, not on px, so the same window can have room at the default text size and
 * run out of it at 200%. Each caller names its own threshold constant; this module owns only the arithmetic, so two
 * decisions cannot be mistaken for one.
 *
 * @pattern Specification — pure predicates over a window length and the text scale.
 */
import { cappedFontScale } from '../text/fontScaleCap.js';
import { ROOT_FONT_PX } from '../text/scaledType.js';

/**
 * Whether a window is shorter than `belowRem` of text. Pure.
 *
 * @param heightDp - The window height, in dp (px on web).
 * @param fontScale - The system text scale; capped at the cap the labels draw at (ADR-0080 section 8).
 * @param belowRem - The caller's threshold, in rem.
 * @returns `true` when `heightDp` is strictly below `belowRem` root font sizes at that scale.
 */
export function isShortWindow(heightDp: number, fontScale: number, belowRem: number): boolean {
    return isBelowRem(heightDp, fontScale, belowRem);
}

/**
 * Whether a window is narrower than `belowRem` of text. Pure.
 *
 * @param widthDp - The window width, in dp (px on web).
 * @param fontScale - The system text scale, capped as in {@link isShortWindow}.
 * @param belowRem - The caller's threshold, in rem.
 * @returns `true` when `widthDp` is strictly below `belowRem` root font sizes at that scale.
 */
export function isNarrowWindow(widthDp: number, fontScale: number, belowRem: number): boolean {
    return isBelowRem(widthDp, fontScale, belowRem);
}

function isBelowRem(lengthDp: number, fontScale: number, belowRem: number): boolean {
    return lengthDp < belowRem * ROOT_FONT_PX * cappedFontScale(fontScale);
}
