'use client';

/**
 * @module @commise/features-recipes/list — says when the library list RESTS while another screen covers it, and marks its
 * stored read as out of date for the return.
 *
 * Why it rests: Android takes a covered list out of the window, so its keep-place helper is off until the list is back,
 * and a row that arrives meanwhile moves the cook's place (#710). A list with no recipes has no place to keep, so it goes
 * on reading: the first recipe a new cook saves must be there when they come back.
 *
 * What it marks: only a marked read is read on the return. A read that was open when the list started to rest is
 * cancelled and marked, because it could end with data older than a save and clear the mark. A return to the foreground, or
 * the end of a time offline, marks a read older than its staleness window, because something may have changed on another
 * device. The host says when the device is offline: a feature does not read connectivity itself.
 *
 * @pattern Observer — the query's own out-of-date mark, set while its subscription is paused
 */
import { focusManager, hashKey, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { useLibraryState } from '../hooks/useLibraryState.js';
import type { LibraryRead } from './useRecipeLibraryControls.js';

/** Mark a stored read as out of date without reading it: the return does the read. */
const mark = (queryClient: QueryClient, queryHash: string): void => {
    const query = queryClient.getQueryCache().get(queryHash);

    if (query !== undefined) {
        void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true, refetchType: 'none' });
    }
};

/** Mark a stored read that is older than its staleness window. */
const markIfOld = (queryClient: QueryClient, queryHash: string, staleTime: LibraryRead['staleTime']): void => {
    // The library read states a number; any other form marks, which costs one read and hides nothing.
    if (
        typeof staleTime !== 'number' ||
        queryClient.getQueryCache().get(queryHash)?.isStaleByTime(staleTime) === true
    ) {
        mark(queryClient, queryHash);
    }
};

/**
 * Decide whether the library list rests, and keep its stored read marked while it does.
 *
 * @param read - The library read the list is on.
 * @param covered - Whether another screen covers the list.
 * @param offline - Whether the device is offline, as the host says.
 * @returns `resting`: the list must not subscribe to its read. `hasRested`: it has rested once since it mounted, so from
 *   now on only the mark decides the read on a return.
 * @sideEffect Cancels and marks the stored library read, and subscribes to focus while resting.
 */
export function useCoveredLibraryRead(
    read: LibraryRead,
    covered: boolean,
    offline: boolean,
): { readonly resting: boolean; readonly hasRested: boolean } {
    const queryClient = useQueryClient();
    // Listened on the list's OWN stored read, not the family: a newer read on another screen must not keep an emptied
    // list resting.
    const populated = useLibraryState([], read.queryKey) === 'populated';
    const resting = covered && populated;
    const [hasRested, setHasRested] = useState(false);

    if (resting && !hasRested) {
        setHasRested(true);
    }

    const keyHash = hashKey(read.queryKey);
    const { staleTime } = read;

    useEffect(() => {
        const query = queryClient.getQueryCache().get(keyHash);

        if (!resting || query === undefined) {
            return;
        }

        // `fetchStatus`, not `isFetching`: a read waiting for the network is not fetching. Cancel BEFORE marking, because
        // a cancel restores the earlier state.
        if (query.state.fetchStatus !== 'idle') {
            void queryClient.cancelQueries({ queryKey: query.queryKey, exact: true });
            mark(queryClient, keyHash);
        }

        return focusManager.subscribe((focused) => {
            if (focused) {
                markIfOld(queryClient, keyHash, staleTime);
            }
        });
    }, [resting, keyHash, staleTime, queryClient]);

    // The cleanup runs when the device is online again, or when the list is uncovered while still offline.
    useEffect(() => {
        if (!resting || !offline) {
            return;
        }

        return () => markIfOld(queryClient, keyHash, staleTime);
    }, [resting, offline, keyHash, staleTime, queryClient]);

    return { resting, hasRested };
}
