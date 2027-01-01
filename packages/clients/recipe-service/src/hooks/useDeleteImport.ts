import { useMutation, useQueryClient } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';
import { PUBLIC_VERSION_COMMAND } from './publicVersionCommand.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** Delete an import with all its items. Sent once, at the press. */
export function useDeleteImport() {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();

    return useMutation({
        ...PUBLIC_VERSION_COMMAND,
        mutationFn: (importId: string) => client.deleteImport(importId),
        onSuccess: (_deleted, importId) => {
            queryClient.removeQueries({ queryKey: recipeServiceKeys.importEntries(importId) });
        },
    });
}
