/**
 * The server reads the public version's pages stand on: the item, the job, the private places and, on a saved recipe,
 * the later route's offer. Nothing is copied out of the query cache.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryObserverResult } from '@tanstack/react-query';

import { isNotFoundError } from '@kitchensink/recipe-service-client';
import {
    recipeServiceKeys,
    useImportItem,
    usePrivateSlots,
    usePublicVersionJob,
    usePublicVersionOffer,
    useRecipeServiceClient,
} from '@kitchensink/recipe-service-client/hooks';
import type { PublicVersionOffer } from '@kitchensink/schema-recipe';

import { jobIdOf } from './importChoiceMachine.js';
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
    };
}

/**
 * The reads of one flow.
 *
 * @param entry - Where the flow was opened.
 * @param local - What the cook did, which names the job to follow.
 * @returns The facts for `screenOf`, and the reads a command needs again.
 * @sideEffect Subscribes to the item, job, offer and private-places reads.
 */
export function useImportChoiceReads(entry: ImportChoiceEntry, local: ImportChoiceLocal) {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();
    const importId = entry.kind === 'item' ? entry.importId : '';
    const ordinal = entry.kind === 'item' ? entry.ordinal : 0;
    const recipeId = entry.kind === 'recipe' ? entry.recipeId : '';

    const item = useImportItem(importId, ordinal);
    const jobId = jobIdOf(entry, local, item.data) ?? '';
    const job = usePublicVersionJob(jobId);
    const slots = usePrivateSlots();
    const shareOffer = usePublicVersionOffer(recipeId);
    // The later route's offer, once for each version that becomes ready; a new render asks nothing.
    const attempts = job.data?.state === 'ready' ? job.data.attempts : undefined;
    const versionOffer = useQuery({
        queryKey: [...recipeServiceKeys.publicVersionOffer(recipeId), jobId, attempts],
        queryFn: () => client.getPublicVersionOffer(recipeId),
        enabled: entry.kind === 'recipe' && attempts !== undefined,
        staleTime: Infinity,
    });

    const facts: ImportChoiceFacts = {
        entry,
        item: readOf(item),
        job: readOf(job),
        shareOffer: readOf(shareOffer),
        versionOffer: readOf(versionOffer),
    };

    /** Read the item and the job again. @sideEffect Invalidates queries. */
    const reread = () => {
        void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.imports });
        void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.publicVersionJob(jobId) });

        if (entry.kind === 'recipe') {
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.publicVersionOffer(recipeId) });
        }
    };

    /** Put a changed offer in the item's read, so the old one is never sent again. @sideEffect Writes the cache. */
    const holdOffer = (offer: PublicVersionOffer) => {
        if (entry.kind === 'recipe') {
            queryClient.setQueryData([...recipeServiceKeys.publicVersionOffer(recipeId), jobId, attempts], { offer });
        } else if (item.data !== undefined) {
            queryClient.setQueryData(recipeServiceKeys.importItem(importId, ordinal), {
                ...item.data,
                item: { ...item.data.item, offer },
            });
        }
    };

    /** When the offer on the page was read. */
    const offerReadAt = entry.kind === 'item' ? item.dataUpdatedAt : versionOffer.dataUpdatedAt;

    return { facts, jobId, item, job, slots, shareOffer, offerReadAt, reread, holdOffer };
}

export type ImportChoiceReads = ReturnType<typeof useImportChoiceReads>;
