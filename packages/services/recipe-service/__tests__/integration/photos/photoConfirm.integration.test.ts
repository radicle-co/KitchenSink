/**
 * `POST /api/v1/recipes/{id}/photos/confirm` over the REAL HTTP pipeline, its dependencies MOCKED
 * (`docs/CODING_STANDARDS.md` §7.1a): the status of each way the step can end.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeRecipePhotoRow } from '../../../src/__fixtures__/index.js';
import type { PhotosDal } from '../../../src/photos/dal/photos.dal.js';
import { PHOTOS_CDN, PHOTOS_DAL, PHOTOS_STORAGE, type PhotoStoragePort } from '../../../src/photos/photos.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { maxPhotosExceeded } from '../../../src/photos/photo.error.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01J000000000000000000FREE0';
const RECIPE_ID = '00000000-0000-4000-8000-00000000a001';
const KEY = `recipes/${COOK}/${RECIPE_ID}/photos/one`;

/** A real 1 by 1 PNG. */
const PNG = new Uint8Array(
    Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
    ),
);

const dal = {
    findByKey: vi.fn<PhotosDal['findByKey']>(),
    create: vi.fn<PhotosDal['create']>(),
    removeUnlessSaved: vi.fn<PhotosDal['removeUnlessSaved']>(),
};
const storage = {
    readAtMost: vi.fn<PhotoStoragePort['readAtMost']>(),
    putObject: vi.fn<PhotoStoragePort['putObject']>(),
};
let booted: BootedServiceApp;

/** The last step for one name. @sideEffect One HTTP request. */
async function confirm(key = KEY): Promise<number> {
    const response = await asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}/api/v1/recipes/${RECIPE_ID}/photos/confirm`, {
            method: 'POST',
            headers: { authorization: bearerFor(COOK), 'content-type': 'application/json' },
            body: JSON.stringify({ key, contentType: 'image/png' }),
        }),
    );

    return response.status;
}

beforeAll(async () => {
    booted = await bootMockedRecipeApp({
        doubles: [
            { provide: RecipesService, useValue: { findOwnedRecipe: () => Promise.resolve({ ownerId: COOK }) } },
            { provide: PHOTOS_DAL, useValue: dal },
            { provide: PHOTOS_STORAGE, useValue: storage },
            { provide: PHOTOS_CDN, useValue: { invalidate: () => Promise.resolve() } },
        ],
    });
});

beforeEach(() => {
    dal.findByKey.mockReset().mockResolvedValue(undefined);
    dal.create.mockReset().mockResolvedValue(makeRecipePhotoRow({ s3Key: KEY, thumbnailKey: `${KEY}.thumb.jpg` }));
    dal.removeUnlessSaved.mockReset().mockResolvedValue(undefined);
    storage.readAtMost.mockReset().mockResolvedValue(PNG);
    storage.putObject.mockReset().mockResolvedValue(undefined);
});

afterAll(async () => {
    await booted.close();
});

describe('confirming a photo upload (integration: real pipeline, mocked dependencies)', () => {
    it('answers 201 for a new photo and for a repeat of a saved one', async () => {
        expect(await confirm()).toBe(201);
        dal.findByKey.mockResolvedValue(makeRecipePhotoRow({ s3Key: KEY, thumbnailKey: `${KEY}.thumb.jpg` }));
        expect(await confirm()).toBe(201);
        expect(dal.create).toHaveBeenCalledOnce();
    });

    it.each<[number, string, () => unknown]>([
        [400, 'no file is there', () => storage.readAtMost.mockResolvedValue(undefined)],
        [
            409,
            'the saved photo has no copy',
            () => dal.findByKey.mockResolvedValue(makeRecipePhotoRow({ thumbnailKey: null })),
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
