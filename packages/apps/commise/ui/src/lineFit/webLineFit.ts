/**
 * @module @commise/ui/line-fit/web — the web half of the line fit (CL-651). The server renders the page with no width to
 * measure, so the width test is left to CSS: the step down is a `font-size` that reads its container's width, and a word
 * that could be wider than a row is set apart so that it breaks, at its break points, only when it is.
 *
 * @pattern Policy — the same word widths as native, applied by CSS instead of by a measured row
 */
import { pxToRemUnit } from '../tokens/emit.js';
import { typeRole } from '../tokens/typography.js';
import { BREAKS } from './breaks.js';
import { HANGING_INDENT_MIN_EM, lineFaceOf, type LineRole } from './fitLine.js';
import { softHyphenate } from './softHyphenate.js';
import { widestWordEm, wordWidthEm } from './wordWidth.js';

/** A piece of a line: plain text, or one word that may have to break. */
export interface LineSegment {
    readonly text: string;
    readonly wide: boolean;
    /** Where the piece starts in the line, which names it among the line's pieces. */
    readonly start: number;
}

/** A CSS width in em of a role under a web text scale, which grows all text alike. Pure. */
export const lineEms = (widthPx: number, textScale: number, role: LineRole): number =>
    widthPx / (typeRole[role].size * textScale);

/**
 * The line cut at the words that could be wider than a row, which carry break points. Pure.
 *
 * @param text - The line.
 * @param wideEm - The widest word, in em, that the narrowest row the caller draws always holds.
 * @param role - The role the line is drawn in.
 * @returns The segments in order; joined and without break points they are the line.
 */
export function lineSegments(text: string, wideEm: number, role: LineRole): readonly LineSegment[] {
    const face = lineFaceOf(role);
    let start = 0;

    return text.split(BREAKS).reduce<LineSegment[]>((segments, word) => {
        const last = segments.at(-1);
        const at = start;
        start += word.length;

        if (wordWidthEm(word, face) > wideEm) {
            return [...segments, { text: softHyphenate(word, wideEm, face), wide: true, start: at }];
        }

        return last === undefined || last.wide
            ? [...segments, { text: word, wide: false, start: at }]
            : [...segments.slice(0, -1), { ...last, text: last.text + word }];
    }, []);
}

/**
 * The font size of a line row's query container, when a word is wider than 8 em: the row's container query counts its
 * hanging threshold in em of this size, so it asks for the widest word too. The line sets its own type size. Pure.
 *
 * @param text - The line.
 * @param role - The role the line has when its words fit.
 * @returns The size, or nothing when the class's own size already holds every word.
 */
export function hangingThresholdStyle(text: string, role: LineRole): { readonly fontSize: string } | undefined {
    const widestEm = widestWordEm(text, lineFaceOf(role));

    if (widestEm <= HANGING_INDENT_MIN_EM) {
        return undefined;
    }

    const rem = (widestEm * typeRole[role].size) / HANGING_INDENT_MIN_EM / 16;

    return { fontSize: `${String(Math.ceil(rem * 1000) / 1000)}rem` };
}

/**
 * The size and leading of a focus line: `readingLarge` while its widest word fits the width of the nearest size
 * container, `readingBody` when it does not. The width is in `rem`, never `em`, which inside `font-size` would mean the
 * size being set.
 *
 * @param text - The line.
 * @param inset - A CSS length: the room between the container's width and the width the words are drawn in.
 * @returns The two style values.
 */
export function stepDownStyle(
    text: string,
    inset = '0rem',
): { readonly fontSize: string; readonly lineHeight: string } {
    const widestEm = widestWordEm(text, lineFaceOf('readingLarge'));
    const { readingBody: body, readingLarge: large } = typeRole;
    // Rounded up, so a rounded width never calls a word that is too wide a fit.
    const widestRem = (Math.ceil((widestEm * large.size * 100) / 16) / 100).toFixed(2);
    // Negative once the word is wider than the container, so the clamp takes its floor.
    const spare = `calc((100cqi - ${inset} - ${widestRem}rem + 0.01px) * 1000)`;
    const stepped = (from: number, to: number): string => `clamp(${pxToRemUnit(from)}, ${spare}, ${pxToRemUnit(to)})`;

    return { fontSize: stepped(body.size, large.size), lineHeight: stepped(body.lineHeight, large.lineHeight) };
}
