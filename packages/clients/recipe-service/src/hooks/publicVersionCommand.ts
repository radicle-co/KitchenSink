import type { QueryClient } from '@tanstack/react-query';

import { recipeServiceKeys } from '../queries.js';

/**
 * How every public-version command is sent: once, at the press. Publish writes a public recipe, so nothing may send it
 * again by itself (`retry`), and nothing may hold it for a connection and send it after the cook has left
 * (`networkMode`). The app's own defaults do both.
 */
export const PUBLIC_VERSION_COMMAND = { retry: false, networkMode: 'always' } as const;

/**
 * Read a job again after a command. A read already running is stopped first, so an answer from before the command
 * cannot land after it. The command's answer holds a state only, so it is never written into the job.
 *
 * @sideEffect Cancels and invalidates the job's query.
 */
export async function rereadPublicVersionJob(queryClient: QueryClient, jobId: string): Promise<void> {
    const queryKey = recipeServiceKeys.publicVersionJob(jobId);
    await queryClient.cancelQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey });
}

/**
 * Read a job and every import again. A command knows the job's id only, and the item that the job belongs to may have
 * changed with it.
 *
 * @sideEffect Cancels and invalidates queries.
 */
export async function rereadPublicVersionJobAndImports(queryClient: QueryClient, jobId: string): Promise<void> {
    await rereadPublicVersionJob(queryClient, jobId);
    void queryClient.invalidateQueries({ queryKey: recipeServiceKeys.imports });
}
