import { countGraphemes } from 'unicode-segmenter/grapheme';

/**
 * A line holding a ZWJ emoji (one grapheme, several code units), a real doneness cue, and exactly `graphemes`
 * user-perceived characters (AE6). Shared by the unit test and the Hermes check, so the phone engine counts the same
 * lines as Node. Needs `graphemes` of 25 or more.
 */
export function lineOfGraphemes(graphemes: number): string {
    const base = '👩‍🍳 Roast chicken for 40 minutes, until golden.';
    const missing = graphemes - countGraphemes(base);
    const padding = 'a '.repeat(Math.floor((missing - (missing % 2) * 3) / 2)) + (missing % 2 === 1 ? 'in ' : '');

    return base.replace('Roast ', `Roast ${padding}`);
}

/**
 * The lines the Hermes check counts graphemes of: the AE6 pair around the 160 limit, then one each of the hard cases.
 */
export const HERMES_GRAPHEME_ROWS = [lineOfGraphemes(160), lineOfGraphemes(161), 'é', '🇬🇧', '👩🏽‍🍳', '한국어', 'ﬁnely'];
