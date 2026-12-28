/**
 * The e2e seam over the worker's recipe sweep: one recipe's owner-id prefix in one bucket, as a count.
 */
import type { S3Client } from '@aws-sdk/client-s3';
import { recipeIdPrefix } from '@kitchensink/recipe-core';

import { sweepRecipeObjects } from '../../src/handlers/accountErasureWorker.js';

/**
 * @returns The number of objects deleted.
 * @throws The sweep's own error.
 * @sideEffect Deletes objects from S3.
 */
export const sweepOneRecipe = async (
    client: S3Client,
    bucket: string,
    ownerId: string,
    recipeId: string,
): Promise<number> => {
    const prefix = recipeIdPrefix(ownerId, recipeId);
    const result = (await sweepRecipeObjects(client, [bucket], [{ recipeId, form: 'old', prefix }])).at(0);

    if (!result) {
        throw new Error('the sweep gave no result');
    }

    if (result.error !== undefined) {
        throw new Error('the sweep of one recipe failed', { cause: result.error });
    }

    return result.deleted;
};
