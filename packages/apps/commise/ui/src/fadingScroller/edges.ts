/**
 * @module @commise/ui/fading-scroller — what each edge of a scroller draws, the same on web and native: a fade while
 * more content lies past it, in the colour of the area under it, and the cover of the half-line rule.
 *
 * @pattern Specification — one pure rule over the viewport, the line boxes and the area boxes
 */
import { scrollExtentOf } from '../horizontalScroller/scrollHint.js';
import { hiddenSliver, type LineSpan } from './hiddenSliver.js';
import type { ScrollerGround } from './props.js';

/**
 * The fade's length (spec sections 4 and 15): 28px or 1.25rem, whichever is more, and 12px after a covered line, or the
 * last whole line turns pale.
 */
export const FADE = { minPx: 28, rem: 1.25, afterCoverPx: 12 } as const;

/** The fade's length in points, where a rem is `remPx`. Pure. */
export function fadeLength(cover: number, remPx: number): number {
    return cover > 0 ? FADE.afterCoverPx : Math.max(FADE.minPx, FADE.rem * remPx);
}

/** The fade's length as CSS: the rule of `fadeLength`, with the browser's own rem. */
export function fadeLengthCss(cover: number): string {
    return cover > 0 ? `${String(FADE.afterCoverPx)}px` : `max(${String(FADE.minPx)}px, ${String(FADE.rem)}rem)`;
}

/** An area's box in the content, and the colour role of its ground. */
export interface AreaSpan extends LineSpan {
    readonly ground: ScrollerGround;
}

/** One edge: the ground it takes its colour from, and the px of it to cover whole. */
export interface Edge {
    readonly ground: ScrollerGround;
    readonly cover: number;
}

export interface Edges {
    /** Whether the content is taller than the viewport. */
    readonly scrolls: boolean;
    readonly top: Edge | null;
    readonly bottom: Edge | null;
}

export const NO_EDGES: Edges = { scrolls: false, top: null, bottom: null };

export interface Resting {
    readonly offset: number;
    readonly viewport: number;
    readonly content: number;
}

/** Half a px: a border that lies on an edge belongs to the area on the viewport's side. */
const HAIR = 0.5;

function edgeOf(areas: readonly AreaSpan[], at: number, cover: number): Edge | null {
    const area = areas.find(({ top, bottom }) => top <= at && at < bottom);

    return area === undefined ? null : { ground: area.ground, cover };
}

/**
 * The two edges.
 *
 * @param view - Where the scroller rests.
 * @param lines - Every line of text, in content coordinates.
 * @param areas - Every area, in content coordinates.
 * @returns What each edge draws; `null` for an edge that draws nothing.
 */
export function edgesOf(
    { offset, viewport, content }: Resting,
    lines: readonly LineSpan[],
    areas: readonly AreaSpan[],
): Edges {
    const { overflows, atStart, atEnd } = scrollExtentOf({ startOffset: offset, viewport, content });
    const cover = hiddenSliver({ top: offset, bottom: offset + viewport }, lines);

    return {
        scrolls: overflows,
        top: overflows && !atStart ? edgeOf(areas, offset + HAIR, cover.top) : null,
        bottom: overflows && !atEnd ? edgeOf(areas, offset + viewport - HAIR, cover.bottom) : null,
    };
}

/** Whether two answers draw the same thing. */
export function sameEdges(a: Edges, b: Edges): boolean {
    const same = (x: Edge | null, y: Edge | null): boolean => x?.ground === y?.ground && x?.cover === y?.cover;

    return a.scrolls === b.scrolls && same(a.top, b.top) && same(a.bottom, b.bottom);
}
