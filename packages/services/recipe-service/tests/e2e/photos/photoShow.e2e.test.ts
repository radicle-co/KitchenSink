/**
 * What an answer of the service holds about a recipe photo, against a real PostgreSQL and LocalStack S3: a copy's
 * address (large, else small) or no photo, and never the name or the address of the upload. The one exception is the
 * cook's own export, which gives a private address that opens the upload.
 *
 * The rows are written directly, because the last step of an upload always stores both copies.
 */
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
    recipePhotoKeyPrefix,
    recipePhotoLargeKey,
    recipePhotoSchema,
    recipePhotoThumbnailKey,
} from '@kitchensink/recipe-core';

import { buildRecipeOpenApiDocument } from '../../../contract/openapi.js';
import { accountExportSchema } from '../../../src/account/account.schema.js';
import type { RecipeDrizzle } from '../../../src/database/client.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import { collections, recipeCollections } from '../../../src/database/schema/collections.js';
import { recipePhotos } from '../../../src/database/schema/photos.js';
import { recipes } from '../../../src/database/schema/recipes.js';
import { RecipeMediaKeysDal } from '../../../src/media/recipeMediaKeys.dal.js';
import { PHOTOS_STORAGE, type PhotoStoragePort } from '../../../src/photos/photos.service.js';
import { recipeDb } from '../../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const COOK = '01JPHOTOSHOWCOOK000000000A';
const OTHER_COOK = '01JPHOTOSHOWOTHER00000000B';
const BYTES = new TextEncoder().encode('the bytes of one upload');

const roleDb = recipeDb();

/** Which copies a seeded photo has. */
type Copies = 'both' | 'small' | 'none';

/** The published routes whose answer carries a recipe photo. */
const CARRIERS = [
    '/api/v1/recipes',
    '/api/v1/recipes/{id}',
    '/api/v1/recipes/{recipeId}/photos',
    '/api/v1/search/recipes',
    '/api/v1/collections',
    '/api/v1/collections/{id}',
];

/** A seeded photo: the name of its upload and the name an answer may show. */
interface Seeded {
    readonly upload: string;
    readonly shown: string | null;
    readonly cover: string | null;
}

/** A seeded recipe and its photos, in the order of their places. */
interface SeededRecipe {
    readonly id: string;
    readonly photos: readonly Seeded[];
}

let booted: BootedRecipeApp;
let db: RecipeDrizzle;
let collectionId: string;
const seeded: SeededRecipe[] = [];

/** A recipe of `ownerId` with one photo for each entry of `copies`. @sideEffect Database writes. */
async function seedRecipe(ownerId: string, copies: readonly Copies[]): Promise<SeededRecipe> {
    const rows = await db
        .insert(recipes)
        .values({
            ownerId,
            title: 'Saffron Showcase',
            visibility: 'public',
            ingredientNamesText: 'saffron',
            servings: 1,
            prepTimeMinutes: 5,
            cookTimeMinutes: 10,
            totalTimeMinutes: 15,
            cuisine: 'Italian',
        })
        .returning({ id: recipes.id });
    const id = rows[0]?.id ?? '';
    const photos: Seeded[] = [];

    const mediaKeys = await booted.app.get(RecipeMediaKeysDal).findByRecipe(id);

    // The last place is written first, so a read that does not order its rows shows it.
    for (const [sortOrder, has] of [...copies.entries()].reverse()) {
        const upload = `${recipePhotoKeyPrefix(mediaKeys)}${String(sortOrder)}`;
        const thumbnailKey = has === 'none' ? null : recipePhotoThumbnailKey(upload);
        const largeKey = has === 'both' ? recipePhotoLargeKey(upload) : null;
        await db
            .insert(recipePhotos)
            .values({ recipeId: id, s3Key: upload, thumbnailKey, largeKey, contentType: 'image/png', sortOrder });
        photos.unshift({ upload, shown: largeKey ?? thumbnailKey, cover: thumbnailKey });
    }

    return { id, photos };
}

/** Every text value in a JSON value. Pure. */
function textsIn(value: unknown): string[] {
    if (typeof value === 'string') {
        return [value];
    }

    return typeof value === 'object' && value !== null ? Object.values(value).flatMap(textsIn) : [];
}

