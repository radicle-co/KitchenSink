/**
 * The typed form of a public-version refusal: one class for every code of the contract's refusal list, carrying the
 * parsed refusal, the response's own status and the code. Without it an unknown `409` reads as a version conflict and a
 * `422` loses its `details`.
 */
import { describe, expect, it } from 'vitest';
import { RecipeVisibility } from '@kitchensink/recipe-core';

import { RecipeServiceClient } from '../client.js';
import {
    PublicVersionRefusedError,
    UnexpectedResponseError,
    VersionConflictError,
    isPublicVersionRefusedError,
} from '../errors.js';
import { shouldRetryRecipeServiceFailure } from '../retryPolicy.js';
import { stubFetch } from './utils/fetchDouble.js';

const RECIPE_ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';

async function failureOf(status: number, body: unknown): Promise<unknown> {
    return new RecipeServiceClient({
        baseUrl: 'https://recipes.example.test',
        token: 'tok',
        fetch: stubFetch(status, body),
    })
        .setRecipeVisibility(RECIPE_ID, RecipeVisibility.PRIVATE)
        .catch((thrown: unknown) => thrown);
}

describe('PublicVersionRefusedError', () => {
    it.each([
        [409, 'ATTEMPTS_USED', undefined],
        [409, 'ITEM_NOT_READY', undefined],
        [409, 'ITEM_NOT_PASTE', undefined],
        [409, 'IMPORT_AUTHORED_HAS_NO_CHOICE', undefined],
        [422, 'TOO_SIMILAR', undefined],
        [503, 'CHECK_UNAVAILABLE', undefined],
        [409, 'PRIVATE_COPY_CHANGED', undefined],
        [409, 'LINES_CHANGED', undefined],
        [403, 'AGE_CONFIRM_NEEDED', undefined],
        [409, 'NOT_RETRYABLE', undefined],
        [409, 'NOT_KEEPABLE', undefined],
        [409, 'ITEM_SAVED', { recipeId: RECIPE_ID }],
        [409, 'PUBLIC_VERSION_EXISTS', { recipeId: null }],
        [409, 'OFFER_CHANGED', { offer: { kind: 'choice', credit: 'free' } }],
        [422, 'FACT_FLAGS', { flags: [{ kind: 'factAdded', line: 'salt' }] }],
        [409, 'LINES_UNREAD', { lines: [{ place: 2, text: 'a pinch' }] }],
        [422, 'UNSAFE_CHARACTERS', { reason: 'lookAlike', word: 'sаlt', field: { kind: 'step', index: 0 } }],
    ])('reads a %i %s with its details and the response status', async (status, code, details) => {
        const error = await failureOf(status, { code, message: 'no', ...(details && { details }) });

        expect(error).toBeInstanceOf(PublicVersionRefusedError);
        expect(error).toMatchObject({
            status,
            code,
            refusal: { code, message: 'no', ...(details && { details }) },
        });
        expect(isPublicVersionRefusedError(error)).toBe(true);
        expect(shouldRetryRecipeServiceFailure(error)).toBe(false);
    });

    it('still reads UNSAFE_CHARACTERS when a newer server sends an unknown reason and field', async () => {
        const error = await failureOf(422, {
            code: 'UNSAFE_CHARACTERS',
            message: 'no',
            details: { reason: 'newReason', word: 'w', field: { kind: 'newField' } },
        });

        expect(error).toMatchObject({ refusal: { code: 'UNSAFE_CHARACTERS', details: { word: 'w' } } });
    });

    it('leaves an unknown 409 code as it was: a version conflict', async () => {
        const error = await failureOf(409, { code: 'SOMETHING_NEWER', message: 'no' });

        expect(error).toBeInstanceOf(VersionConflictError);
        expect(isPublicVersionRefusedError(error)).toBe(false);
    });

    it('does not claim a refusal whose required details are missing', async () => {
        const error = await failureOf(422, { code: 'FACT_FLAGS', message: 'no' });

        expect(error).toBeInstanceOf(UnexpectedResponseError);
    });
});
