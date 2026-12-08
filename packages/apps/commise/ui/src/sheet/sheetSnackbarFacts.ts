/**
 * @module @commise/ui/sheet — what a native sheet tells its window's snackbar outlet: the raw heights its panel measures,
 * and the facts the lift policy (`snackbarLiftOf`) reads from them.
 */
import type { SnackbarSheetFacts } from '../snackbar/snackbarLift.js';

/** The heights a panel measures, in dp; 0 until the panel has reported one. */
export interface SheetSnackbarMeasures {
    /** The footer's, bottom inset included; 0 when there is none. */
    readonly footerHeight: number;
    /** The panel frame's, from the window's foot, bottom inset included. */
    readonly panelHeight: number;
    /** The scrolled content's height. */
    readonly contentHeight: number;
    /** The scroll region's visible height. */
    readonly viewportHeight: number;
}

/** No measure yet. */
export const NO_MEASURES: SheetSnackbarMeasures = {
    footerHeight: 0,
    panelHeight: 0,
    contentHeight: 0,
    viewportHeight: 0,
};

/** Under this many dp of overflow the content does not scroll in any way a cook can feel (sub-pixel rounding). */
const SCROLL_TOLERANCE = 1;

/**
 * The facts the lift policy reads. The sheet counts as measured once the panel and the scroll region have both
 * reported; until then a snackbar waits, unseen.
 *
 * With the keyboard shown the panel's bottom is not the window foot, so the sheet reports itself as scrolling and
 * measured: the snackbar keeps the window foot (or a footer), as before the menu rule existed.
 *
 * @param measures - The panel's measured heights.
 * @param keyboardShown - Whether the on-screen keyboard is up.
 * @returns The sheet's facts.
 */
export function sheetFactsOf(measures: SheetSnackbarMeasures, keyboardShown = false): SnackbarSheetFacts {
    const { footerHeight, panelHeight, contentHeight, viewportHeight } = measures;

    if (keyboardShown) {
        return { footerHeight, panelHeight: 0, measured: true, contentScrolls: true };
    }

    return {
        footerHeight,
        panelHeight,
        measured: panelHeight > 0 && viewportHeight > 0,
        contentScrolls: contentHeight > viewportHeight + SCROLL_TOLERANCE,
    };
}
