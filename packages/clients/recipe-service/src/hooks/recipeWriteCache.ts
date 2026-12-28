/**
 * @module @kitchensink/recipe-service-client/hooks — what a recipe write does to the TanStack cache, stated once.
 *
 * Two writers reach the server: the mutation hooks (`useCreateRecipe`, `useUpdateRecipe`, `useDeleteRecipe`) and the offline write port
 * (`@commise/query/sync`'s outbox, whose sender calls the client directly and so bypasses the hooks). Both apply these
 * effects, so a recipe saved through the outbox refreshes the same lists and detail a hook-saved one does.
 */
import type { QueryClient } from '@tanstack/react-query';

import type { RecipeDetail } from '@kitchensink/recipe-core';

import { recipeServiceKeys } from '../queries.js';
import { forgetSavedCopy } from './useCloneRecipe.js';

/**
 * A recipe was created: every recipe query and the search cache must show it.
 *
 * @param queryClient - The app's query client.
 * @sideEffect Invalidates queries.
 */
export function applyRecipeCreated(queryClient: QueryClient): void {
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipes });
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipeSearches });
}

/**
 * A recipe was updated: write the response through to its detail (no refetch round-trip, DA3) and refresh what
 * shows it elsewhere, the private-slot standing included (an update can publish a draft).
 *
 * @param queryClient - The app's query client.
 * @param detail - The recipe the server returned.
 * @sideEffect Cancels, writes and invalidates queries.
 */
export async function applyRecipeUpdated(queryClient: QueryClient, detail: RecipeDetail): Promise<void> {
    // Cancel any in-flight `recipe(id)` GET before writing through, so a detail fetch that started stale and settles
    // after this write cannot clobber the fresh response with pre-update data.
    await queryClient.cancelQueries({ queryKey: recipeServiceKeys.recipe(detail.id) });
    queryClient.setQueryData(recipeServiceKeys.recipe(detail.id), detail);
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipeVersions(detail.id) });
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipeLists });
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipeSearches });
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.collections });
    // ADR-0073 section 12: an update can publish a draft or send a published recipe back to draft, and a slot is a private
    // PUBLISHED recipe, so the cook's private-slot standing may have moved.
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipePrivateSlots });
}

/** A page or chunk of a stored list read: every shape under `recipeLists` holds rows and the library's `total`. */
interface StoredPage {
    readonly data?: readonly { readonly id: string }[];
    readonly total: number;
}

/** A stored list read: one page, or an infinite read's pages. */
type StoredList = StoredPage | { readonly pages: readonly StoredPage[] };

/**
 * A stored list read without one recipe, or `null` when it does not hold it. Each page repeats the library's `total`,
 * so all of them go down. Pure.
 */
function withoutRecipe(list: StoredList, id: string): StoredList | null {
    const holds = (page: StoredPage): boolean => page.data?.some((recipe) => recipe.id === id) ?? false;
    const strip = (page: StoredPage): StoredPage => ({
        ...page,
        data: page.data?.filter((recipe) => recipe.id !== id),
        total: page.total - 1,
    });

    if ('pages' in list) {
        return list.pages.some(holds) ? { ...list, pages: list.pages.map(strip) } : null;
    }

    return holds(list) ? strip(list) : null;
}

/**
 * A recipe was deleted. The delete answers nothing to write through, but the server has accepted it, so the recipe
 * leaves every stored recipe list at once: a list that was not read since would otherwise show it again, on the first
 * frame of the return or for good while offline. Then every recipe query, the search cache and every collection embed go
 * stale, and a deleted copy stops counting as saved, so its source's card offers Save a copy again (A-022).
 *
 * ⛔ The order matters. The list reads are cancelled first, so one that started before the delete cannot write the
 * recipe back; the write keeps each read's own age, because taking a row out is not a new answer from the server; and
 * the invalidation comes last, because a write clears it. Synchronous: cancelling restores the earlier state before it
 * returns, and a failed promise here would report a delete the server accepted as failed.
 *
 * @param queryClient - The app's query client.
 * @param id - The id of the recipe that was deleted.
 * @sideEffect Cancels, writes and invalidates queries and removes settled save-a-copy mutations.
 */
export function applyRecipeDeleted(queryClient: QueryClient, id: string): void {
    void queryClient.cancelQueries({ queryKey: recipeServiceKeys.recipeLists });

    for (const query of queryClient.getQueryCache().findAll({ queryKey: recipeServiceKeys.recipeLists })) {
        const list = query.state.data as StoredList | undefined;
        const next = list === undefined ? null : withoutRecipe(list, id);

        if (next !== null) {
            queryClient.setQueryData(query.queryKey, next, { updatedAt: query.state.dataUpdatedAt });
        }
    }

    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipes });
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipeSearches });
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.collections });
    forgetSavedCopy(queryClient, id);
}
