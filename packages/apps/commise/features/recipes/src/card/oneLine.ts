/**
 * @module @commise/features-recipes/card — the height of a native card's one-line rows.
 *
 * A native row cannot clip by `:empty` or a container query, so a "one line" row is a wrapping row with a FIXED height
 * that hides the second line (`buildSpec.md` §4.1: items drop from the end). That height used to be 24 for every row.
 * At the OS's largest font scale the text is twice as tall as that, so the text tops and the badges clipped (A-028),
 * and at the default scale a 14 pt meta line (19.6 pt tall) left 4 pt of a dropped item showing under it (W-06). The
 * height is therefore exactly the line the row holds, scaled by the font scale.
 *
 * Pure.
 */
import { badgeHeightOf } from '@commise/ui/badge-box';
import { lineHeightPx } from '@commise/ui/scale';
import { scaledTypeSize } from '@commise/ui/scaled-type';

/**
 * The `meta` leading (14 pt text), in points. It is the scale's raw value, not `nativeTokens.type.meta.lineHeight`: on
 * iOS that projection sits 0.001 above the pixel grid (react/react-native#58970) and `ceil` would add a whole point.
 */
const META_LEADING = lineHeightPx[14];

/**
 * The height of a row of `meta` text and 16 pt icons, at an OS font scale.
 *
 * @param fontScale - The OS font scale (`useWindowDimensions().fontScale`).
 * @returns The height, in points, rounded up so the text is never clipped.
 */
export function metaLineHeightOf(fontScale: number): number {
    return Math.ceil(META_LEADING * fontScale);
}

/**
 * The height of a row that holds a badge (difficulty, status) beside `meta` text (the rating, "No ratings yet"). The
 * badge's box is the design system's (`@commise/ui/badge-box`). The status badge's word stops growing at the 2× cap,
 * but the difficulty badge's word is not on the capped `Text` yet and grows with the system scale, so it sets the row.
 * When it ports, its term becomes `badgeHeightOf(Math.min(fontScale, FONT_SCALE_CAP))`.
 *
 * @param fontScale - The OS font scale.
 * @returns The height, in points: the taller of the badge and the meta text.
 */
export function badgeLineHeightOf(fontScale: number): number {
    return Math.max(badgeHeightOf(fontScale), metaLineHeightOf(fontScale));
}

/** The native row's thumbnail, a fixed 80 x 80 pt (an image is not text, so it does not grow), in the card and its skeleton. */
export const ROW_THUMBNAIL_SIZE = 80;

/** How many drawn title sizes the native row's text column keeps as its minimum (#558). */
const ROW_TEXT_MIN_TITLES = 7;

/**
 * The least width a native row's text column keeps before the row wraps it under the thumbnail: 7 times the title's size as
 * drawn at the OS font scale (grown at most 2x, as the title is), and never more than the width of the line it sits in.
 * Beyond 2x (iOS accessibility sizes) the title is drawn larger than this counts; the minimum stays at 2x on purpose. Pure.
 *
 * @param fontScale - The OS font scale (`useWindowDimensions().fontScale`).
 * @param availableWidth - The measured width of the line the column sits in, once known: the clamp Yoga cannot do for a `minWidth`.
 * @returns The minimum width, in points.
 */
export function rowTextMinWidthOf(fontScale: number, availableWidth?: number): number {
    const minimum = ROW_TEXT_MIN_TITLES * scaledTypeSize('cardTitle', fontScale).fontSize;

    return availableWidth === undefined ? minimum : Math.min(minimum, availableWidth);
}
