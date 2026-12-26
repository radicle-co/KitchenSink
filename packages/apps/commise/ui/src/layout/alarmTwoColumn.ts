/**
 * @module @commise/ui/layout — when the cooking alarm dialog is "short", and when it makes two columns (designer D114,
 * D123 and D128). Short is a window shorter than {@link ALARM_SHORT_BELOW_REM} of text at any width, or shorter than
 * {@link ALARM_NARROW_SHORT_BELOW_REM} and also narrower than {@link ALARM_NARROW_BELOW_REM}: there the words take a
 * short order and the "Not yet?" line ends them. Two columns have their own limit,
 * {@link ALARM_TWO_COLUMN_BELOW_REM}, and also need a window wider than tall and at least
 * {@link ALARM_TWO_COLUMN_MIN_WIDTH_PX} wide: the height is what runs out, so a desktop window at the default text size
 * keeps one column and the same window at 200% text goes to two; the width floor only keeps the words from being a
 * sliver. Two columns are always also short, because the two-column limit is not above the short one.
 *
 * The web reads the thresholds as the `alarm-short` and `alarm-two-column` Tailwind variants, which
 * `tokens/themeCss.ts` generates from these constants; native calls {@link isAlarmShort} and {@link isAlarmTwoColumn}.
 *
 * @pattern Specification — named thresholds and the pure predicates that apply them
 */
import { isNarrowWindow, isShortWindow } from './shortWindow.js';

/** The window height, in rem, below which the alarm is short at any width (D123). */
export const ALARM_SHORT_BELOW_REM = 26;

/** The window height, in rem, below which a narrow window is short too (D128). */
export const ALARM_NARROW_SHORT_BELOW_REM = 30;

/**
 * The window width, in rem, under which a window is narrow for {@link ALARM_NARROW_SHORT_BELOW_REM}: a phone held
 * sideways or a low desktop window is wide in rem and keeps the room.
 */
export const ALARM_NARROW_BELOW_REM = 40;

/** The window height, in rem, below which a wide enough alarm is two columns (D114). Never above the short limit. */
export const ALARM_TWO_COLUMN_BELOW_REM = 26;

/**
 * The window width, in px on web and dp on native (not rem), under which the alarm stays one column: the words would
 * be a sliver.
 */
export const ALARM_TWO_COLUMN_MIN_WIDTH_PX = 560;

/**
 * Whether the alarm is short in this window, in either orientation. Pure.
 *
 * @param width - The window width, in dp.
 * @param height - The window height, in dp.
 * @param fontScale - The system text scale.
 * @returns `true` below {@link ALARM_SHORT_BELOW_REM} of height at any width, and below
 * {@link ALARM_NARROW_SHORT_BELOW_REM} when also narrower than {@link ALARM_NARROW_BELOW_REM}.
 */
export function isAlarmShort(width: number, height: number, fontScale: number): boolean {
    return (
        isShortWindow(height, fontScale, ALARM_SHORT_BELOW_REM) ||
        (isShortWindow(height, fontScale, ALARM_NARROW_SHORT_BELOW_REM) &&
            isNarrowWindow(width, fontScale, ALARM_NARROW_BELOW_REM))
    );
}

/**
 * Whether the alarm is two columns in this window. Pure.
 *
 * @param width - The window width, in dp.
 * @param height - The window height, in dp.
 * @param fontScale - The system text scale.
 * @returns `true` when the window is wider than tall, at least the minimum width, and below
 * {@link ALARM_TWO_COLUMN_BELOW_REM} of text.
 */
export function isAlarmTwoColumn(width: number, height: number, fontScale: number): boolean {
    return (
        width > height &&
        width >= ALARM_TWO_COLUMN_MIN_WIDTH_PX &&
        isShortWindow(height, fontScale, ALARM_TWO_COLUMN_BELOW_REM)
    );
}
