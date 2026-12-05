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
 * The facts the lift policy reads. Content counts as scrolling until both heights are known, which keeps the window foot
 * (the placement before this existed) until the panel has been measured.
 *
 * @param measures - The panel's measured heights.
 * @returns The sheet's facts.
 */
export function sheetFactsOf(measures: SheetSnackbarMeasures): SnackbarSheetFacts {
    const { footerHeight, panelHeight, contentHeight, viewportHeight } = measures;
    const measured = panelHeight > 0 && viewportHeight > 0;

    return {
        footerHeight,
        panelHeight,
        contentScrolls: !measured || contentHeight > viewportHeight + SCROLL_TOLERANCE,
    };
}
