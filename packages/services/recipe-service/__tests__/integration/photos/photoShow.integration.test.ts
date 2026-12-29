/**
 * What the photo list, a reorder and the export answer about a photo, over the REAL HTTP pipeline with the data access
 * MOCKED (`docs/CODING_STANDARDS.md` §7.1a). The reorder runs the real DAL over a fake database.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeFakeDrizzle } from '../../../src/__testing__/makeFakeDrizzle.js';
import { makeRecipePhotoRow } from '../../../src/__fixtures__/index.js';
import { makePhotoRow } from '../../../src/account/__fixtures__/export.fixtures.js';
import { AccountExportDal } from '../../../src/account/dal/export.dal.js';
import { PHOTO_DOWNLOADS } from '../../../src/account/export.service.js';
import type { RecipeDrizzle } from '../../../src/database/client.js';
import { PhotosDal } from '../../../src/photos/dal/photos.dal.js';
import { PHOTOS_DAL } from '../../../src/photos/photos.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01J000000000000000000FREE0';
const RECIPE_ID = '00000000-0000-4000-8000-00000000a001';
const SHOWN = '00000000-0000-4000-8000-00000000b001';
const HIDDEN = '00000000-0000-4000-8000-00000000b002';
const UPLOAD = `recipes/${COOK}/${RECIPE_ID}/photos/hidden`;

const rows = [
    makeRecipePhotoRow({ id: HIDDEN, s3Key: UPLOAD, thumbnailKey: null, largeKey: null, sortOrder: 0 }),
    makeRecipePhotoRow({ id: SHOWN, thumbnailKey: 'one.thumb.jpg', largeKey: 'one.large.jpg', sortOrder: 1 }),
];
let db = makeFakeDrizzle<RecipeDrizzle>();
const empty = () => Promise.resolve([]);
let booted: BootedServiceApp;

/** One request as the cook. @sideEffect One HTTP request. */
function request(path: string, init: { method?: string; body?: string } = {}): Promise<Response> {
    return asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}${path}`, {
            ...init,
            headers: { authorization: bearerFor(COOK), 'content-type': 'application/json' },
        }),
    );
}

/** A reorder to these ids, over the recipe's rows. @sideEffect One HTTP request. */
function reorder(photoIds: readonly string[]): Promise<Response> {
    // The lock read, a write for each row, and the read back.
    db.enqueue(rows, ...rows.map(() => []), rows);

    return request(`/api/v1/recipes/${RECIPE_ID}/photos/reorder`, {
        method: 'PATCH',
        body: JSON.stringify({ photoIds }),
    });
}

beforeAll(async () => {
    booted = await bootMockedRecipeApp({
        doubles: [
            {
                provide: RecipesService,
                useValue: {
                    findOwnedRecipe: () => Promise.resolve({ ownerId: COOK }),
                    findReadableRecipe: () => Promise.resolve({ ownerId: COOK }),
                },
            },
            {
                provide: PHOTOS_DAL,
                useValue: {
                    findByRecipe: () => Promise.resolve(rows),
                    // The real DAL, over the database of the running row.
                    reorder: (recipeId: string, ids: string[]) => new PhotosDal(db.db).reorder(recipeId, ids),
                },
            },
            {
                provide: AccountExportDal,
                useValue: {
                    listRecipes: empty,
                    listCollections: empty,
                    listCollectionMemberships: empty,
                    listRatings: empty,
                    listPhotos: () => Promise.resolve([makePhotoRow({ s3Key: UPLOAD })]),
                    listVersions: empty,
                    listAuthorHandles: empty,
                },
            },
            {
                provide: PHOTO_DOWNLOADS,
                useValue: {
                    presignDownload: (key: string) =>
                        Promise.resolve({
                            url: `https://store.example/${key}?signed`,
                            expiresAt: '2026-12-28T11:00:00.000Z',
                        }),
                },
            },
        ],
    });
});

beforeEach(() => {
    db = makeFakeDrizzle<RecipeDrizzle>();
});

afterAll(async () => {
    await booted.close();
});

describe('a recipe photo in an answer (integration: real pipeline, mocked data access)', () => {
    it('leaves a photo with no copy out of the photo list', async () => {
        const response = await request(`/api/v1/recipes/${RECIPE_ID}/photos`);

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject([{ id: SHOWN, key: 'one.large.jpg', order: 1 }]);
    });

    it('reorders the shown photos while a photo with no copy is there', async () => {
        expect((await reorder([SHOWN])).status).toBe(200);
    });

    it('refuses a reorder that names the photo with no copy', async () => {
        expect((await reorder([SHOWN, HIDDEN])).status).toBe(400);
    });

    it("gives the export the upload's private address, and lets nothing store the answer", async () => {
        const response = await request('/api/v1/account/export');

        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(await response.json()).toMatchObject({
            photos: [
                {
                    originalUrl: `https://store.example/${UPLOAD}?signed`,
                    originalUrlExpiresAt: '2026-12-28T11:00:00.000Z',
                },
            ],
        });
    });
});
