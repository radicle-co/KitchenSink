/**
 * The commands behind the public version's presses: one at a time, sent at the press or never, and what a failed one
 * does to the page.
 *
 * @pattern Command - each press is one TanStack mutation behind one gate
 */
import type { Dispatch } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { isPublicVersionRefusedError } from '@kitchensink/recipe-service-client';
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
import type {
    ImportChoiceEvent,
    ImportChoiceLocal,
    ImportChoicePath,
    ImportChoiceScreen,
} from './importChoiceMachine.js';
import { reactionTo } from './refusals.js';
import type { PublicVersionCommandName } from './refusals.js';
import type { ImportChoiceReads } from './useImportChoiceReads.js';

export interface ImportChoiceCommandContext {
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

const versionOf = (screen: ImportChoiceScreen) => ('version' in screen ? (screen.version ?? undefined) : undefined);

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

    // ONE gate for every command: a second press while one runs sends nothing. The mutation's pending state is set
    // synchronously, so two presses in one tick count as one.
    const gateKey = ['recipe-service', 'import-choice', ...Object.values(entry)];
    const command = useMutation({
        mutationKey: gateKey,
        mutationFn: (run: () => Promise<() => void>) => run(),
        retry: false,
        networkMode: 'always',
    });

    const noticed = (kind: 'offline' | 'pickOne' | 'laterFailed') => dispatch({ type: 'noticed', notice: { kind } });

    /** Apply what a failed command means to the page. */
    const failed = async (
        error: unknown,
        name: PublicVersionCommandName,
        request?: PublishPublicVersionRequest,
    ): Promise<() => void> => {
        const reaction = reactionTo(error, { command: name, version: versionOf(screen), ageAsked: local.ageAsked });

        if (name === 'cancel' || name === 'delete') {
            dispatch({ type: 'discardNotDone' });
        }

        // A publish with no answer may have gone through: read the job before the page says anything.
        if (name === 'publish' && !isPublicVersionRefusedError(error)) {
            const { data } = await reads.job.refetch();

            if (data?.state === 'published') {
                await applyPublicVersionSaved(queryClient, jobId);
            } else {
                dispatch({ type: 'publishUnanswered', jobId });
            }
        }

        return () => {
            const { offerChanged, offer, askAge, slotsFull, notice, openRecipe } = reaction;

            if (offerChanged === true && offer === undefined) {
                dispatch({ type: 'offerChanged', staleAt: reads.offerReadAt });
            } else if (offerChanged === true && offer !== undefined) {
                reads.holdOffer(offer);
                dispatch({ type: 'offerChanged' });
            } else if (askAge === true && request !== undefined) {
                dispatch({ type: 'ageNeeded', request });
            } else if (slotsFull === true) {
                dispatch({ type: 'slotsFull', at: reads.slots.dataUpdatedAt });
                void reads.slots.refetch();
            } else {
                dispatch({ type: 'noticed', notice });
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
            { onSuccess: (apply) => apply() },
        );

        return true;
    };

    /** Whether the offer on the page is one the server called changed; it is read again first. */
    const isOfferStale = (): boolean => {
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

        return () => dispatch({ type: 'started', jobId: started.jobId, path: startedPath });
    };

    const startChoice = (choice: 'public' | 'both') => {
        const offer = shownOfferOf(reads.item.data?.item.offer);

        if (offer !== undefined && !isOfferStale()) {
            send('start', () => startFrom(choice, offer));
        }
    };

    const share = () => {
        const sent = send('start', async () => {
            const { data, isError } = await reads.shareOffer.refetch();

            if (isError) {
                return () => noticed('laterFailed');
            }

            const offer = shownOfferOf(data?.offer);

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

                return () => dispatch({ type: 'published', ...published });
            },
            request,
        );

        if (sent) {
            dispatch({ type: 'publishing', jobId, path });
        }
    };

    const publishShown = () => {
        if (screen.kind !== 'review') {
            return;
        }

        const shownOffer = shownOfferOf(screen.offer);

        if (shownOffer !== undefined && !isOfferStale()) {
            const { job: ready, edits } = screen;

            publishVersion({
                title: edits?.title ?? ready.output.title,
                steps: [...(edits?.steps ?? ready.output.steps)].map(({ text }) => ({ text })),
                shownOffer,
                shownVersion: ready.shownVersion,
            });
        }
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

                    return () => dispatch({ type: 'leftFor', recipeId: kept.recipeId });
                });

                return;
            case 'retry':
                send('retry', async () => {
                    await retry.mutateAsync(commandJob);

                    return () => dispatch({ type: 'noticed', notice: null });
                });

                return;
            case 'save':
                send('save', async () => {
                    await saveRecipe();

                    return noop;
                });

                return;
            case 'cancel':
                sendDiscard(exit, 'cancel', async () => {
                    const { state } = await cancel.mutateAsync({ jobId: commandJob, recipeId: privateRecipeId });

                    return () => {
                        if (state === 'published') {
                            dispatch({ type: 'discardNotDone' });
                        }

                        if (state !== 'published' && exit.landing === 'recipe' && privateRecipeId !== undefined) {
                            dispatch({ type: 'leftFor', recipeId: privateRecipeId });
                        }
                    };
                });

                return;
            case 'deleteImport':
                sendDiscard(exit, 'delete', async () => {
                    await remove.mutateAsync(entry.kind === 'item' ? entry.importId : '');

                    return () => dispatch({ type: 'discarded' });
                });
        }
    };

    return { startChoice, share, publishShown, publishVersion, sendExit, sending: command.isPending };
}
