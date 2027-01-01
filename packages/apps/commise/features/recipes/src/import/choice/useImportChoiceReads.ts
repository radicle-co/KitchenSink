/**
 * The server reads the public version's pages stand on: the item, the job, the private places and, on a saved recipe,
 * the later route's offer. Nothing is copied out of the query cache.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, QueryKey, QueryObserverResult } from '@tanstack/react-query';

import { isNotFoundError } from '@kitchensink/recipe-service-client';
import {
    publicVersionQueries,
    recipeServiceKeys,
    useImportItem,
    usePrivateSlots,
    usePublicVersionJob,
    usePublicVersionOffer,
    useRecipeServiceClient,
} from '@kitchensink/recipe-service-client/hooks';
import type { PublicVersionOffer } from '@kitchensink/schema-recipe';

import { jobIdOf, withoutLostStart } from './importChoiceMachine.js';
import type { ImportChoiceEntry, ImportChoiceFacts, ImportChoiceLocal, Read } from './importChoiceMachine.js';

/** One query as the machine reads it. Pure. */
function readOf<TData>(
    query: Pick<QueryObserverResult<TData>, 'data' | 'error' | 'isError' | 'fetchStatus' | 'isFetching'>,
): Read<TData> {
    const { data, error, isError, fetchStatus, isFetching } = query;

    return {
        data,
        gone: isNotFoundError(error),
        failed: data === undefined && (isError || fetchStatus === 'paused'),
        fetching: isFetching,
        lastFailed: isError,
    };
}

/**
 * One try at a read, which always ends: a read that waits for a connection would hold the command gate.
 *
 * @sideEffect Reads from the service and writes the cache.
 */
async function readOnce<TData>(queryClient: QueryClient, queryKey: QueryKey, queryFn: () => Promise<TData>) {
    // A try that is already waiting would be joined, and it may never end.
    await queryClient.cancelQueries({ queryKey, exact: true });

    try {
        const data = await queryFn();
        queryClient.setQueryData(queryKey, data);

        return data;
    } catch {
        return undefined;
    }
}

/**
 * The reads of one flow.
 *
 * @param entry - Where the flow was opened.
 * @param cooksState - What the cook did, as the reducer holds it.
 * @returns The facts for `screenOf`, the reads a command needs again, and `local`: the state the flow goes by.
 * @sideEffect Subscribes to the item, job, offer and private-places reads.
 */
export function useImportChoiceReads(entry: ImportChoiceEntry, cooksState: ImportChoiceLocal) {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();
    const importId = entry.kind === 'item' ? entry.importId : '';
    const ordinal = entry.kind === 'item' ? entry.ordinal : 0;
    const recipeId = entry.kind === 'recipe' ? entry.recipeId : '';

    const item = useImportItem(importId, ordinal);
    // Reads the cache only: the followed job's query fills it, and this observer keeps the answer after the switch.
    const startedJob = useQuery({
        ...publicVersionQueries(client).job(cooksState.started?.jobId ?? ''),
        enabled: false,
    });
    const local = withoutLostStart(cooksState, item.data, startedJob.data?.state);
    const jobId = jobIdOf(entry, local, item.data) ?? '';
    const job = usePublicVersionJob(jobId);
    const slots = usePrivateSlots();
    const shareOffer = usePublicVersionOffer(recipeId);
    // The later route's offer, once for each version that becomes ready; a new render asks nothing.
    const attempts = job.data?.state === 'ready' ? job.data.attempts : undefined;
    const versionOfferQuery = publicVersionQueries(client).versionOffer(recipeId, jobId, attempts);
    const versionOffer = useQuery({
        ...versionOfferQuery,
        enabled: entry.kind === 'recipe' && attempts !== undefined,
    });

    const facts: ImportChoiceFacts = {
        entry,
        item: readOf(item),
        job: readOf(job),
        shareOffer: readOf(shareOffer),
        versionOffer: readOf(versionOffer),
    };

    /**
     * Read the item and the job once, after a command that got no answer. A Start on a saved recipe may have given
     * the recipe a new job, so its read is marked stale too.
     *
     * @sideEffect Reads from the service.
     */
    const readAgain = async (afterStart: boolean) => {
        if (entry.kind === 'item') {
            await readOnce(queryClient, recipeServiceKeys.importItem(importId, ordinal), () =>
                client.getImportItem(importId, ordinal),
            );
        } else if (afterStart) {
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipe(recipeId) });
        }

        return jobId === ''
            ? undefined
            : readOnce(queryClient, recipeServiceKeys.publicVersionJob(jobId), () => client.getPublicVersionJob(jobId));
    };

    /** Read the item and the job again. @sideEffect Invalidates queries. */
    const reread = () => {
        void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.imports });
        void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.publicVersionJob(jobId) });

        if (entry.kind === 'recipe') {
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.publicVersionOffer(recipeId) });

            // The offer asked at `share` is never read again by itself. The cache says whether it was asked: a
            // command's closure is older than the press.
            if (queryClient.getQueryData(publicVersionQueries(client).offer(recipeId).queryKey) !== undefined) {
                void shareOffer.refetch();
            }
        }
    };

    /** Put a changed offer in the item's read, so the old one is never sent again. @sideEffect Writes the cache. */
    const holdOffer = (offer: PublicVersionOffer) => {
        // The later route never answers "public only" or "dead end".
        if (entry.kind === 'recipe' && offer.kind !== 'publicOnly' && offer.kind !== 'deadEnd') {
            queryClient.setQueryData(versionOfferQuery.queryKey, { offer });
            queryClient.setQueryData(publicVersionQueries(client).offer(recipeId).queryKey, { offer });
        } else if (item.data !== undefined) {
            queryClient.setQueryData(recipeServiceKeys.importItem(importId, ordinal), {
                ...item.data,
                item: { ...item.data.item, offer },
            });
        }
    };

    /** When the offer on the page was read. */
    const offerReadAt = entry.kind === 'item' ? item.dataUpdatedAt : versionOffer.dataUpdatedAt;

    return { facts, local, jobId, item, job, slots, shareOffer, offerReadAt, reread, readAgain, holdOffer };
}

export type ImportChoiceReads = ReturnType<typeof useImportChoiceReads>;
