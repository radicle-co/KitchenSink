/**
 * @module @commise/ui/layout — when the cooking alarm dialog splits into two columns (designer D114 and D123): the
 * window is wider than tall, at least {@link ALARM_TWO_COLUMN_MIN_WIDTH_PX} wide, AND shorter than
 * {@link ALARM_TWO_COLUMN_BELOW_REM} of text. The height runs out, not the width, so a desktop window at the default text size keeps one column and the same window at 200% text goes to two.
 *
 * ONE constant serves both platforms: the web reads it as the `alarm-two-column` Tailwind variant, which
 * `tokens/themeCss.ts` generates from it, and native calls {@link isAlarmTwoColumn}.
 *
 * @pattern Specification — one named threshold and the pure predicate that applies it
 */
import { isShortWindow } from './shortWindow.js';

/** The window height, in rem, below which the alarm uses two columns (D123). */
export const ALARM_TWO_COLUMN_BELOW_REM = 26;

/**
 * The window width, in px on web and dp on native (not rem), under which the alarm stays one column: the words would
 * be a sliver.
 */
export const ALARM_TWO_COLUMN_MIN_WIDTH_PX = 560;

/**
 * Whether the alarm is two columns in this window. Pure.
 *
 * @param width - The window width, in dp.
 * @param height - The window height, in dp.
 * @param fontScale - The system text scale.
 * @returns `true` when `width > height`, `width` is at least the minimum and the window is short ({@link isShortWindow}).
 */
export function isAlarmTwoColumn(width: number, height: number, fontScale: number): boolean {
    return (
        width > height &&
        width >= ALARM_TWO_COLUMN_MIN_WIDTH_PX &&
        isShortWindow(height, fontScale, ALARM_TWO_COLUMN_BELOW_REM)
    );
}

/**
 * Whether the window is short by the alarm's threshold, in either orientation: where the "Not yet?" line moves to the end
 * of the words (D123). The web reads it as the `alarm-short` variant. Pure.
 *
 * @param height - The window height, in dp.
 * @param fontScale - The system text scale.
 * @returns `true` when the height is below {@link ALARM_TWO_COLUMN_BELOW_REM} of text.
 */
export function isAlarmShort(height: number, fontScale: number): boolean {
    return isShortWindow(height, fontScale, ALARM_TWO_COLUMN_BELOW_REM);
}
