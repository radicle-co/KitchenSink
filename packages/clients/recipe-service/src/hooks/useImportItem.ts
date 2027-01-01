import { useQuery } from '@tanstack/react-query';

import { importQueries } from '../queries.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** One import item by its ordinal, with the caller's import allowance. `''` asks nothing. */
export function useImportItem(importId: string, ordinal: number) {
    const client = useRecipeServiceClient();

    return useQuery({
        ...importQueries(client).item(importId, ordinal),
        enabled: importId.length > 0,
    });
}
