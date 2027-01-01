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
    versionOf,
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

/** Whether a private place is free; `undefined` while the places are on their way. Pure. */
function freePlaceOf({ kind }: ReturnType<typeof slotStandingOf>): boolean | undefined {
    // On their way: no button changes under her finger. Could not be read: "Keep" stays, and the server decides.
    return kind === 'loading' ? undefined : kind !== 'full';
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
    // A refused save says the places are full until they are read again.
    const saidFull = local.slotsFullAt !== null && slots.dataUpdatedAt <= local.slotsFullAt;
    const freeSlot = saidFull ? false : freePlaceOf(slotStandingOf(slots.data, slots.isPending));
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

    const walkBy = (exit: Exit) => {
        if (exit.landing === 'choice') {
            const shown = reads.job.data;
            dispatch({
                type: 'wentToChoice',
                from: shown === undefined ? null : { jobId: reads.jobId, attempts: shown.attempts },
            });
        } else if (exit.landing === 'recipe' && privateRecipeId !== undefined) {
            host.openRecipe(privateRecipeId);
        } else {
            // A discard on its way takes the import, so nothing says that her version was kept.
            if (exit.announce !== null && !(exit.announce === 'leaveSaved' && local.discard !== null)) {
                host.announce(exit.announce);
            }

            host.leave(exit.landing === 'recipe' ? 'myRecipes' : 'previous');
        }
    };

    const leaveBy = (exit: Exit) => {
        if (exit.command === 'none') {
            walkBy(exit);
        } else {
            sendExit(exit);
        }
    };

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

    // A cancelled job was kept, discarded or replaced elsewhere: the item says which.
    const latestJobId = item.data?.item.publicVersionJob?.jobId;
    const catchUp = useEffectEvent(() => {
        if (jobState !== 'cancelled') {
            return;
        }

        reads.reread();

        if (local.started !== null && latestJobId !== undefined && latestJobId !== local.started.jobId) {
            dispatch({ type: 'startLost' });
        }
    });

    useEffect(() => {
        catchUp();
    }, [jobState, latestJobId]);

    const press = (button: ExitButton) => {
        const exit = exits[button];

        if (exit === undefined) {
            return;
        }

        const version = versionOf(screen);
        const edited = local.edits !== null && version !== null && sameVersion(local.edits.of, version);

        if (edited && asksFirst(button)) {
            dispatch({ type: 'asked', button });
        } else {
            leaveBy(exit);
        }
    };

    const actions = {
        select: (choice: 'public' | 'both') => {
            dispatch({ type: 'selected', choice });
        },
        continueChoice: () => {
            if (local.selected === null) {
                dispatch({ type: 'noticed', notice: { kind: 'pickOne' } });
            } else {
                startChoice(local.selected);
            }
        },
        /** "For everyone" on the page that offers nothing else. */
        startPublic: () => {
            startChoice('public');
        },
        share,
        toggleLeaveOut: (place: number) => {
            dispatch({ type: 'leaveOutToggled', place });
        },
        edit: (edits: Pick<VersionEdits, 'title' | 'steps'>) => {
            const version = versionOf(screen);

            if (version !== null) {
                dispatch({ type: 'edited', of: version, ...edits });
            }
        },
        publish: publishShown,
        ageConfirmed: () => {
            if (local.age.kind === 'asking') {
                dispatch({ type: 'ageAnswered' });
                publishVersion(local.age.request);
            }
        },
        ageDismissed: () => {
            dispatch({ type: 'ageDismissed' });
        },
        press,
        confirm: () => {
            const exit = local.asking === null ? undefined : exits[local.asking];
            // Edits go when she leaves the page; a command that is refused or not sent keeps them.
            dispatch({ type: exit?.command === 'none' ? 'editsDropped' : 'unasked' });

            if (exit !== undefined) {
                leaveBy(exit);
            }
        },
        dismiss: () => {
            dispatch({ type: 'unasked' });
        },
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
        standing: noticeFor(screen, local.standing),
        ageQuestion: local.age.kind === 'asking',
        allowance: item.data?.allowance,
        busy: sending,
    };
}
