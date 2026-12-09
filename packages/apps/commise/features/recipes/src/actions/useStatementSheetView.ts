'use client';

/**
 * @module @commise/features-recipes/actions — `useStatementSheetView`: what the source-statement sheet draws, for the host
 * that owns the purpose (ADR-0095, ADR-0100). The sheet's leaves hold no purpose and no recipe state: the host says why the
 * sheet is asked, and gets back the plain data to render.
 *
 * @pattern Headless hook — the sheet's words and rows chosen from the copy, with no markup
 */
import { useMessages } from '@commise/i18n/react';

import { editorMessages } from '../editor/messages.js';
import { recipeActionMessages } from './messages.js';
import type { StatementSheetState, StatementSurface } from './sourceStatement.js';
import { sheetViewOf, type StatementSheetView } from './sourceStatementSheetModel.js';

/** What {@link useStatementSheetView} reads. */
export interface UseStatementSheetViewOptions {
    /** Why the sheet is asked: Publish, Make public, or one of the Source row's three sheets. */
    readonly surface: StatementSurface;
    /** What the cook has done in this opening. */
    readonly state: StatementSheetState;
    /** The recipe's source is confirmed already, so a web page and a book show the lock note too. Defaults to `false`. */
    readonly recipeConfirmed?: boolean;
    /** What to say when the last change failed, in place of the general failure (the slots-full refusal, a lock refusal). */
    readonly failureText?: string;
}

/**
 * The sheet's view.
 *
 * @param options - Why the sheet is asked and what the cook did.
 * @returns The plain data the sheet's leaves render.
 */
export function useStatementSheetView(options: UseStatementSheetViewOptions): StatementSheetView {
    const { sourceStatement: messages, visibility } = useMessages(recipeActionMessages);
    const { source } = useMessages(editorMessages);

    return sheetViewOf({
        surface: options.surface,
        state: options.state,
        messages,
        shared: { source, failure: options.failureText ?? visibility.error },
        ...(options.recipeConfirmed === undefined ? {} : { recipeConfirmed: options.recipeConfirmed }),
    });
}
