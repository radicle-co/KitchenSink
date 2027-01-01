/**
 * @module lineFit/breaks — where a cooking line may break: the one spelling of the soft hyphen, the
 * zero-width space and a word's end.
 */

/** A break point that draws nothing. */
export const ZERO_WIDTH_SPACE = '\u200b';

/** Drawn only where a line breaks on it. */
export const SOFT_HYPHEN = '\u00ad';

/** A typed dash a line may wrap after: an en or em dash, or a hyphen that no digit follows (UAX 14, LB25). */
const DASH_END = '(?:-(?!\\d)|[\\u2013\\u2014])';

/**
 * Where a line may wrap: white space other than the four no-break spaces, and after a `DASH_END`. Captured, so joining
 * gives the text back.
 */
export const BREAKS = new RegExp(`((?:(?![\\u00a0\\u2007\\u202f\\ufeff])\\s)+|(?<=${DASH_END}))`, 'u');

/**
 * The source of the point after a typed hyphen or dash inside a word, a run of them counted as one. It follows a letter,
 * a digit, `°` or `)`, so a minus sign never ends a line.
 */
export const AFTER_INNER_DASH = '(?<=[\\p{L}\\p{N}°)]\\p{Pd}+)(?!\\p{Pd})';

/**
 * Each `DASH_END` inside a word, where Android ends none by itself. Global: use it in `replace` only, never in `test`
 * or `exec`.
 */
export const AFTER_DASH = new RegExp(`${AFTER_INNER_DASH}(?<=${DASH_END})(?=[^\\s\\u200b])`, 'gu');
