/**
 * @module @commise/ui/layout — when a window is short and wide: the case where a dialog that stacks everything runs out
 * of height and splits into two columns (designer D114 and D123). Keyed on the height in text units, not on the width, so
 * a desktop window at the default text size keeps one column and the same window at 200% text, where its height runs
 * out, goes to two. The web reads it as the `short-wide` Tailwind variant (`tokens/themeCss.ts`), native through
 * {@link isShortWide}, from this one constant.
 *
 * @pattern Specification — one pure predicate over the window and the text scale.
 */
import { cappedFontScale } from '../text/fontScaleCap.js';

/** The window height, in rem (16 dp at text scale 1), below which a window held sideways is short. */
export const SHORT_WIDE_BELOW_REM = 26;

/** One rem in dp at text scale 1. */
const REM_DP = 16;

/**
 * Whether the window is wider than tall and shorter than {@link SHORT_WIDE_BELOW_REM} of text. Pure.
 *
 * @param width - The window width, in dp.
 * @param height - The window height, in dp.
 * @param fontScale - The system text scale; capped at the cap the labels draw at (ADR-0080 §8).
 * @returns `true` when `width > height` and `height` is strictly below the threshold at that scale.
 */
export function isShortWide(width: number, height: number, fontScale: number): boolean {
    return width > height && height < SHORT_WIDE_BELOW_REM * REM_DP * cappedFontScale(fontScale);
}
