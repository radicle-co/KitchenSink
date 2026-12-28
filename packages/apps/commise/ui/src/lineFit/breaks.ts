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
