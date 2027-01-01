/**
 * The commands behind the public version's presses: one at a time, sent at the press or never, and what a failed one
 * does to the page.
 *
 * @pattern Command - each press is one TanStack mutation behind one gate
 */
import type { Dispatch } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';

import { isInvalidRequestError } from '@kitchensink/recipe-service-client';
import {
    applyPublicVersionSaved,
    useCancelPublicVersionJob,
    useDeleteImport,
    useKeepPrivatePublicVersion,
    usePublishPublicVersion,
    useRetryPublicVersion,
    useStartPublicVersion,
} from '@kitchensink/recipe-service-client/hooks';
import type {
    PublicVersionOffer,
    PublishPublicVersionRequest,
    ShownPublicVersionOffer,
} from '@kitchensink/schema-recipe';

import type { Exit } from './exits.js';
import { versionOf } from './importChoiceMachine.js';
import type {
    ImportChoiceEvent,
    ImportChoiceLocal,
    ImportChoicePath,
    ImportChoiceScreen,
} from './importChoiceMachine.js';
import { reactionTo } from './refusals.js';
import type { PublicVersionCommandName } from './refusals.js';
import type { ImportChoiceReads } from './useImportChoiceReads.js';

interface ImportChoiceCommandContext {
    readonly reads: ImportChoiceReads;
    readonly local: ImportChoiceLocal;
    readonly dispatch: Dispatch<ImportChoiceEvent>;
    /** The host's ordinary save of the item. */
    readonly saveRecipe: () => Promise<void>;
    readonly isOnline: () => boolean;
    readonly screen: ImportChoiceScreen;
    readonly path: ImportChoicePath;
    /** The private copy of a saved recipe. */
    readonly privateRecipeId: string | undefined;
}

/** The offer a Start or a Publish names, if this one takes a public version. Pure. */
export function shownOfferOf(offer: PublicVersionOffer | undefined): ShownPublicVersionOffer | undefined {
    return offer?.kind === 'choice' || offer?.kind === 'publicOnly'
        ? { kind: offer.kind, credit: offer.credit }
        : undefined;
}

const jobOf = (screen: ImportChoiceScreen): string =>
    (screen.kind === 'oneWay' ? screen.jobId : versionOf(screen)?.jobId) ?? '';

const noop = () => {};

/**
 * @param context - The flow's reads, state and page.
 * @returns The commands.
 * @sideEffect Subscribes to the command mutations.
 */
