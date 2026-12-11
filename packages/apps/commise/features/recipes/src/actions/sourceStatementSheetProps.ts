/**
 * @module @commise/features-recipes/actions — the contract `SourceStatementSheet`'s web and native leaves share (ADR-0095).
 */
import type { StatementSheetAction } from './sourceStatement.js';
import type { StatementSheetView } from './sourceStatementSheetModel.js';

/**
 * Props for `SourceStatementSheet`: a pure render of the view the host built from the sheet's state. The state is held
 * by `useStatementSheet`, so the two leaves cannot differ about what a phase is.
 */
export interface SourceStatementSheetProps {
    /** Whether the sheet is shown; closed, it renders nothing. */
    readonly open: boolean;
    /** What it draws: plain data built by the host (`useStatementSheetView`), which owns why the sheet is asked. */
    readonly view: StatementSheetView;
    /** Report what the cook did. */
    readonly dispatch: (action: StatementSheetAction) => void;
    /** The cook pressed the confirm. */
    readonly onConfirm: () => void;
    /**
     * Keep as draft, or Cancel: nothing is sent. EVERY way out calls this (Close, Escape, the scrim, a swipe, Android Back),
     * and none does while the change is in flight.
     */
    readonly onDismiss: () => void;
    /**
     * The sheet has left the screen and focus is back where it was (the design-system `Sheet`'s `onDismissed`): a host whose
     * answer replaced the control that opened the sheet moves focus to the answer then, not while the sheet still holds it.
     */
    readonly onDismissed?: () => void;
}
