/**
 * @module @commise/features-recipes/actions — the contract `StatementAnswerField`'s web and native leaves share (ADR-0095).
 */
import type { StatementSheetAction } from './sourceStatement.js';
import type { StatementFieldView } from './sourceStatementSheetModel.js';

/** Props for `StatementAnswerField`: the field an answer reveals, drawn from plain data. */
export interface StatementAnswerFieldProps {
    /** What the field draws. */
    readonly field: StatementFieldView;
    /** The change is in flight: the field cannot be used. */
    readonly busy: boolean;
    /** Report what the cook did: typed, or the requested focus was taken. */
    readonly dispatch: (action: StatementSheetAction) => void;
    /** The cook pressed the field's Done or Enter key. */
    readonly onConfirm: () => void;
}
