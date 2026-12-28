/**
 * @module @commise/ui/dialog-frame — the dialog card's footer rule (`docs/design/compactHeightLayout.md` §3.1 and §9.2).
 *
 * The footer stays pinned under the body until it is taller than half the card AND the card does not show everything.
 * The first half is the house rule `isFooterUnpinned` with nothing pinned above the scroller (the title scrolls). The
 * second half is the dialog's own: a short confirm dialog is as tall as its content, so its footer is over half of its
 * own card, and moving it would change nothing that a person sees. A card that fits is always 2 dp above the sum of its
 * content and footer, because its height includes two 1 dp borders, so the decision cannot flip back once it has moved.
 *
 * @pattern Specification — two pure predicates over measured heights, fed by the card's `onLayout` reports
 */
import { isFooterUnpinned } from '../layout/pinnedFooter.js';

/** The card's two 1 dp borders, rounded up for whole device pixels, in dp. */
const CARD_BORDERS_DP = 3;

/** The heights the footer rule reads, in dp. `0` means not measured yet. */
export interface DialogFooterMeasure {
    /** The card, with its borders. */
    readonly card: number;
    /** The title and the children, without the footer. */
    readonly content: number;
    /** The footer, with its padding. */
    readonly footer: number;
}

/**
 * Whether the footer is the last item of the scroller instead of pinned under it. Pure.
 *
 * @param measure - The measured heights.
 * @returns `true` when the footer moves into the scroller.
 */
export function dialogFooterScrolls({ card, content, footer }: DialogFooterMeasure): boolean {
    return isFooterUnpinned({ pinnedTop: 0, footer, frame: card }) && content + footer > card;
}

/** What {@link isBodyHeightBeforeMove} reads. */
interface BodyHeightReport extends Omit<DialogFooterMeasure, 'card'> {
    /** Whether the footer has already moved into the scroller. */
    readonly footerScrolls: boolean;
    /** The height the body's scroller just reported. */
    readonly body: number;
}

/**
 * Whether a body height belongs to the pass before the footer moves. Pure.
 *
 * Pinned, the body is the card less the footer and the card's borders. A body whose card would already move the footer
 * is the card at its floor in the middle of the move: the next report has a different height, and reporting this one
 * would make the field reveal host check a field against a height that is gone. It is the one rule
 * ({@link dialogFooterScrolls}) read at the card that body implies, so the two cannot disagree.
 *
 * @param report - The body height with the measures it is read against.
 * @returns `true` when the body height is to be skipped.
 */
export function isBodyHeightBeforeMove({ footerScrolls, body, content, footer }: BodyHeightReport): boolean {
    return !footerScrolls && dialogFooterScrolls({ card: body + footer + CARD_BORDERS_DP, content, footer });
}
