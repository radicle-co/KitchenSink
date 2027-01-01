import { useMutation, useQueryClient } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';
import {
    applyPublicVersionSaved,
    PUBLIC_VERSION_COMMAND,
    readAgain,
    rereadPublicVersionJobAndImports,
} from './publicVersionCommand.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/**
 * Cancel a job. The job names no recipe, so a caller with a saved private copy (`both` and `later`) passes its
 * `recipeId` to have that recipe read again.
 */
export function useCancelPublicVersionJob() {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();

    return useMutation({
        ...PUBLIC_VERSION_COMMAND,
        mutationFn: ({ jobId }: { readonly jobId: string; readonly recipeId: string | undefined }) =>
            client.cancelPublicVersionJob(jobId),
        onSuccess: async ({ state }, { jobId, recipeId }) => {
            // A published job stays published, so the recipe lists, the search and the places are old too.
            await (state === 'published'
                ? applyPublicVersionSaved(queryClient, jobId)
                : rereadPublicVersionJobAndImports(queryClient, jobId));

            if (recipeId !== undefined) {
                await readAgain(queryClient, recipeServiceKeys.recipe(recipeId));
            }
        },
    });
}
