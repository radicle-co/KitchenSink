'use client';

/**
 * @module @commise/features-recipes/actions — `useSourceRowSheet`: the editor's Source row sheet (ADR-0100). Which of its
 * three purposes is open, what a confirmed answer does, and what the row owes the cook after a downgrade.
 *
 * @pattern Headless hook — the row sheet's state and commands, with no markup
 */
import { fillTemplate } from '@commise/i18n';
import { useState } from 'react';

import type { SourceRowSheet } from '../form/sourceFieldProps.js';
import { useLastDefined } from '../hooks/useLastDefined.js';

import { recipePrivateChoice } from './recipePrivateGate.js';
import type { StatementWrite } from './sourceStatement.js';
import type { StatementSheetView } from './sourceStatementSheetModel.js';
import type { PrivateChoice } from './usePrivateChoice.js';
import { useStatementSheet, type StatementSheetBinding } from './useStatementSheet.js';
import { useStatementSheetView } from './useStatementSheetView.js';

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
    /** What the sheet draws for the purpose that is open. */
    readonly view: StatementSheetView;
    readonly binding: StatementSheetBinding;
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
 * @sideEffect Calls `answerRowStatement` for a confirmed answer that is not refused.
 */
export function useSourceRowSheet(options: UseSourceRowSheetOptions): SourceRowSheetBinding {
    const { privateField, answerRowStatement, announceTemplate, slotsFullTemplate } = options;
    const [sheet, setSheet] = useState<SourceRowSheet | undefined>(undefined);
    const [announcement, setAnnouncement] = useState<{ readonly text: string; readonly n: number } | undefined>(
        undefined,
    );
    // The downgrade's focus waits for the sheet to leave: the cook's focus is on its Confirm until then, and focus never moves from there.
    const [focusSignal, setFocusSignal] = useState(0);
    // Kept while the sheet leaves, so its words do not change under its own animation. One source for the sheet's words and its record.
    const purpose = useLastDefined(sheet) ?? 'firstAnswer';
    const binding = useStatementSheet({
        locale: options.locale,
        surface: purpose,
        recipeConfirmed: options.recipeConfirmed,
        onAnswer: (write) => {
            if (sheet === undefined) {
                return;
            }

            // AE19: a downgrade makes the recipe private, and a cook with every slot used is told here, before anything is sent.
            if (
                sheet === 'downgrade' &&
                recipePrivateChoice(privateField.facts, privateField.heldVisibility, write.visibility) === 'slotsFull'
            ) {
                binding.dispatch({ type: 'failed' });

                return;
            }

            answerRowStatement(write, sheet);
            setSheet(undefined);

            const { statement } = write;

            if (sheet === 'downgrade' && statement !== undefined && 'citation' in statement) {
                setAnnouncement((previous) => ({
                    text: fillTemplate(announceTemplate, { answer: statement.citation }),
                    n: (previous?.n ?? 0) + 1,
                }));
            }
        },
    });
    const { standing } = privateField.facts;

    const view = useStatementSheetView({
        surface: purpose,
        state: binding.state,
        recipeConfirmed: options.recipeConfirmed,
        ...(standing.kind === 'full'
            ? { failureText: fillTemplate(slotsFullTemplate, { total: standing.limit }) }
            : {}),
    });

    return {
        open: sheet !== undefined,
        view,
        binding,
        announcement,
        focusSignal,
        ask: (next) => {
            binding.reset();
            setSheet(next);
        },
        dismiss: () => {
            setSheet(undefined);
            binding.reset();
        },
        dismissed: () => {
            setFocusSignal(announcement?.n ?? 0);
        },
    };
}
