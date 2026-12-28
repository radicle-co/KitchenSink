/**
 * @module @commise/ui/snackbar — what the showing snackbar covers, as pure rules both platforms read (plan 0014, #642,
 * WCAG 2.4.11). The web and native hosts measure; these decide.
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
