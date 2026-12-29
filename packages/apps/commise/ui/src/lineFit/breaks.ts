/**
 * @module lineFit/breaks — where a cooking line may break: the one spelling of the soft hyphen, the
 * zero-width space and a word's end.
 */

/** A break point that draws nothing. */
export const ZERO_WIDTH_SPACE = '\u200b';

/** Drawn only where a line breaks on it. */
export const SOFT_HYPHEN = '\u00ad';

/**
 * Where a line may wrap: white space other than the four no-break spaces, after a dash, and after a hyphen that no
 * digit follows (UAX 14, LB25). Captured, so joining gives the text back.
 */
export const BREAKS = /((?:(?![\u00a0\u2007\u202f\ufeff])\s)+|(?<=-)(?!\d)|(?<=[\u2013\u2014]))/u;

/**
 * The source of the point after a typed hyphen or dash inside a word, a run of them counted as one. It follows a letter,
 * a digit, `°` or `)`, so a minus sign never ends a line.
 */
export const AFTER_INNER_DASH = '(?<=[\\p{L}\\p{N}°)]\\p{Pd}+)(?!\\p{Pd})';
