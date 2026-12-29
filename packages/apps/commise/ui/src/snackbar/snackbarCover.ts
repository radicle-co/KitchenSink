/**
 * @module @commise/ui/snackbar — what the showing snackbar covers, as pure rules (plan 0014, #642,
 * WCAG 2.4.11). A host measures; these decide.
 *
 * @pattern Specification — pure predicates and sizes over measured boxes
 */
import { FOCUS_RING_OFFSET_PX, FOCUS_RING_WIDTH_PX } from '../focusRing/focusRingClass.js';
import { spacing } from '../tokens/scale.js';
import { SNACKBAR_GAP } from './props.js';

/** The edges of a measured box, in the window's px or dp. A `DOMRect` is one. */
export interface CoverRect {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
    readonly right: number;
}

/** The room kept between a focused control and the bar: its ring, then the house gap (designer D107). */
const CLEARANCE_ABOVE_BAR = FOCUS_RING_WIDTH_PX + FOCUS_RING_OFFSET_PX + spacing[2];

/**
 * The height at the foot of a page that the snackbar takes: the bar, the gap under it, and the clearance above it.
 *
 * @param barHeight - The bar's measured height; 0 when nothing is drawn.
 * @returns That height, or 0 for an empty region.
 */
export function blockOf(barHeight: number): number {
    return barHeight > 0 ? barHeight + SNACKBAR_GAP + CLEARANCE_ABOVE_BAR : 0;
}

/**
 * How much of a scroller's foot the bar takes: from the clearance above the bar down to the scroller's bottom.
 *
 * @param scrollerBottom - The scroller's bottom edge, in the bar's coordinates.
 * @param bar - The bar's box, or `null` when none shows.
 * @returns That height, never negative; 0 with no bar or an empty one.
 */
export function coverOf(scrollerBottom: number, bar: CoverRect | null): number {
    return bar === null || bar.bottom <= bar.top ? 0 : Math.max(0, scrollerBottom - (bar.top - CLEARANCE_ABOVE_BAR));
}

/**
 * Whether the bar lies over any part of a box, on both axes. Touching edges do not cover, and an empty bar covers
 * nothing.
 *
 * @param rect - The box, for example a focused control's.
 * @param bar - The bar's box.
 * @returns True when the two intersect.
 */
export function coveredByBar(rect: CoverRect, bar: CoverRect): boolean {
    return (
        bar.bottom > bar.top &&
        bar.right > bar.left &&
        rect.top < bar.bottom &&
        rect.bottom > bar.top &&
        rect.left < bar.right &&
        rect.right > bar.left
    );
}

/**
 * Whether a box, for example a focused control's, needs moving: it lies under the bar or within the clearance above it,
 * where its focus ring and the house gap would not fit (designer D107).
 *
 * @param rect - The box.
 * @param bar - The bar's box.
 * @returns True when the box meets the bar raised by the clearance. An empty bar needs none.
 */
export function needsClearance(rect: CoverRect, bar: CoverRect): boolean {
    return (
        bar.bottom > bar.top &&
        coveredByBar(rect, {
            top: bar.top - CLEARANCE_ABOVE_BAR,
            bottom: bar.bottom,
            left: bar.left,
            right: bar.right,
        })
    );
}

/** One scroller as measured, for {@link nextSnackbarRoom}. */
export interface SnackbarRoomInput {
    /** The room the scroller holds now. */
    readonly held: number;
    /** The block the showing bar takes ({@link blockOf}); 0 once it is gone. */
    readonly block: number;
    /** The scroll offset. */
    readonly offset: number;
    /** The scroller's own visible height. */
    readonly viewport: number;
    /** The scrollable height, INCLUDING the held room. */
    readonly contentHeight: number;
    /** The bar covers the control that needs revealing ({@link needsClearance}). */
    readonly controlCovered: boolean;
    /** The bar covers some of the scroller's content ({@link coveredByBar}). */
    readonly contentCovered: boolean;
}

/**
 * The room a scroller adds at its end. It is added on demand, so a page that ends above the bar never shifts (AE6), and
 * it is never taken back while on screen, so the scroll offset never clamps and the content does not jump (AE10).
 *
 * @param input - The scroller as measured.
 * @returns The block when the page overflows or the bar covers it, else 0, but never less than the held room in view.
 */
export function nextSnackbarRoom({
    held,
    block,
    offset,
    viewport,
    contentHeight,
    controlCovered,
    contentCovered,
}: SnackbarRoomInput): number {
    const content = contentHeight - held;
    const demanded = content > viewport || controlCovered || contentCovered;
    const inView = Math.min(Math.max(offset + viewport - content, 0), held);

    return Math.max(demanded ? block : 0, inView);
}
