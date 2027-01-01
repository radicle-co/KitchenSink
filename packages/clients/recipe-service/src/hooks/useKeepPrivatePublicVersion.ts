import { useMutation, useQueryClient } from '@tanstack/react-query';

import { applyPublicVersionSaved } from './applyPublicVersionSaved.js';
import { PUBLIC_VERSION_COMMAND } from './publicVersionCommand.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** Keep the paste as a private recipe instead of publishing. */
export function useKeepPrivatePublicVersion() {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();

    return useMutation({
        ...PUBLIC_VERSION_COMMAND,
        mutationFn: (jobId: string) => client.keepPrivatePublicVersion(jobId),
        onSuccess: (_kept, jobId) => applyPublicVersionSaved(queryClient, jobId),
    });
}
