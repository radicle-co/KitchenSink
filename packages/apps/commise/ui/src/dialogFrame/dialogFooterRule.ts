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

/** How far below the footer's height a pinned body may sit before it counts as the pass before the move, in dp. */
const FOOTER_SLACK_DP = 3;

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
 * @returns `true` when the footer is taller than half the card and content plus footer are taller than the card.
 */
export function dialogFooterScrolls({ card, content, footer }: DialogFooterMeasure): boolean {
    return isFooterUnpinned({ pinnedTop: 0, footer, frame: card }) && content + footer > card;
}

/** What {@link isBodyHeightBeforeMove} reads. */
export interface BodyHeightReport extends Omit<DialogFooterMeasure, 'card'> {
    /** Whether the footer has already moved into the scroller. */
    readonly footerScrolls: boolean;
    /** The height the body's scroller just reported. */
    readonly body: number;
}

/**
 * Whether a body height belongs to the pass before the footer moves. Pure.
 *
 * Pinned, the body is the card less the footer. A body below the content and more than 3 dp below the footer is the
 * card at its floor while the footer is about to move, and the next report has a different height. Reporting it would
 * make the field reveal host check a field against a height that is gone. A body within 3 dp of the footer's height
 * holds the field whole, so reporting it does no harm.
 *
 * @param report - The body height with the measures it is read against.
 * @returns `true` when the body height is to be skipped.
 */
export function isBodyHeightBeforeMove({ footerScrolls, body, content, footer }: BodyHeightReport): boolean {
    return !footerScrolls && body < content && footer - body > FOOTER_SLACK_DP;
}
