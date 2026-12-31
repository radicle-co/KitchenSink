/**
 * The photo upload's `upload-url` and `confirm` steps over the REAL HTTP pipeline, their dependencies MOCKED
 * (`docs/CODING_STANDARDS.md` §7.1a): the address the first signs, and the status of each way the second can end.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseMediaKey, recipePhotoSchema } from '@kitchensink/recipe-core';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeRecipePhotoRow } from '../../../src/__fixtures__/index.js';
import type { PhotosDal } from '../../../src/photos/dal/photos.dal.js';
import { RecipeMediaKeysDal } from '../../../src/media/recipeMediaKeys.dal.js';
import { PHOTOS_CDN, PHOTOS_DAL, PHOTOS_STORAGE, type PhotoStoragePort } from '../../../src/photos/photos.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { ONE_PIXEL_PNG } from '../../../src/photos/__fixtures__/pictureBytes.js';
import { maxPhotosExceeded } from '../../../src/photos/photo.error.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01J000000000000000000FREE0';
const RECIPE_ID = '00000000-0000-4000-8000-00000000a001';
const OWNER_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const RECIPE_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';
const KEY = `recipes/${OWNER_KEY}/${RECIPE_KEY}/photos/one`;

const dal = {
    findByKey: vi.fn<PhotosDal['findByKey']>(),
    create: vi.fn<PhotosDal['create']>(),
    findByRecipe: vi.fn<PhotosDal['findByRecipe']>(),
    removeUnlessSaved: vi.fn<PhotosDal['removeUnlessSaved']>(),
};
const storage = {
    presignUpload: vi.fn<PhotoStoragePort['presignUpload']>(),
    readAtMost: vi.fn<PhotoStoragePort['readAtMost']>(),
    putObject: vi.fn<PhotoStoragePort['putObject']>(),
};
const SAVED = makeRecipePhotoRow({ s3Key: KEY, thumbnailKey: `${KEY}.thumb.jpg` });
let booted: BootedServiceApp;

/** The last step for one name. @sideEffect One HTTP request. */
function postConfirm(key: string): Promise<Response> {
    return asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}/api/v1/recipes/${RECIPE_ID}/photos/confirm`, {
            method: 'POST',
            headers: { authorization: bearerFor(COOK), 'content-type': 'application/json' },
            body: JSON.stringify({ key, contentType: 'image/png' }),
        }),
    );
}

/** The status of the last step for one name. @sideEffect One HTTP request. */
async function confirm(key = KEY): Promise<number> {
    return (await postConfirm(key)).status;
}

beforeAll(async () => {
    booted = await bootMockedRecipeApp({
        doubles: [
            { provide: RecipesService, useValue: { findOwnedRecipe: () => Promise.resolve({ ownerId: COOK }) } },
            { provide: PHOTOS_DAL, useValue: dal },
            {
                provide: RecipeMediaKeysDal,
                useValue: {
                    findByRecipe: () =>
                        Promise.resolve({ ownerKey: parseMediaKey(OWNER_KEY), recipeKey: parseMediaKey(RECIPE_KEY) }),
                },
            },
            { provide: PHOTOS_STORAGE, useValue: storage },
            { provide: PHOTOS_CDN, useValue: { invalidate: () => Promise.resolve() } },
        ],
    });
});

beforeEach(() => {
    storage.presignUpload.mockReset().mockResolvedValue({ uploadUrl: 'https://store.example/put', expiresIn: 900 });
    dal.findByKey.mockReset().mockResolvedValue(undefined);
    dal.create.mockReset().mockResolvedValue(SAVED);
    dal.findByRecipe.mockReset().mockResolvedValue([SAVED]);
    dal.removeUnlessSaved.mockReset().mockResolvedValue(undefined);
    storage.readAtMost.mockReset().mockResolvedValue(ONE_PIXEL_PNG);
    storage.putObject.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
    await booted.close();
});

describe('asking for an upload address (integration: real pipeline, mocked dependencies)', () => {
    it('signs and answers an address under the media keys of the recipe, with neither id in it', async () => {
        const response = await asPrincipal(COOK, () =>
            fetch(`${booted.baseUrl}/api/v1/recipes/${RECIPE_ID}/photos/upload-url`, {
                method: 'POST',
                headers: { authorization: bearerFor(COOK), 'content-type': 'application/json' },
                body: JSON.stringify({ fileName: 'soup.png', contentType: 'image/png', fileSize: 1000 }),
            }),
        );
        const signed = storage.presignUpload.mock.calls[0]?.[0].s3Key;

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ key: signed });
        expect(signed?.startsWith(`recipes/${OWNER_KEY}/${RECIPE_KEY}/photos/`)).toBe(true);
        expect(signed).not.toContain(COOK);
        expect(signed).not.toContain(RECIPE_ID);
    });
});

describe('confirming a photo upload (integration: real pipeline, mocked dependencies)', () => {
    it('answers 201 for a new photo and for a repeat of a saved one', async () => {
        expect(await confirm()).toBe(201);
        dal.findByKey.mockResolvedValue(SAVED);
        expect(await confirm()).toBe(201);
        expect(dal.create).toHaveBeenCalledOnce();
    });

    it('answers the place that the list gives, after a photo that is not shown', async () => {
        const hidden = makeRecipePhotoRow({ id: 'p-hidden', thumbnailKey: null, largeKey: null, sortOrder: 0 });
        const added = { ...SAVED, sortOrder: 1 };
        dal.create.mockResolvedValue(added);
        dal.findByRecipe.mockResolvedValue([hidden, added]);

        const response = await postConfirm(KEY);

        expect(recipePhotoSchema.parse(await response.json())).toMatchObject({ id: added.id, order: 1 });
    });

    it.each<[number, string, () => unknown]>([
        [400, 'no file is there', () => storage.readAtMost.mockResolvedValue(undefined)],
        [
            409,
            'the saved photo has no copy',
            () => {
                const bare = makeRecipePhotoRow({ thumbnailKey: null, largeKey: null });
                dal.findByKey.mockResolvedValue(bare);
                dal.findByRecipe.mockResolvedValue([bare]);
            },
        ],
        [409, 'the recipe is full', () => dal.create.mockRejectedValue(maxPhotosExceeded(RECIPE_ID, 10))],
        [413, 'the file is too large', () => storage.readAtMost.mockResolvedValue(new Uint8Array(5 * 1024 * 1024 + 1))],
        [422, 'the file is no picture', () => storage.readAtMost.mockResolvedValue(new Uint8Array([1, 2, 3]))],
        [500, 'the read fails', () => storage.readAtMost.mockRejectedValue(new Error('the store is away'))],
        [500, 'a copy cannot be stored', () => storage.putObject.mockRejectedValue(new Error('S3 5xx'))],
        [500, 'the save fails', () => dal.create.mockRejectedValue(new Error('the database is away'))],
    ])('answers %i when %s', async (status, _when, arrange) => {
        arrange();

        expect(await confirm()).toBe(status);
    });

    it('answers 500 when the deadline passes', async () => {
        storage.readAtMost.mockImplementation(() => new Promise(() => undefined));

        expect(await confirm()).toBe(500);
    });

    it('answers 400 for the name of a copy', async () => {
        expect(await confirm(`${KEY}.large.jpg`)).toBe(400);
    });
});
