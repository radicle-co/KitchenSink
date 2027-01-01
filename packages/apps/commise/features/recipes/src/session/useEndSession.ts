'use client';

/**
 * @module useEndSession — "End this session" with its Undo, for every surface that offers it. The host holds it, not
 * the card the control stands on: that card is gone when the cook presses Undo. Nothing here ends with the host either,
 * so the app-wide snackbar can still undo after a page change.
 *
 * @pattern Command — End and Undo are kept-store commands.
 * @pattern Memento — Undo carries the copy of what End removed.
 * @pattern Mediator — the hook stands between the kept store and the snackbar, so neither knows the other.
 */
import { commonMessages } from '@commise/features-core/common';
import { pluralOf } from '@commise/i18n';
import { useLocale, useMessages } from '@commise/i18n/react';
import { useSnackbar } from '@commise/ui/snackbar';
import { TIMER_LIMIT } from '@kitchensink/cooking-core';
import { useState } from 'react';

import { useKeptSession } from './kept/KeptSessionContext.js';
import type { EndedSnapshot } from './kept/keptCommands.js';
import { endSessionMessages } from './messages.js';

/** What the last Undo that ran to an end did. */
export interface UndoneEnd {
    readonly recipeId: string;
    /** `skipped`: a newer session of the recipe exists, so nothing was written. */
    readonly result: 'restored' | 'skipped';
    /** What the host's live region says about it; `undefined` when the result shows by itself. */
    readonly announcement: string | undefined;
    /** Counts the Undos of this host, so two equal results are two events. */
    readonly occurrence: number;
}

export interface EndSession {
    /**
     * Removes the recipe's session and timers, then offers the Undo. Answers `true` when the recipe has no cooking
     * session any more, also when another tab ended it.
     */
    readonly end: (recipeId: string) => Promise<boolean>;
    /** The words of the End control: it counts every kept timer of the recipe, because End removes them all. */
    readonly endLabelOf: (recipeId: string) => string;
    /** The same for a narrow control: the words it shows, and its spoken name, which holds them. */
    readonly shortEndOf: (recipeId: string) => {
        readonly label: string;
        readonly lastLabel: string;
        readonly accessibilityLabel: string;
    };
    /** `undefined` until an Undo restores or is skipped. A refused Undo is still open, so it sets nothing. */
    readonly undone: UndoneEnd | undefined;
}

/**
 * End and Undo over the cook's kept record.
 *
 * @param onUndoPress - Runs inside the press on Undo, before anything is awaited: a browser lets only a press make the
 *   alarm sound ready.
 * @returns The End command, its words and what the last Undo did.
 * @throws {Error} Outside a `RecipeServicesTree` or a `SnackbarHost`.
 * @sideEffect Writes the kept record and shows snackbars.
 */
export function useEndSession(onUndoPress?: (recipeId: string) => void): EndSession {
    const { kept, doc } = useKeptSession();
    const snackbar = useSnackbar();
    const copy = useMessages(endSessionMessages);
    const { undo } = useMessages(commonMessages);
    const locale = useLocale();
    const [undone, setUndone] = useState<UndoneEnd>();

    const record = (recipeId: string, result: UndoneEnd['result'], announcement?: string): void => {
        setUndone((last) => ({ recipeId, result, announcement, occurrence: (last?.occurrence ?? 0) + 1 }));
    };

    function offerUndo(message: string, snapshot: EndedSnapshot): void {
        snackbar.show({
            message,
            action: {
                label: undo,
                onAction: () => {
                    onUndoPress?.(snapshot.recipeId);
                    void restore(snapshot);
                },
            },
        });
    }

    async function restore(snapshot: EndedSnapshot): Promise<void> {
        const { recipeId } = snapshot;
        const outcome = await kept.dispatch({ type: 'restoreSession', snapshot, limit: TIMER_LIMIT });

        if (outcome.kind === 'applied') {
            record(recipeId, 'restored');
        } else if (outcome.kind === 'refused') {
            // Not used up: the same copy is offered again, for a whole snackbar's time.
            offerUndo(copy.limitUndoOne, snapshot);
        } else {
            // A write that did not happen leaves the snapshot as it was, so another tab's session may be news here.
            await kept.reread();

            // The store also answers `unchanged` for a write it dropped, as after sign-out.
            if (holdsSession(recipeId)) {
                record(recipeId, 'skipped', copy.restoreSkipped);
            }
        }
    }

    const holdsSession = (recipeId: string): boolean => {
        const now = kept.getSnapshot();

        return (
            now.status === 'ready' &&
            Object.hasOwn(now.doc.entries, recipeId) &&
            now.doc.entries[recipeId].kind === 'cooking'
        );
    };

    const end = async (recipeId: string): Promise<boolean> => {
        const outcome = await kept.dispatch({ type: 'endSession', recipeId });

        // The reducer makes the copy: only it sees the record that End removes from.
        if (outcome.kind === 'applied' && outcome.ended !== undefined) {
            offerUndo(copy.ended, outcome.ended);
        } else {
            await kept.reread();
        }

        return !holdsSession(recipeId);
    };

    const timerCountOf = (recipeId: string): number =>
        doc?.timers.filter((timer) => timer.recipeId === recipeId).length ?? 0;

    const endLabelOf = (recipeId: string): string => {
        const count = timerCountOf(recipeId);

        return count === 0 ? copy.end : pluralOf(copy.endWithTimers, count, locale);
    };

    const shortEndOf = (recipeId: string): ReturnType<EndSession['shortEndOf']> => {
        const count = timerCountOf(recipeId);

        return {
            label: copy.endShort,
            lastLabel: copy.endOnlyShort,
            accessibilityLabel: count === 0 ? copy.endShort : pluralOf(copy.endShortWithTimers, count, locale),
        };
    };

    return { end, endLabelOf, shortEndOf, undone };
}
