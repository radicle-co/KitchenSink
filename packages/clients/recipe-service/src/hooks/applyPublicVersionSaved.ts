import type { QueryClient } from '@tanstack/react-query';

import { rereadPublicVersionJobAndImports } from './publicVersionCommand.js';
import { applyRecipeCreated } from './recipeWriteCache.js';

/**
 * A command on a job wrote a recipe (Publish, keep private): read the job and the imports again, and every recipe read
 * as after a create, which covers a private copy's detail and the private slots.
 *
 * @sideEffect Cancels and invalidates queries.
 */
export async function applyPublicVersionSaved(queryClient: QueryClient, jobId: string): Promise<void> {
    await rereadPublicVersionJobAndImports(queryClient, jobId);
    applyRecipeCreated(queryClient);
}
