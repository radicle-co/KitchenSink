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

/** The px of `line` that show at an edge it crosses, when they are less than half of it; else none. */
function sliverOf(line: LineSpan, shown: number): number {
    const height = line.bottom - line.top;

    return shown > 0 && shown < height / 2 ? Math.ceil(shown) : 0;
}

/**
 * The cover each edge needs.
 *
 * @param view - The span of the content that the viewport shows.
 * @param lines - Every line of text, in the same coordinates as `view`.
 * @returns The px to cover at the top and at the bottom.
 */
export function hiddenSliver(view: LineSpan, lines: readonly LineSpan[]): EdgeCover {
    let top = 0;
    let bottom = 0;

    for (const line of lines) {
        if (line.top < view.top) {
            top = Math.max(top, sliverOf(line, line.bottom - view.top));
        }

        if (line.bottom > view.bottom) {
            bottom = Math.max(bottom, sliverOf(line, view.bottom - line.top));
        }
    }

    return { top, bottom };
}
