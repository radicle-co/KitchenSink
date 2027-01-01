import { useQuery } from '@tanstack/react-query';

import { publicVersionQueries } from '../queries.js';
import type { QueryEnableOptions } from './queryEnableOptions.js';
import { useRecipeServiceClient } from './recipeServiceProvider.js';

/** `GET /api/v1/public-version-jobs/{jobId}` — one job, polled while it is being written. `''` asks nothing. */
export function usePublicVersionJob(jobId: string, options: QueryEnableOptions = {}) {
    const client = useRecipeServiceClient();

    return useQuery({
        ...publicVersionQueries(client).job(jobId),
        enabled: (options.enabled ?? true) && jobId.length > 0,
    });
}
