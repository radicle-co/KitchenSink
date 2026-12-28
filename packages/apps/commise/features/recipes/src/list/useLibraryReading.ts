'use client';

/**
 * @module @commise/features-recipes/list — reads the Recipes library WITHOUT suspending, and says which of the three
 * states the screen is in. The query is returned too: the screen's refresh notice, pull-to-refresh and calorie batches
 * read the same query.
 *
 * The placeholder is load-bearing: a new sort is a new query key, and without it the list would fall back to
 * `pending` (taking the header with it) on every sort change. The search text and the chips narrow the loaded library
 * on the client, so they are not part of the key and never reach this.
 *
 * While another screen covers the list it rests (`useCoveredLibraryRead` says when and why): it drops its subscription,
 * reads nothing, and reads on the return only when the read was marked as out of date.
 */
import { useInfiniteQuery } from '@tanstack/react-query';

import { libraryReadingOf } from './libraryReading.js';
import { useCoveredLibraryRead } from './useCoveredLibraryRead.js';
import type { LibraryRead } from './useRecipeLibraryControls.js';

/**
 * @param read - The library read from `useRecipeLibraryControls`.
 * @param options - `covered`: another screen covers this list; `offline`: the device is offline. Without options, neither.
 * @returns The reading, and the query it came from.
 * @sideEffect Subscribes to, and fetches, the library query; while covered it cancels and marks it instead.
 */
export function useLibraryReading(
    read: LibraryRead,
    { covered, offline }: { readonly covered: boolean; readonly offline: boolean } = { covered: false, offline: false },
) {
    const { resting, hasRested } = useCoveredLibraryRead(read, covered, offline);
    const query = useInfiniteQuery({
        ...read,
        subscribed: !resting,
        // A list with no observer is dropped after the default cache time, and then a delete would have nothing to edit
        // while a placeholder went on showing the recipe. Sign-out still drops it (the session scope resets the cache).
        gcTime: Infinity,
        // Once it has rested, only the mark decides the read on the return; before that a mount reads when old, as usual.
        ...(hasRested
            ? { refetchOnMount: (current: { state: { isInvalidated: boolean } }) => current.state.isInvalidated }
            : {}),
        // ⛔ Inline, not `keepPreviousData`: TanStack keeps the remembered rows while the function is the SAME one, so
        // with the shared constant a deleted recipe would show again after a change of sort.
        placeholderData: (previous) => previous,
    });

    return { reading: libraryReadingOf(query), query };
}
