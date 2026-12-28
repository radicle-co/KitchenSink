import type { PaginatedResponse, Recipe } from '@kitchensink/recipe-core';
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import { useEffect } from 'react';

import { recipeQueries } from '../queries.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** Page size for {@link useAllOwnerRecipes}' underlying list calls — bulk pages, not a render page. */
export const ALL_OWNER_RECIPES_PAGE_SIZE = 100;

/** The owner's whole recipe list, as far as it has been read. Only `complete` holds recipes. */
type OwnerRecipesRead =
    | {
          readonly state: 'loading';
          /** How many recipes are in. */
          readonly loaded: number;
          /** How many there are. Absent before the first page. */
          readonly total?: number;
      }
    | { readonly state: 'failed' }
    | { readonly state: 'complete'; readonly recipes: readonly Recipe[] };

/**
 * The pages as one list, each id once: the list is read by offset, so a recipe that arrives between two page reads
 * pushes the last one of a page onto the next page too. Module-level, so the query memoises the list's identity.
 */
function selectOwnerRecipes(data: InfiniteData<PaginatedResponse<Recipe>>) {
    const byId = new Map<string, Recipe>();

    for (const recipe of data.pages.flatMap((page) => page.data)) {
        if (!byId.has(recipe.id)) {
            byId.set(recipe.id, recipe);
        }
    }

    return { recipes: [...byId.values()], total: data.pages.at(-1)?.total };
}

/**
 * `GET /api/v1/recipes` — the caller's ENTIRE recipe list, eagerly paged to completion.
 *
 * The account-erasure donate election (CR-002 / U4b) is the input to an IRREVERSIBLE action: any owner-only
 * recipe the user is never shown is destroyed. So the recipes are handed out only when every page is in.
 *
 * - `complete` is decided first: a failed or running re-read keeps a complete list.
 * - `failed` means the app has stopped trying. An error with a read still running (or paused) is not that.
 * - `loading` is the remainder, so a read paused without a connection waits instead of reading as empty.
 *
 * Each opening reads anew: `gcTime: 0` drops the list when its last reader goes, and the query hands its cancel
 * signal to the request (`listInfinite`), so a read still running at that moment cannot outlive it.
 *
 * The `useEffect` is an external-system sync (driving TanStack Query's pager), not a data fetch. It asks only while the
 * query is idle: a page that PAUSES would otherwise be asked for again and again.
 *
 * @param pageSize - Page size for the underlying list calls (default {@link ALL_OWNER_RECIPES_PAGE_SIZE}).
 * @returns The one read state.
 */
export function useAllOwnerRecipes(pageSize = ALL_OWNER_RECIPES_PAGE_SIZE): OwnerRecipesRead {
    const client = useRecipeServiceClient();
    const { data, hasNextPage, fetchStatus, isError, fetchNextPage } = useInfiniteQuery({
        ...recipeQueries(client).listInfinite({ pageSize }),
        gcTime: 0,
        select: selectOwnerRecipes,
    });

    // `data` is an input: a page that answers before React draws "fetching" changes nothing else here.
    useEffect(() => {
        if (hasNextPage && fetchStatus === 'idle' && !isError) {
            void fetchNextPage();
        }
    }, [data, hasNextPage, fetchStatus, isError, fetchNextPage]);

    if (data !== undefined && !hasNextPage) {
        return { state: 'complete', recipes: data.recipes };
    }

    if (isError && fetchStatus === 'idle') {
        return { state: 'failed' };
    }

    return {
        state: 'loading',
        loaded: data?.recipes.length ?? 0,
        ...(data?.total === undefined ? {} : { total: data.total }),
    };
}
