/**
 * `DELETE /api/v1/recipes/{id}/photos/{photoId}` over the REAL HTTP pipeline, its dependencies MOCKED
 * (`docs/CODING_STANDARDS.md` §7.1a): the network is told to forget exactly the files that were removed.
 */
import 'reflect-metadata';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeRecipePhotoRow } from '../../../src/__fixtures__/index.js';
import { PHOTOS_CDN, PHOTOS_DAL, PHOTOS_STORAGE } from '../../../src/photos/photos.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01J000000000000000000FREE0';
const RECIPE_ID = '00000000-0000-4000-8000-00000000a001';
const PHOTO_ID = '00000000-0000-4000-8000-00000000d001';
const ORIGINAL = `recipes/${COOK}/${RECIPE_ID}/photos/orig`;

const deleteObject = vi.fn<(key: string) => Promise<void>>();
const invalidate = vi.fn<(paths: readonly string[]) => Promise<void>>().mockResolvedValue(undefined);
let booted: BootedServiceApp;

/** Delete the photo, with the files named here failing. @sideEffect One HTTP request. */
async function deletePhoto(failing: readonly string[]): Promise<Response> {
    deleteObject.mockImplementation((key) =>
        failing.includes(key) ? Promise.reject(new Error('S3 5xx')) : Promise.resolve(),
    );

    return asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}/api/v1/recipes/${RECIPE_ID}/photos/${PHOTO_ID}`, {
            method: 'DELETE',
            headers: { authorization: bearerFor(COOK) },
        }),
    );
}

beforeAll(async () => {
    booted = await bootMockedRecipeApp({
        doubles: [
            { provide: RecipesService, useValue: { findOwnedRecipe: () => Promise.resolve({ ownerId: COOK }) } },
            {
                provide: PHOTOS_DAL,
                useValue: {
                    delete: () =>
                        Promise.resolve(makeRecipePhotoRow({ s3Key: ORIGINAL, thumbnailKey: `${ORIGINAL}.thumb.jpg` })),
                },
            },
            { provide: PHOTOS_STORAGE, useValue: { deleteObject } },
            { provide: PHOTOS_CDN, useValue: { invalidate } },
        ],
    });
});

afterEach(() => {
    invalidate.mockClear();
});

afterAll(async () => {
    await booted.close();
});

describe('deleting a photo (integration: real pipeline, mocked dependencies)', () => {
    it('tells the network to forget the two files that were removed', async () => {
        const response = await deletePhoto([`${ORIGINAL}.thumb.jpg`]);

        expect(response.status).toBe(204);
        expect(invalidate.mock.calls).toEqual([[[`/${ORIGINAL}`, `/${ORIGINAL}.large.jpg`]]]);
    });

    it('tells the network nothing when no file could be removed', async () => {
        const response = await deletePhoto([ORIGINAL, `${ORIGINAL}.thumb.jpg`, `${ORIGINAL}.large.jpg`]);

        expect(response.status).toBe(204);
        expect(invalidate).not.toHaveBeenCalled();
    });
});
