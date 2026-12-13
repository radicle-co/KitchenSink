/**
 * @module @commise/ui/layout — when the cooking alarm dialog splits into two columns (designer D114 and D123): the window
 * is wider than tall AND shorter than {@link ALARM_TWO_COLUMN_BELOW_REM} of text. The height runs out, not the width,
 * so a desktop window at the default text size keeps one column and the same window at 200% text goes to two.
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
 * Whether the alarm is two columns in this window. Pure.
 *
 * @param width - The window width, in dp.
 * @param height - The window height, in dp.
 * @param fontScale - The system text scale.
 * @returns `true` when `width > height` and the window is short ({@link isShortWindow}) by the alarm's threshold.
 */
export function isAlarmTwoColumn(width: number, height: number, fontScale: number): boolean {
    return width > height && isShortWindow(height, fontScale, ALARM_TWO_COLUMN_BELOW_REM);
}
