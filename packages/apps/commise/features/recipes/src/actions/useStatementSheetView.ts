/**
 * @module @commise/features-recipes/actions — `useStatementSheetView` (stub).
 */
import type { StatementSurface, StatementSheetState } from './sourceStatement.js';
import type { StatementSheetView } from './sourceStatementSheetModel.js';

/** What {@link useStatementSheetView} reads. */
export interface UseStatementSheetViewOptions {
    readonly surface: StatementSurface;
    readonly state: StatementSheetState;
    readonly recipeConfirmed?: boolean;
    readonly failureText?: string;
}

/**
 * The sheet's view.
 *
 * @param options - Why it is asked and what the cook did.
 */
export function useStatementSheetView(options: UseStatementSheetViewOptions): StatementSheetView {
    return {
        body: undefined,
        options: [],
        value: options.state.answer,
        field: undefined,
        confirmLabel: '',
        dismissLabel: '',
        confirmRefused: false,
        busy: false,
        errorText: undefined,
    };
}
