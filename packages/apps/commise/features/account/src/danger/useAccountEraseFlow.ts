/**
 * @module @commise/features-account/danger/useAccountEraseFlow — the erasure flow's state machine, once for both apps.
 *
 * The typed phrase, the donate election, the confirm that runs the recipes -> account -> exit sequence, and what the
 * dialog says of a failure. Only the recipe read, the erasure calls and the sign-out are platform-bound, and the app
 * passes them in.
 *
 * **The choice is locked from the press.** Where the erasure stands comes from every attempt of this cook
 * (`erasureProgressOf`), so a dialog that is opened again knows it. While the first try runs, and once a recipe
 * step was accepted until the app is loaded again or the cook signs out, the dialog shows what was on the screen at
 * that press, and each new try sends the same ids.
 *
 * **Which failure is whose.** Before an accepted recipe step the dialog says that the erasing could not be started,
 * after it that it could not be finished. A failed sign-out is neither: the surface closes the dialog and says so.
 *
 * **The confirm waits for the recipes.** While they load it is not allowed, and `confirm.onPress` itself refuses, so a
 * leaf that forgets to disable sends nothing. When they failed it is allowed, and the line at the button says that all
 * private recipes are deleted, until a recipe step was accepted. Only a ticked recipe that is offered now is sent: none
 * after a failed read. The ticks themselves are never dropped, so a list that is read again holds them.
 *
 * @pattern State — the dialog as one headless hook over the attempts, with `confirm.onPress` as its one Command over
 *     `useErasureSequence`
 */
import { useMessages } from '@commise/i18n/react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { confirmsErasurePhrase, erasureListsOf, type ErasureElectionRecipe } from '../erasure.js';
import { erasureMutationKey, useErasureSequence, type ErasurePress, type ErasureSteps } from '../erasureSequence.js';
import { useErasureAttempts } from '../useErasureAttempts.js';
import { erasureClosingsOf, erasureProgressOf, type ErasureProgress } from './erasureProgress.js';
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

    const { offered, deleted, noneKeepable } = erasureListsOf(read.recipes);

    return {
        state: 'complete',
        offered: listed(offered),
        deleted: deleted.map((group) => ({ reason: group.reason, recipes: listed(group.recipes) })),
        ...(noneKeepable === undefined ? {} : { noneKeepable }),
    };
}

type EraseCopy = (typeof accountDangerMessages.en)['erase'];

/** The locked sentence, or `null` while no recipe step was accepted or no recipe is offered. Pure. */
function lockedLineOf(progress: ErasureProgress, election: EraseElection, line: string): string | null {
    return progress.phase === 'accepted' && election.state === 'complete' && election.offered.length > 0 ? line : null;
}

/** What this press sends: the accepted choice, or else the ticks that the list offers now. Pure. */
function pressOf(input: {
    readonly progress: ErasureProgress;
    readonly phrase: string;
    readonly ticks: readonly string[];
    readonly shown: ErasurePress['shown'];
}): ErasurePress {
    const { progress, phrase, ticks, shown } = input;

    if (progress.phase === 'accepted') {
        return { ...progress.sent, confirmationPhrase: phrase };
    }

    const offered = new Set(shown.state === 'complete' ? shown.offered.map((recipe) => recipe.id) : []);

    return { confirmationPhrase: phrase, publishRecipeIds: ticks.filter((id) => offered.has(id)), shown };
}

/** The failure the dialog shows. The closing sign-out takes over from both lines. Pure. */
function errorLineOf(input: {
    readonly attempts: Parameters<typeof erasureClosingsOf>[0];
    readonly progress: ErasureProgress;
    readonly heardNow: boolean;
    readonly erase: EraseCopy;
}): string | undefined {
    const { attempts, progress, heardNow, erase } = input;

    if (erasureClosingsOf(attempts) > 0 || attempts.at(-1)?.status !== 'error') {
        return undefined;
    }

    if (progress.phase === 'accepted') {
        return erase.errorUnfinished;
    }

    return heardNow ? erase.error : undefined;
}

/** The line at the button, only with the right phrase: why it waits, or what a press without a list deletes. Pure. */
function buttonLineOf(input: {
    readonly phraseConfirmed: boolean;
    readonly state: EraseElection['state'];
    readonly phase: ErasureProgress['phase'];
    readonly erase: EraseCopy;
}): string | undefined {
    const { phraseConfirmed, state, phase, erase } = input;

    if (!phraseConfirmed || state === 'complete') {
        return undefined;
    }

    if (state === 'loading') {
        return erase.confirmWaits;
    }

    // An accepted choice can have left no list on the screen, and it does not warn: its recipe step is done.
    return phase === 'accepted' ? undefined : erase.confirmWithoutRecipes;
}

