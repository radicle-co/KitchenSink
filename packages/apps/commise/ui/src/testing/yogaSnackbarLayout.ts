/**
 * @module testing/yogaSnackbarLayout — where a rendered native snackbar's parts land, laid out by `yogaPageLayout.ts`.
 */
import { layOutPage, type LaidOutBox } from './yogaPageLayout.js';

/** What the layout reads: the parts of the bar, as rendered. */
export interface SnackbarParts {
    /** The bar: the row that wraps. */
    readonly bar: HTMLElement;
    /** The box around the message. */
    readonly messageBox: HTMLElement;
    /** Undo's frame: the touch target. */
    readonly actionFrame: HTMLElement;
}

/** The result. */
export interface SnackbarLayout {
    readonly bar: LaidOutBox;
    readonly messageBox: LaidOutBox;
    /** The action's frame, in the bar's coordinates. */
    readonly actionFrame: LaidOutBox;
}

/**
 * Lays the bar out the way React Native's Yoga would, in a container of the given width.
 *
 * @sideEffect Creates and frees native Yoga nodes, and reads font files.
 * @param parts - The rendered parts.
 * @param barWidth - The width the bar is given, in points.
 * @returns Where the message box and Undo's frame land.
 */
export function layOutSnackbar(parts: SnackbarParts, barWidth: number): SnackbarLayout {
    const boxOf = layOutPage(parts.bar, { width: barWidth });

    return { bar: boxOf(parts.bar), messageBox: boxOf(parts.messageBox), actionFrame: boxOf(parts.actionFrame) };
}
