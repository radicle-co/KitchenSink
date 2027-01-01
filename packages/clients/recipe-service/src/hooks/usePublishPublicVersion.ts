import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { PublishPublicVersionRequest } from '@kitchensink/schema-recipe';

import { applyPublicVersionSaved } from './applyPublicVersionSaved.js';
import { PUBLIC_VERSION_COMMAND } from './publicVersionCommand.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** Publish the cook's edited version. */
export function usePublishPublicVersion() {
    const client = useRecipeServiceClient();
    const queryClient = useQueryClient();

    return useMutation({
        ...PUBLIC_VERSION_COMMAND,
        mutationFn: ({ jobId, request }: { readonly jobId: string; readonly request: PublishPublicVersionRequest }) =>
            client.publishPublicVersion(jobId, request),
        onSuccess: (_published, { jobId }) => applyPublicVersionSaved(queryClient, jobId),
    });
}