/** What the dialog says besides a failure: the lock as it appears, or else the end of a shown wait. Pure. */
function announcementOf(input: {
    readonly lockedLine: string | null;
    readonly lockedAtOpening: boolean;
    readonly waitEnded: boolean;
    readonly state: EraseElection['state'];
    readonly erase: EraseCopy;
}): string {
    const { lockedLine, lockedAtOpening, waitEnded, state, erase } = input;

    if (lockedLine !== null) {
        return lockedAtOpening ? '' : lockedLine;
    }

    if (!waitEnded || state === 'loading') {
        return '';
    }

    // A list that failed is not announced: the warning at the button is its own spoken line.
    return state === 'complete' ? erase.recipesReady : '';
}

/** What the flow is given. */
export interface AccountEraseFlowInput {
    /** The signed-in cook. The flow is mounted anew for another one. */
    readonly cook: string;
    /** The viewer's recipes (the app's read). */
    readonly recipes: EraseFlowRecipes;
    /** The platform's three steps (see {@link ErasureSteps}), read when the mutation starts. */
    readonly steps: ErasureSteps;
    /** The viewer dismissed the dialog (Cancel / Escape / backdrop). */
    readonly onCancel: () => void;
}

/** The open dialog's props without `children`, and what the host draws the children from. */
type AccountEraseFlowState = Omit<AccountEraseDialogProps, 'children'> & { readonly choice: EraseElectionPartsInput };

/**
 * The props of the open erasure dialog. The flow is mounted only while it is open, so `open` is always `true`.
 *
 * @param input - The cook, the recipes, the platform's steps and how the surface closes the dialog.
 * @returns The props for `AccountEraseDialog`, with the choice the host nests in it.
 * @sideEffect `confirm.onPress` irreversibly erases the recipes and the account, and ends the session.
 */
export function useAccountEraseFlow({ cook, recipes, steps, onCancel }: AccountEraseFlowInput): AccountEraseFlowState {
    const { erase } = useMessages(accountDangerMessages);
    const queryClient = useQueryClient();
    const sequence = useErasureSequence(steps, cook);
    const attempts = useErasureAttempts(cook);
    const progress = erasureProgressOf(attempts);
    const sent = progress.phase === 'choosing' ? undefined : progress.sent;
    const running = progress.phase === 'firstTry' || (progress.phase === 'accepted' && progress.running);
    const locked = progress.phase !== 'choosing';
    const failures = attempts.filter((attempt) => attempt.status === 'error').length;
    const [failuresAtOpening] = useState(failures);
    const [phrase, setPhrase] = useState('');
    const [ticks, setTicks] = useState<readonly string[]>(() =>
        progress.phase === 'firstTry' ? progress.sent.publishRecipeIds : [],
    );

    const election = sent?.shown ?? electionOf(recipes);
    const selectedRecipeIds = sent?.publishRecipeIds ?? ticks;
    const phraseConfirmed = confirmsErasurePhrase(phrase);
    const canConfirm = phraseConfirmed && !running && election.state !== 'loading';
    const waitsForRecipes = phraseConfirmed && election.state === 'loading';

    const [waitShownWhileLoading, setWaitShownWhileLoading] = useState(false);

    if (election.state === 'loading' && waitShownWhileLoading !== waitsForRecipes) {
        setWaitShownWhileLoading(waitsForRecipes);
    }

    const lockedLine = lockedLineOf(progress, election, erase.donateLocked);
    const [lockedAtOpening] = useState(lockedLine !== null);

    const onToggleRecipe = (recipeId: string): void => {
        if (locked) {
            return;
        }

        setTicks((current) =>
            current.includes(recipeId) ? current.filter((id) => id !== recipeId) : [...current, recipeId],
        );
    };

    const onConfirm = (): void => {
        // The cache is asked at the press: a second press can come before the first one is drawn.
        if (!canConfirm || queryClient.isMutating({ mutationKey: erasureMutationKey(cook) }) > 0) {
            return;
        }

        setWaitShownWhileLoading(false);
        sequence.mutate(pressOf({ progress, phrase, ticks, shown: election }));
    };

    const buttonLine = buttonLineOf({ phraseConfirmed, state: election.state, phase: progress.phase, erase });
    const heardNow = failures > failuresAtOpening;
    const errorLine = errorLineOf({ attempts, progress, heardNow, erase });
    const announcement = announcementOf({
        lockedLine,
        lockedAtOpening,
        waitEnded: waitShownWhileLoading && phraseConfirmed,
        state: election.state,
        erase,
    });

    return {
        open: true,
        choice: { election, selectedRecipeIds, onToggleRecipe, disabled: locked, lockedLine },
        confirm: { disabled: !canConfirm, busy: running, onPress: onConfirm },
        cancel: {
            // Only the try that this dialog started holds it: opened again over a running try, it can be left.
            disabled: sequence.isPending,
            onPress: () => {
                if (!sequence.isPending) {
                    onCancel();
                }
            },
        },
        ...(buttonLine === undefined ? {} : { waitLine: buttonLine }),
        announcement,
        phrase,
        onPhraseChange: setPhrase,
        ...(errorLine === undefined ? {} : { errorLine }),
        alert: { line: heardNow ? (errorLine ?? '') : '', occurrence: failures - failuresAtOpening },
    };
}