export function useImportChoiceCommands(context: ImportChoiceCommandContext) {
    const { reads, local, dispatch, saveRecipe, isOnline, screen, path, privateRecipeId } = context;
    const { jobId } = reads;
    const { entry } = reads.facts;
    const queryClient = useQueryClient();

    const start = useStartPublicVersion();
    const publish = usePublishPublicVersion();
    const keepPrivate = useKeepPrivatePublicVersion();
    const retry = useRetryPublicVersion();
    const cancel = useCancelPublicVersionJob();
    const remove = useDeleteImport();

    // This mutation is the GATE, not a sequence: a second press while a command runs sends nothing. Its pending state
    // is set synchronously, so two presses in one tick count as one. The key is the item or recipe, never its job.
    const gateKey = [
        'recipe-service',
        'import-choice',
        ...(entry.kind === 'item' ? [entry.importId, entry.ordinal] : [entry.recipeId]),
    ];
    const command = useMutation({
        mutationKey: gateKey,
        mutationFn: (run: () => Promise<() => void>) => run(),
        retry: false,
        networkMode: 'always',
    });

    const noticed = (kind: 'offline' | 'laterFailed') => {
        dispatch({ type: 'noticed', notice: { kind } });
    };

    /** Apply what a failed command means to the page. */
    const failed = async (
        error: unknown,
        name: PublicVersionCommandName,
        request?: PublishPublicVersionRequest,
    ): Promise<() => void> => {
        // A Start on a saved recipe follows "Share", which leaves her with nothing under way.
        const pageAfter = name === 'start' && entry.kind === 'recipe' ? 'idle' : screen.kind;
        const reaction = reactionTo(error, {
            command: name,
            version: name === 'start' ? undefined : (versionOf(screen) ?? undefined),
            ageAsked: local.age.kind !== 'notAsked',
        });

        if (name === 'cancel' || name === 'delete') {
            dispatch({ type: 'discardNotDone' });
        }

        const kind = reaction.notice?.kind;
        const lost = !isInvalidRequestError(error) && (kind === 'notSent' || kind === 'publishNoAnswer');

        // A command with no answer may have gone through: read again before the page says anything.
        if (lost) {
            if (name === 'start') {
                dispatch({ type: 'startLost' });
            }

            const job = await reads.readAgain(name === 'start');

            if (name === 'publish') {
                if (job?.state === 'published') {
                    await applyPublicVersionSaved(queryClient, jobId);
                } else {
                    dispatch({ type: 'publishUnanswered', jobId });
                }
            }
        }

        return () => {
            const { offerChanged, offer, askAge, slotsFull, notice, openRecipe } = reaction;

            if (offerChanged === true) {
                if (offer === undefined) {
                    dispatch({ type: 'offerChanged', staleAt: reads.offerReadAt });
                } else {
                    reads.holdOffer(offer);
                    dispatch({ type: 'offerChanged' });
                }
            } else if (askAge === true && request !== undefined) {
                dispatch({ type: 'ageNeeded', request });
            } else if (slotsFull === true) {
                dispatch({ type: 'slotsFull', at: reads.slots.dataUpdatedAt });
                void reads.slots.refetch();
            } else {
                // Said only while she is still on the page it was about.
                dispatch({
                    type: 'noticed',
                    notice: lost && notice !== null ? { ...notice, on: pageAfter } : notice,
                });
            }

            if (openRecipe !== undefined) {
                dispatch({ type: 'leftFor', recipeId: openRecipe });
            }

            if (reaction.reread) {
                reads.reread();
            }
        };
    };

    /** Send one command, unless one is running. Offline, nothing is sent now or later. */
    const send = (
        name: PublicVersionCommandName,
        run: () => Promise<() => void>,
        request?: PublishPublicVersionRequest,
    ): boolean => {
        if (queryClient.isMutating({ mutationKey: gateKey }) > 0) {
            return false;
        }

        if (!isOnline()) {
            noticed('offline');

            return false;
        }

        command.mutate(
            () => run().catch((error: unknown) => failed(error, name, request)),
            // Not called once she has left the page.
            {
                onSuccess: (apply) => {
                    apply();
                },
            },
        );

        return true;
    };

    /** Whether the offer on the page is one the server called changed; it is read again first. */
    const rereadIfOfferStale = (): boolean => {
        const stale = local.offerStaleAt !== null && reads.offerReadAt <= local.offerStaleAt;

        if (stale) {
            reads.reread();
        }

        return stale;
    };

    const startFrom = async (choice: 'public' | 'both', offer: ShownPublicVersionOffer): Promise<() => void> => {
        const leaveOut = local.leaveOut.length === 0 ? undefined : [...local.leaveOut];
        const started =
            entry.kind === 'recipe'
                ? await start.mutateAsync({
                      target: 'recipe',
                      recipeId: entry.recipeId,
                      request: { shownOffer: { kind: 'choice', credit: offer.credit }, ...(leaveOut && { leaveOut }) },
                  })
                : await start.mutateAsync({
                      target: 'item',
                      importId: entry.importId,
                      ordinal: entry.ordinal,
                      request: { choice, shownOffer: offer, ...(leaveOut && { leaveOut }) },
                  });
        const startedPath = entry.kind === 'recipe' ? 'later' : choice;

        return () => {
            dispatch({ type: 'started', jobId: started.jobId, path: startedPath });
        };
    };

    const startChoice = (choice: 'public' | 'both') => {
        const offer = shownOfferOf(reads.facts.item.data?.item.offer);

        if (offer !== undefined && !rereadIfOfferStale()) {
            send('start', () => startFrom(choice, offer));
        }
    };

    const share = () => {
        const sent = send('start', async () => {
            const { data, isError } = await reads.shareOffer.refetch();

            if (isError) {
                return () => {
                    noticed('laterFailed');
                };
            }

            // The later route knows a choice only.
            const offer = data?.offer?.kind === 'choice' ? shownOfferOf(data.offer) : undefined;

            return offer === undefined ? noop : startFrom('public', offer);
        });

        if (sent) {
            dispatch({ type: 'shared' });
        }
    };

    const publishVersion = (request: PublishPublicVersionRequest) => {
        const sent = send(
            'publish',
            async () => {
                const published = await publish.mutateAsync({ jobId, request });

                return () => {
                    dispatch({ type: 'published', ...published });
                };
            },
            request,
        );

        if (sent) {
            dispatch({ type: 'publishing', jobId, path });
        }
    };

    const publishShown = () => {
        if (screen.kind !== 'review' || !screen.canPublish) {
            return;
        }

        const shownOffer = shownOfferOf(screen.offer);

        if (shownOffer !== undefined && !rereadIfOfferStale()) {
            const { job: ready, edits } = screen;

            const title = edits?.title ?? ready.output.title;

            if (title.trim() === '') {
                dispatch({ type: 'noticed', notice: { kind: 'titleRequired' } });

                return;
            }

            publishVersion({
                title,
                steps: [...(edits?.steps ?? ready.output.steps)].map(({ text }) => ({ text })),
                shownOffer,
                shownVersion: ready.shownVersion,
            });
        }
    };

    /** Stop, "Don't publish" and "Done" leave for her recipe whatever the cancel does: the job ends by itself. */
    const stopFor = (jobId: string, recipeId: string) => {
        const leave = () => {
            dispatch({ type: 'leftFor', recipeId });
        };

        if (!isOnline()) {
            leave();

            return;
        }

        send('cancel', async () => {
            try {
                const { state } = await cancel.mutateAsync({ jobId, recipeId });

                return state === 'published' ? noop : leave;
            } catch {
                return leave;
            }
        });
    };

    /** Send a command that may remove the import, and remember what to announce if it does. */
    const sendDiscard = (exit: Exit, name: PublicVersionCommandName, run: () => Promise<() => void>) => {
        const { announce } = exit;

        if (send(name, run) && (announce === 'discardDone' || announce === 'deadEndClosed')) {
            dispatch({ type: 'discarding', announce });
        }
    };

    /** The command behind an exit that sends one. */
    const sendExit = (exit: Exit) => {
        const commandJob = jobOf(screen);

        switch (exit.command) {
            case 'none':
                return;
            case 'keepPrivate':
                send('keepPrivate', async () => {
                    const kept = await keepPrivate.mutateAsync(commandJob);

                    return () => {
                        dispatch({ type: 'leftFor', recipeId: kept.recipeId });
                    };
                });

                return;
            case 'retry':
                send('retry', async () => {
                    await retry.mutateAsync(commandJob);

                    return () => {
                        dispatch({ type: 'noticed', notice: null });
                    };
                });

                return;
            case 'save':
                send('save', async () => {
                    await saveRecipe();

                    return reads.reread;
                });

                return;
            case 'cancel':
                if (exit.landing === 'recipe' && privateRecipeId !== undefined) {
                    stopFor(commandJob, privateRecipeId);

                    return;
                }

                sendDiscard(exit, 'cancel', async () => {
                    const { state } = await cancel.mutateAsync({ jobId: commandJob, recipeId: privateRecipeId });

                    return () => {
                        if (state === 'published') {
                            dispatch({ type: 'discardNotDone' });
                        }
                    };
                });

                return;

            case 'deleteImport':
                // A saved recipe has no import to delete.
                if (entry.kind === 'item') {
                    sendDiscard(exit, 'delete', async () => {
                        await remove.mutateAsync(entry.importId);

                        return () => {
                            dispatch({ type: 'discarded' });
                        };
                    });
                }
        }
    };

    return {
        startChoice,
        share,
        publishShown,
        publishVersion,
        sendExit,
        sending: useIsMutating({ mutationKey: gateKey }) > 0,
    };
}
