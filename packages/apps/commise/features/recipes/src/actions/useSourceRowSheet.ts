'use client';

/**
 * @module @commise/features-recipes/actions — `useSourceRowSheet`: the editor's Source row sheet (ADR-0100). Which of its
 * three purposes is open, what a confirmed answer does, and what the row owes the cook after a downgrade.
 *
 * @pattern Headless hook — the row sheet's state and commands, with no markup
 */
import type { SourceRowSheet } from '../form/sourceFieldProps.js';

import type { PrivateChoice } from './usePrivateChoice.js';
import type { StatementSheetBinding } from './useStatementSheet.js';
import { initialSheet, type StatementSurface, type StatementWrite } from './sourceStatement.js';

/** What {@link useSourceRowSheet} reads. */
export interface UseSourceRowSheetOptions {
    readonly locale: string;
    /** The recipe's source is confirmed already. */
    readonly recipeConfirmed: boolean;
    /** The private choice's facts: a downgrade makes the recipe private, so a cook with every slot used is refused. */
    readonly privateField: PrivateChoice['field'];
    /** The cook confirmed a usable answer: queue it into the save. */
    readonly answerRowStatement: (write: StatementWrite, sheet: SourceRowSheet) => void;
    /** What is said after a downgrade (`{answer}` is the new citation). */
    readonly announceTemplate: string;
    /** What the sheet says when every slot is used (`{total}` is the limit). */
    readonly slotsFullTemplate: string;
}

/** What {@link useSourceRowSheet} hands the host. */
export interface SourceRowSheetBinding {
    readonly open: boolean;
    readonly surface: StatementSurface;
    readonly binding: StatementSheetBinding;
    readonly failureText: string | undefined;
    readonly announcement: { readonly text: string; readonly n: number } | undefined;
    readonly focusSignal: number;
    readonly ask: (sheet: SourceRowSheet) => void;
    readonly dismiss: () => void;
    readonly dismissed: () => void;
}

/**
 * The Source row's sheet.
 *
 * @param options - The locale, the private facts and what to do with an answer.
 * @returns The sheet's state and the row's commands.
 */
export function useSourceRowSheet(options: UseSourceRowSheetOptions): SourceRowSheetBinding {
    void options;

    return {
        open: false,
        surface: 'firstAnswer',
        binding: { state: initialSheet(), dispatch: () => undefined, confirm: () => undefined, reset: () => undefined },
        failureText: undefined,
        announcement: undefined,
        focusSignal: 0,
        ask: () => undefined,
        dismiss: () => undefined,
        dismissed: () => undefined,
    };
}
