import { useMutation, useQueryClient } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';
import { PUBLIC_VERSION_COMMAND, readAgain } from './publicVersionCommand.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** Have the version written again. */
export function useRetryPublicVersion() {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();

    return useMutation({
        ...PUBLIC_VERSION_COMMAND,
        mutationFn: (jobId: string) => client.retryPublicVersion(jobId),
        onSuccess: (_state, jobId) => readAgain(queryClient, recipeServiceKeys.publicVersionJob(jobId)),
    });
}
