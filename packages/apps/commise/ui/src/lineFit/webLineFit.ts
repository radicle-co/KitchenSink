/**
 * @module @commise/ui/line-fit/web — the web half of the line fit (CL-651). The server renders the page with no width to
 * measure, so the width test is left to CSS: the step down is a `font-size` that reads its container's width, and a word
 * that could be wider than a row is set apart so that it breaks, at a soft hyphen, only when it is.
 *
 * @pattern Policy — the same word widths as native, applied by CSS instead of by a measured row
 */
import { pxToRemUnit } from '../tokens/emit.js';
import { typeRole } from '../tokens/typography.js';
import { BREAKS } from './fitLine.js';
import { softHyphenate } from './softHyphenate.js';
import { wordWidthEm } from './wordWidth.js';

/**
 * A word wider than this is set apart. The narrowest row, 320 CSS px at 200% text, holds 6.5 em of `readingBody`, so
 * no narrower word can need a break.
 */
const WIDE_WORD_EM = 6;

/** A piece of a line: plain text, or one word that may have to break. */
export interface LineSegment {
    readonly text: string;
    readonly wide: boolean;
}

/**
 * The line cut at the words that could be wider than a row, which carry soft hyphens. Pure.
 *
 * @param text - The line.
 * @returns The segments in order; joined and without soft hyphens they are the line.
 */
export function lineSegments(text: string): readonly LineSegment[] {
    return text.split(BREAKS).reduce<LineSegment[]>((segments, word) => {
        const last = segments.at(-1);

        if (wordWidthEm(word) > WIDE_WORD_EM) {
            return [...segments, { text: softHyphenate(word, WIDE_WORD_EM), wide: true }];
        }

        return last === undefined || last.wide
            ? [...segments, { text: word, wide: false }]
            : [...segments.slice(0, -1), { text: last.text + word, wide: false }];
    }, []);
}

/**
 * The size and leading of a focus line: `readingLarge` while its widest word fits the width of the nearest size
 * container, `readingBody` when it does not. The width is in `rem`, never `em`, which inside `font-size` would mean the
 * size being set.
 *
 * @param text - The line.
 * @param insetRem - Padding between the container and the text, both sides together.
 * @returns The two style values.
 */
export function stepDownStyle(text: string, insetRem = 0): { readonly fontSize: string; readonly lineHeight: string } {
    const widestEm = Math.max(0, ...text.split(BREAKS).map(wordWidthEm));
    const { readingBody: body, readingLarge: large } = typeRole;
    // Rounded up, so a rounded width never calls a word that is too wide a fit.
    const widestRem = (Math.ceil((widestEm * large.size * 100) / 16) / 100).toFixed(2);
    // Negative once the word is wider than the container, so the clamp takes its floor.
    const inset = insetRem === 0 ? '' : ` - ${String(insetRem)}rem`;
    const spare = `calc((100cqi${inset} - ${widestRem}rem + 0.01px) * 1000)`;
    const stepped = (from: number, to: number): string => `clamp(${pxToRemUnit(from)}, ${spare}, ${pxToRemUnit(to)})`;

    return { fontSize: stepped(body.size, large.size), lineHeight: stepped(body.lineHeight, large.lineHeight) };
}