/** Whether `text` IS this stored name, or an address of it. Pure. */
const names = (text: string, name: string): boolean =>
    text === name || new URL(text, 'x:/').pathname.endsWith(`/${name}`);

/** One read. @sideEffect One HTTP request. */
async function read(path: string): Promise<{ status: number; texts: string[] }> {
    const response = await fetch(`${booted.baseUrl}${path}`);

    return { status: response.status, texts: textsIn(await response.json()) };
}

/**
 * The reads of each GET route of the service's published list. The list is closed: a route that is added to the
 * service fails the first test until it is placed here.
 */
function readsByRoute(): Readonly<Record<string, readonly string[]>> {
    const ids = seeded.map((recipe) => recipe.id);
    const own = ids.slice(0, -1);
    const unknown = '00000000-0000-4000-8000-00000000dead';

    return {
        '/health': ['/health'],
        '/health/ready': ['/health/ready'],
        '/api/v1/recipes': ['/api/v1/recipes?pageSize=50'],
        '/api/v1/recipes/private-slots': ['/api/v1/recipes/private-slots'],
        '/api/v1/recipes/{id}': ids.map((id) => `/api/v1/recipes/${id}`),
        '/api/v1/recipes/{id}/source-correction': ids.map((id) => `/api/v1/recipes/${id}/source-correction`),
        '/api/v1/recipes/{recipeId}/photos': ids.map((id) => `/api/v1/recipes/${id}/photos`),
        '/api/v1/recipes/{recipeId}/versions': own.map((id) => `/api/v1/recipes/${id}/versions`),
        '/api/v1/recipes/{recipeId}/versions/{versionNumber}': own.map((id) => `/api/v1/recipes/${id}/versions/1`),
        '/api/v1/recipe-parse-jobs/{id}': [`/api/v1/recipe-parse-jobs/${unknown}`],
        '/api/v1/search/recipes': ['/api/v1/search/recipes?q=saffron&pageSize=50'],
        '/api/v1/ingredients/search': ['/api/v1/ingredients/search?q=saffron'],
        '/api/v1/ingredients/food-references/{foodId}': [`/api/v1/ingredients/food-references/${unknown}`],
        '/api/v1/ingredients/by-name/proposals': ['/api/v1/ingredients/by-name/proposals?name=saffron'],
        '/api/v1/ingredients/{id}/status': [`/api/v1/ingredients/${unknown}/status`],
        '/api/v1/collections': ['/api/v1/collections'],
        '/api/v1/collections/{id}': [`/api/v1/collections/${collectionId}`],
        // The one answer that names an upload, to its own cook. The last test reads it.
        '/api/v1/account/export': [],
        '/api/v1/account/test-reset/{jobId}': [`/api/v1/account/test-reset/${unknown}`],
    };
}

beforeAll(async () => {
    booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: COOK });
    db = booted.app.get<RecipeDrizzle>(DrizzleProvider);

    // Small only; no copy at all; a photo with no copy in front of one with both, and of two with both; and another
    // cook's recipe, which is last.
    seeded.push(await seedRecipe(COOK, ['small']));
    seeded.push(await seedRecipe(COOK, ['none']));
    seeded.push(await seedRecipe(COOK, ['none', 'both']));
    seeded.push(await seedRecipe(COOK, ['none', 'both', 'both']));
    seeded.push(await seedRecipe(OTHER_COOK, ['none', 'both']));

    const created = await db
        .insert(collections)
        .values({ ownerId: COOK, name: 'Saffron', visibility: 'private' })
        .returning({ id: collections.id });
    collectionId = created[0]?.id ?? '';
    await db
        .insert(recipeCollections)
        .values(seeded.map((recipe) => ({ collectionId, recipeId: recipe.id, addedVia: 'manual' as const })));
});

afterAll(async () => {
    await db.delete(collections).where(eq(collections.ownerId, COOK));
    await db.delete(recipes).where(inArray(recipes.ownerId, [COOK, OTHER_COOK]));
    await booted.close();
});

