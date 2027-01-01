import { useMutation, useQueryClient } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';
import type { StartPublicVersionInput } from '../types.js';
import { PUBLIC_VERSION_COMMAND, readAgain } from './publicVersionCommand.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';
import { applyRecipeCreated } from './recipeWriteCache.js';

/** Start writing a public version. A Both Start also saves the item as a private recipe. */
export function useStartPublicVersion() {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();

    return useMutation({
        ...PUBLIC_VERSION_COMMAND,
        mutationFn: (input: StartPublicVersionInput) => client.startPublicVersion(input),
        onSuccess: async (job, input) => {
            await readAgain(queryClient, recipeServiceKeys.publicVersionJob(job.jobId));

            if (input.target === 'recipe') {
                await readAgain(queryClient, recipeServiceKeys.recipe(input.recipeId));

                return;
            }

            await readAgain(queryClient, recipeServiceKeys.importItem(input.importId, input.ordinal));

            if (input.request.choice === 'both') {
                applyRecipeCreated(queryClient);
            }
        },
    });
}
