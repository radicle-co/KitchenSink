import { useQuery } from '@tanstack/react-query';

import { publicVersionQueries } from '../queries.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/**
 * The later route's offer for a saved recipe. Never asked by itself: ask it with `refetch` at the press. An answer with no
 * `offer` holds a word that this app does not know.
 */
export function usePublicVersionOffer(recipeId: string) {
    const client = useRecipeServiceClient();

    return useQuery({ ...publicVersionQueries(client).offer(recipeId), enabled: false });
}
