/**
 * @module lineFit/breaks — where a cooking line may break: the one spelling of the soft hyphen and of a word's end.
 */

/** Drawn only where a line breaks on it. */
export const SOFT_HYPHEN = '\u00ad';

/** Where a line may wrap: white space, and after a hyphen or a dash. Captured, so joining gives the text back. */
export const BREAKS = /(\s+|(?<=[-\u2013\u2014]))/u;
