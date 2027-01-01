/**
 * The orchestration of the public version, without a screen: the server's reads, what the cook did, the page that
 * follows, and the one command behind each press.
 *
 * @pattern State over Command - `screenOf` derives the page; `useImportChoiceCommands` sends
 */
import { useEffect, useEffectEvent, useReducer } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { applyPublicVersionSaved } from '@kitchensink/recipe-service-client/hooks';

import { slotStandingOf } from '../../actions/recipePrivateGate.js';
import { asksFirst, exitsOf } from './exits.js';
import type { Exit } from './exits.js';
import {
    importChoiceReducer,
    INITIAL_IMPORT_CHOICE,
    noticeFor,
    pathOf,
    sameVersion,
    screenOf,
} from './importChoiceMachine.js';
import type { ExitButton, ImportChoiceEntry, VersionEdits } from './importChoiceMachine.js';
import { shownOfferOf, useImportChoiceCommands } from './useImportChoiceCommands.js';
import { useImportChoiceReads } from './useImportChoiceReads.js';

/** What the flow asks of the page that hosts it. */
export interface ImportChoiceHost {
    readonly openRecipe: (recipeId: string) => void;
    readonly leave: (to: 'previous' | 'myRecipes') => void;
    /** Whether a command can be sent now; nothing is sent later. */
    readonly isOnline: () => boolean;
    /** The host's ordinary save of the item, for "Save my copy". */
    readonly saveRecipe: () => Promise<void>;
    readonly announce: (words: 'leaveSaved' | 'discardDone' | 'deadEndClosed') => void;
}

export interface UseImportChoiceOptions {
    readonly entry: ImportChoiceEntry;
    readonly host: ImportChoiceHost;
}

/**
 * The machine of one item or recipe's public version.
 *
 * @param options - Where it was opened, and what it asks of its host.
 * @returns The page, its exits and the cook's actions.
 * @sideEffect Reads the item, job, offer and private places, sends the cook's commands and calls the host.
 */
export function useImportChoice({ entry, host }: UseImportChoiceOptions) {
    const [local, dispatch] = useReducer(importChoiceReducer, INITIAL_IMPORT_CHOICE);
    const reads = useImportChoiceReads(entry, local);
    const { facts, item, slots } = reads;

    const screen = screenOf(facts, local);
    const path = pathOf(entry, local);
    const standing = slotStandingOf(slots.data, slots.isPending);
    const freeSlot =
        (standing.kind === 'open' || standing.kind === 'unlimited') &&
        (local.slotsFullAt === null || slots.dataUpdatedAt > local.slotsFullAt);
    const hasChoice = shownOfferOf(item.data?.item.offer) !== undefined;
    const exits = exitsOf(screen, { path, freeSlot, hasChoice });
    const privateRecipeId = entry.kind === 'recipe' ? entry.recipeId : (item.data?.item.recipeId ?? undefined);

    const { startChoice, share, publishShown, publishVersion, sendExit, sending } = useImportChoiceCommands({
        reads,
        local,
        dispatch,
        saveRecipe: host.saveRecipe,
        isOnline: host.isOnline,
        screen,
        path,
        privateRecipeId,
    });

    /** An exit that sends nothing moves her, offline and while a command runs too. */
    const walkBy = (exit: Exit) => {
        if (exit.landing === 'choice') {
            dispatch({ type: 'wentToChoice' });
        } else if (exit.landing === 'recipe' && privateRecipeId !== undefined) {
            host.openRecipe(privateRecipeId);
        } else {
            if (exit.announce !== null) {
                host.announce(exit.announce);
            }

            host.leave(exit.landing === 'recipe' ? 'myRecipes' : 'previous');
        }
    };

    const leaveBy = (exit: Exit) => (exit.command === 'none' ? walkBy(exit) : sendExit(exit));

    // A Publish that got no answer is found by a later read: the lists and private places are then out of date.
    const queryClient = useQueryClient();
    const jobState = reads.job.data?.state;
    const settle = useEffectEvent(() => {
        if (local.unansweredPublish !== null && jobState === 'published') {
            dispatch({ type: 'publishSettled' });
            void applyPublicVersionSaved(queryClient, local.unansweredPublish);
        }
    });

    useEffect(() => {
        settle();
    }, [local.unansweredPublish, jobState]);

    const press = (button: ExitButton) => {
        const exit = exits[button];

        if (exit === undefined) {
            return;
        }

        const version = 'version' in screen ? screen.version : null;
        const edited = local.edits !== null && version !== null && sameVersion(local.edits.of, version);

        if (edited && asksFirst(button)) {
            dispatch({ type: 'asked', button });
        } else {
            leaveBy(exit);
        }
    };

    const actions = {
        select: (choice: 'public' | 'both') => dispatch({ type: 'selected', choice }),
        continueChoice: () => {
            if (local.selected === null) {
                dispatch({ type: 'noticed', notice: { kind: 'pickOne' } });
            } else {
                startChoice(local.selected);
            }
        },
        /** "For everyone" on the page that offers nothing else. */
        startPublic: () => startChoice('public'),
        share,
        toggleLeaveOut: (place: number) => dispatch({ type: 'leaveOutToggled', place }),
        edit: (edits: Pick<VersionEdits, 'title' | 'steps'>) => {
            const version = 'version' in screen ? screen.version : null;

            if (version !== null) {
                dispatch({ type: 'edited', of: version, ...edits });
            }
        },
        publish: publishShown,
        ageConfirmed: () => {
            if (local.ageRequest !== null) {
                dispatch({ type: 'ageAnswered' });
                publishVersion(local.ageRequest);
            }
        },
        ageDismissed: () => dispatch({ type: 'ageAnswered' }),
        press,
        confirm: () => {
            const exit = local.asking === null ? undefined : exits[local.asking];
            dispatch({ type: 'editsDropped' });

            if (exit !== undefined) {
                leaveBy(exit);
            }
        },
        dismiss: () => dispatch({ type: 'unasked' }),
        /** "Try again" of a read that failed. */
        reload: reads.reread,
    };

    // Navigation is the host's: the page that says "saved" or "gone" sends her there once.
    const landed = useEffectEvent(() => {
        if (screen.kind === 'saved') {
            host.openRecipe(screen.recipeId);
        } else if (screen.kind === 'gone') {
            if (screen.announce !== null) {
                host.announce(screen.announce);
            }

            host.leave('myRecipes');
        }
    });
    const landingRecipe = screen.kind === 'saved' ? screen.recipeId : undefined;

    useEffect(() => {
        landed();
    }, [screen.kind, landingRecipe]);

    return {
        screen,
        exits,
        actions,
        asking: local.asking,
        selected: local.selected,
        leaveOut: local.leaveOut,
        notice: noticeFor(screen, local.notice),
        ageQuestion: local.ageRequest !== null,
        allowance: item.data?.allowance,
        busy: sending,
    };
}