describe('a recipe photo in an answer', () => {
    it('names no upload, on any GET route of the service', async () => {
        const reads = readsByRoute();
        const document = buildRecipeOpenApiDocument().document['paths'] as Record<string, object>;
        const published = Object.entries(document)
            .flatMap(([path, operations]) => ('get' in operations ? [path] : []))
            .sort((a, b) => a.localeCompare(b));

        expect(Object.keys(reads).sort((a, b) => a.localeCompare(b))).toEqual(published);

        const answers = await Promise.all(Object.values(reads).flat().map(read));
        const texts = answers.flatMap((answer) => answer.texts);
        const uploads = seeded.flatMap((recipe) => recipe.photos.map((photo) => photo.upload));

        expect(uploads.filter((upload) => texts.some((text) => names(text, upload)))).toEqual([]);

        // The routes that carry a recipe photo did answer, so the check above read their photos.
        const paths = Object.values(reads).flat();
        const carriers = CARRIERS.flatMap((route) => reads[route] ?? []);

        expect(carriers.filter((path) => answers[paths.indexOf(path)]?.status !== 200)).toEqual([]);
    });

    it.each([
        ['the recipe', (id: string) => `/api/v1/recipes/${id}`],
        ['its photo list', (id: string) => `/api/v1/recipes/${id}/photos`],
    ])('shows in %s the large copy, else the small one, else no photo', async (_what, path) => {
        for (const recipe of seeded) {
            const { status, texts } = await read(path(recipe.id));

            expect(status).toBe(200);

            for (const { shown, upload } of recipe.photos) {
                expect(texts.some((text) => text.includes(upload))).toBe(shown !== null);

                if (shown !== null) {
                    expect(texts.some((text) => text !== shown && names(text, shown))).toBe(true);
                }
            }
        }
    });

    it.each([
        ['the list', '/api/v1/recipes?pageSize=50', 4],
        ['search', '/api/v1/search/recipes?q=saffron&pageSize=50', 5],
        ['the collection list', '/api/v1/collections', 5],
    ])('covers a recipe in %s with the first photo that has a small copy', async (_what, path, count) => {
        const { texts } = await read(path);
        const covers = (recipe: SeededRecipe): string[] => recipe.photos.flatMap(({ cover }) => cover ?? []);
        const answered = seeded.slice(0, count);

        // Of every small copy that was stored, the answer names the first of each recipe and no other.
        expect(seeded.flatMap(covers).filter((cover) => texts.some((text) => names(text, cover)))).toEqual(
            answered.flatMap((recipe) => covers(recipe).slice(0, 1)),
        );
    });

    it('answers a repeated confirm with the place that the list gives, after a photo that is not shown', async () => {
        const recipe = seeded.at(3);
        const upload = recipe?.photos[2]?.upload ?? '';
        const url = `${booted.baseUrl}/api/v1/recipes/${recipe?.id ?? ''}/photos`;

        const confirmed = await fetch(`${url}/confirm`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ key: upload, contentType: 'image/png' }),
        });
        const photo = recipePhotoSchema.parse(await confirmed.json());
        const list = recipePhotoSchema.array().parse(await (await fetch(url)).json());

        expect(photo.order).toBe(2);
        expect(list.map((entry) => entry.order)).toEqual([1, 2]);
        expect(list[1]?.id).toBe(photo.id);
    });

    it("gives the cook an export whose private address opens the cook's own upload", async () => {
        const upload = seeded[0]?.photos[0]?.upload ?? '';
        await booted.app
            .get<PhotoStoragePort>(PHOTOS_STORAGE)
            .putObject({ s3Key: upload, body: BYTES, contentType: 'image/png' }, new AbortController().signal);

        const response = await fetch(`${booted.baseUrl}/api/v1/account/export`);
        const body = accountExportSchema.parse(await response.json());
        const photo = body.photos.find((entry) => entry.key === upload);
        const opened = await fetch(photo?.originalUrl ?? '');

        expect(response.headers.get('cache-control')).toBe('private, no-store');
        expect(new Uint8Array(await opened.arrayBuffer())).toEqual(BYTES);
        expect(Date.parse(photo?.originalUrlExpiresAt ?? '')).toBeLessThanOrEqual(Date.now() + 3_600_000);
    });
});
