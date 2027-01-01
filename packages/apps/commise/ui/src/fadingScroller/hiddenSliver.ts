/**
 * @module @commise/ui/fading-scroller — the half-line rule: at an edge of a scroller, a line of text that shows less
 * than half of its height is covered, so that no sliver of a line shows.
 *
 * @pattern Specification — one pure rule over line boxes, the same on web and native
 */

/** A vertical span, in px, from its top to its bottom. */
export interface LineSpan {
    readonly top: number;
    readonly bottom: number;
}

/** How much of each edge of the viewport to cover, in px. */
export interface EdgeCover {
    readonly top: number;
    readonly bottom: number;
}

/**
 * The cover one edge needs. A cover moves the edge inward, where it can cut a line beside the covered one to less than
 * half, so the sum repeats until nothing changes.
 *
 * @param lines - Each line as its distance past the edge, `[start, end]`, inward positive.
 */
function coverOf(lines: readonly (readonly [number, number])[]): number {
    let cover = 0;

    for (;;) {
        const next = lines.reduce((most, [start, end]) => {
            const shown = end - cover;

            return start < cover && shown > 0 && shown < (end - start) / 2 ? Math.max(most, Math.ceil(end)) : most;
        }, cover);

        if (next === cover) {
            return cover;
        }

        cover = next;
    }
}

/**
 * The cover each edge needs.
 *
 * @param view - The span of the content that the viewport shows.
 * @param lines - Every line of text, in the same coordinates as `view`.
 * @returns The px to cover at the top and at the bottom.
 */
export function hiddenSliver(view: LineSpan, lines: readonly LineSpan[]): EdgeCover {
    return {
        top: coverOf(lines.map(({ top, bottom }) => [top - view.top, bottom - view.top])),
        bottom: coverOf(lines.map(({ top, bottom }) => [view.bottom - bottom, view.bottom - top])),
    };
}
