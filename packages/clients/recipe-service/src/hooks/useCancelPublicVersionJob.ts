import { useMutation, useQueryClient } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';
import { PUBLIC_VERSION_COMMAND, rereadPublicVersionJob } from './publicVersionCommand.js';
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
        mutationFn: ({ jobId }: { readonly jobId: string; readonly recipeId?: string }) =>
            client.cancelPublicVersionJob(jobId),
        onSuccess: async (_state, { jobId, recipeId }) => {
            await rereadPublicVersionJob(queryClient, jobId);
            void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.imports });

            if (recipeId !== undefined) {
                void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.recipe(recipeId) });
            }
        },
    });
}
