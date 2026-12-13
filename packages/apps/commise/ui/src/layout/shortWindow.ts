/**
 * @module @commise/ui/layout — when a window is short: its height, in text units, is below a threshold the CALLER names.
 * Keyed on the height in rem, not in px, so the same window can be tall enough at the default text size and run out of
 * height at 200%. Each decision names its own threshold constant (the alarm's is `ALARM_TWO_COLUMN_BELOW_REM`); this
 * module owns only the arithmetic, so two decisions about "short" cannot be mistaken for one.
 *
 * @pattern Specification — one pure predicate over the window height and the text scale.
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
    return heightDp < belowRem * ROOT_FONT_PX * cappedFontScale(fontScale);
}
