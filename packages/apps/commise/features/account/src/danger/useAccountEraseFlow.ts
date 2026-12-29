/**
 * @module @commise/features-account/danger/useAccountEraseFlow — the erasure flow's state machine, once for both apps.
 *
 * Web's `AccountEraseForm` and mobile's `AccountDangerZone` each carried the same `AccountEraseFlow` function: the typed
 * phrase, the donate election, the confirm that runs the recipes -> account -> exit sequence, and the rule for which
 * failure the dialog owns. Only the recipe read, the erasure calls and the sign-out are platform-bound, and the app
 * passes them in; everything else lives here, so a fix to the flow reaches both platforms.
 *
 * **Which failure is whose.** A failed `recipes` or `account` step erased nothing the viewer could not retry, so it is the
 * dialog's own `submitError`. A failed `exit` means the erasure WAS accepted and only leaving failed: retrying it would be
 * a lie, so it is NOT a submit error (B17) and is reported through `onExitFailed` instead, where the surface dismisses
 * the dead dialog and offers the sign-out as the recovery.
 *
 * **The confirm waits for the recipes.** While they load it is not allowed, and `onConfirm` itself refuses, so a leaf
 * that forgets to disable sends nothing. Only a ticked recipe that is offered now is sent: none after a failed read.
 * The ticks themselves are never dropped, so a list that is read again holds them. A running re-read of a list that
 * is already whole changes nothing here, and a re-read that fails or pauses is a wait.
 *
 * @pattern State — the dialog's phrase and election as one headless hook, with `onConfirm` as its one Command over
 *     `useErasureSequence`
 */
import { useMessages } from '@commise/i18n/react';
import { useState } from 'react';

import { confirmsErasurePhrase, erasureListsOf, type ErasureElectionRecipe } from '../erasure.js';
import { isErasureStepError, useErasureSequence, type ErasureSteps } from '../erasureSequence.js';
import { accountDangerMessages } from './messages.js';
import type { AccountEraseDialogProps, DonatableRecipe, EraseElection, EraseElectionPartsInput } from './model.js';

/** The viewer's recipes as the app's read reports them: all of them, or none and why. */
export type EraseFlowRecipes =
    | Exclude<EraseElection, { readonly state: 'complete' }>
    | { readonly state: 'complete'; readonly recipes: readonly (ErasureElectionRecipe & DonatableRecipe)[] };

/** What the flow hands on of each recipe: nothing beyond its id and title. */
const listed = (rows: readonly DonatableRecipe[]): readonly DonatableRecipe[] =>
    rows.map((recipe) => ({ id: recipe.id, title: recipe.title }));

/** The read as the host draws it. Pure. */
function electionOf(read: EraseFlowRecipes): EraseElection {
    if (read.state !== 'complete') {
        return read;
    }

    const { offered, deleted } = erasureListsOf(read.recipes);

    return {
        state: 'complete',
        offered: listed(offered),
        deleted: deleted.map((group) => ({ reason: group.reason, recipes: listed(group.recipes) })),
    };
}

/** What the flow is given. */
export interface AccountEraseFlowInput {
    /** The signed-in cook. The flow is mounted anew for another one. */
    readonly cook: string;
    /** The viewer's recipes (the app's read). */
    readonly recipes: EraseFlowRecipes;
    /** The platform's three steps (see {@link ErasureSteps}), read when the mutation starts. */
    readonly steps: ErasureSteps;
    /** The erasure was ACCEPTED and only the exit failed. */
    readonly onExitFailed: () => void;
    /** The viewer dismissed the dialog (Cancel / Escape / backdrop). */
    readonly onCancel: () => void;
}

/** The open dialog's props without `children`, and what the host draws the children from. */
type AccountEraseFlowState = Omit<AccountEraseDialogProps, 'children'> & EraseElectionPartsInput;

/**
 * The props of the open erasure dialog. The flow is mounted only while it is open, so `open` is always `true`.
 *
 * @param input - The recipes, the platform's steps and the two outcomes the surface owns.
 * @returns The props for `AccountEraseDialog`, with the election the host nests in it.
 * @sideEffect `onConfirm` irreversibly erases the recipes and the account, and ends the session.
 */
export function useAccountEraseFlow({
    cook,
    recipes,
    steps,
    onExitFailed,
    onCancel,
}: AccountEraseFlowInput): AccountEraseFlowState {
    const { erase } = useMessages(accountDangerMessages);
    const sequence = useErasureSequence(steps, cook);
    const [phrase, setPhrase] = useState('');
    const [selectedRecipeIds, setSelectedRecipeIds] = useState<readonly string[]>([]);

    const election = electionOf(recipes);
    const phraseConfirmed = confirmsErasurePhrase(phrase);
    const waitsForRecipes = phraseConfirmed && election.state === 'loading' && !sequence.isPending;
    const canConfirm = phraseConfirmed && election.state !== 'loading' && !sequence.isPending;

    const [waitShownWhileLoading, setWaitShownWhileLoading] = useState(false);

    if (election.state === 'loading' && waitShownWhileLoading !== waitsForRecipes) {
        setWaitShownWhileLoading(waitsForRecipes);
    }

    const onToggleRecipe = (recipeId: string): void => {
        setSelectedRecipeIds((current) =>
            current.includes(recipeId) ? current.filter((id) => id !== recipeId) : [...current, recipeId],
        );
    };

    const onConfirm = (): void => {
        if (!canConfirm) {
            return;
        }

        setWaitShownWhileLoading(false);

        const offeredIds = new Set(election.state === 'complete' ? election.offered.map((recipe) => recipe.id) : []);

        sequence.mutate(
            {
                confirmationPhrase: phrase,
                publishRecipeIds: selectedRecipeIds.filter((id) => offeredIds.has(id)),
                shown: election,
            },
            {
                // An observer callback: if the flow has unmounted there is no surface left to report to, and the
                // sequence itself is unaffected.
                onError: (error) => {
                    if (isErasureStepError(error, 'exit')) {
                        onExitFailed();
                    }
                },
            },
        );
    };

    let announcement = '';

    if (waitShownWhileLoading && phraseConfirmed && election.state !== 'loading') {
        announcement = election.state === 'failed' ? erase.recipesError : erase.recipesReady;
    }

    return {
        open: true,
        election,
        disabled: !canConfirm,
        ...(waitsForRecipes ? { waitLine: erase.confirmWaits } : {}),
        announcement,
        selectedRecipeIds,
        onToggleRecipe,
        phrase,
        onPhraseChange: setPhrase,
        submitting: sequence.isPending,
        submitError: isErasureStepError(sequence.error, 'recipes') || isErasureStepError(sequence.error, 'account'),
        onConfirm,
        onCancel,
    };
}
