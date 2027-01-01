import type { QueryClient, QueryKey } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';
import { applyRecipeCreated } from './recipeWriteCache.js';

/**
 * How every public-version command is sent: once, at the press. Publish writes a public recipe, so nothing may send it
 * again by itself (`retry`), and nothing may hold it for a connection and send it after the cook has left
 * (`networkMode`). The app's own defaults do both.
 */
export const PUBLIC_VERSION_COMMAND = { retry: false, networkMode: 'always' } as const;

/**
 * Read again after a command. A read already running is stopped first, so an answer from before the command cannot
 * land after it and count as fresh.
 *
 * @sideEffect Cancels and invalidates queries.
 */
export async function readAgain(queryClient: QueryClient, queryKey: QueryKey): Promise<void> {
    await queryClient.cancelQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey });
}

/**
 * Read a job and every import again. A command knows the job's id only, and the item that the job belongs to may have
 * changed with it. The command's answer holds a state only, so it is never written into the job.
 *
 * @sideEffect Cancels and invalidates queries.
 */
export async function rereadPublicVersionJobAndImports(queryClient: QueryClient, jobId: string): Promise<void> {
    await readAgain(queryClient, recipeServiceKeys.publicVersionJob(jobId));
    await readAgain(queryClient, recipeServiceKeys.imports);
}

/**
 * A command on a job wrote a recipe (Publish, keep private, or a Cancel that found it published): read the job and the
 * imports again, and every recipe read as after a create, which covers a private copy's detail and the private slots.
 *
 * @sideEffect Cancels and invalidates queries.
 */
export async function applyPublicVersionSaved(queryClient: QueryClient, jobId: string): Promise<void> {
    await rereadPublicVersionJobAndImports(queryClient, jobId);
    applyRecipeCreated(queryClient);
}
