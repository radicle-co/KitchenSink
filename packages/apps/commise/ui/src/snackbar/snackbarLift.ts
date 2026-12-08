/**
 * @module @commise/ui/snackbar — where a snackbar sits inside an open sheet (designer's ruling, M566 group 1).
 *
 * The snackbar clears whatever sits at the window's foot and cannot scroll, and never moves a row:
 * - a pinned footer: one gap above the footer's top (D78);
 * - content that does not scroll (a menu sheet): one gap above the panel's top edge, over the scrim;
 * - content that scrolls, no footer: one gap above the window foot (D78, D84);
 * - when the space above a non-scrolling panel cannot hold the snackbar, it is HELD (designer's G6 final ruling): kept
 *   measured but unseen, with its timer paused, until the sheet closes or room appears. No position clears the rows.
 * Where the choice needs the snackbar's height and it is not measured yet, it is hidden, never drawn at a lift of 0.
 *
 * Pure. Every height is in dp and every lift counts from the window's foot.
 *
 * @pattern Specification — a pure predicate-and-pick over measured facts, used by the snackbar outlet (Mediator)
 */
import { SNACKBAR_GAP } from './props.js';

/** What the sheet reports about itself; the rest of {@link SnackbarLiftInput} comes from the window and the snackbar. */
export interface SnackbarSheetFacts {
    /** A pinned footer's height at the window's foot, bottom inset included; 0 when none. */
    readonly footerHeight: number;
    /** The panel's height from the window's foot, bottom inset included. */
    readonly panelHeight: number;
    /** Whether the sheet has reported its heights. Until it has, no placement beyond a footer's can be told. */
    readonly measured: boolean;
    /** Whether the content scrolls at the sheet's current size. */
    readonly contentScrolls: boolean;
}

/** Everything the policy reads. */
export interface SnackbarLiftInput extends SnackbarSheetFacts {
    readonly windowHeight: number;
    readonly topInset: number;
    readonly bottomInset: number;
    /** The snackbar's measured height, or `undefined` before it is measured. */
    readonly snackbarHeight: number | undefined;
}

/** The placement: a lift from the window's foot, or an offset from its top. */
export type SnackbarLift =
    | { readonly kind: 'aboveFooter' | 'abovePanel' | 'windowFoot'; readonly lift: number }
    /** No room above a non-scrolling panel: the snackbar stays mounted and measured, but unseen, and its timer is paused. */
    | { readonly kind: 'held' }
    /** Not measured yet: unseen for a frame, and not paused. */
    | { readonly kind: 'hidden' };

/** A sheet that reports nothing (a dialog, a window with no sheet) keeps the window foot. */
export const NO_SHEET_FACTS: SnackbarSheetFacts = {
    footerHeight: 0,
    panelHeight: 0,
    measured: true,
    contentScrolls: true,
};

/**
 * Where the snackbar sits.
 *
 * @param input - The sheet's facts, the window's size and insets, and the snackbar's measured height.
 * @returns The placement.
 */
export function snackbarLiftOf(input: SnackbarLiftInput): SnackbarLift {
    const { footerHeight, panelHeight, measured, contentScrolls, windowHeight, topInset, bottomInset, snackbarHeight } =
        input;

    if (footerHeight > 0) {
        return { kind: 'aboveFooter', lift: footerHeight + SNACKBAR_GAP };
    }

    // The sheet has not reported: a snackbar already showing waits, unseen, rather than sit over a row at the window foot.
    if (!measured) {
        return { kind: 'hidden' };
    }

    if (contentScrolls) {
        return { kind: 'windowFoot', lift: bottomInset + SNACKBAR_GAP };
    }

    // Only this decision reads the snackbar's height; the cases above are the same whatever it is.
    if (snackbarHeight === undefined) {
        return { kind: 'hidden' };
    }

    if (windowHeight - panelHeight >= snackbarHeight + SNACKBAR_GAP + topInset) {
        return { kind: 'abovePanel', lift: panelHeight + SNACKBAR_GAP };
    }

    return { kind: 'held' };
}
