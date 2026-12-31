/**
 * The last step of a photo upload against a real PostgreSQL and LocalStack S3: what is stored after it succeeds,
 * that nothing is left after it fails, and that two calls for one upload agree, whichever takes the recipe's photo
 * lock first. A mock cannot show the lock, or how the store answers a name that holds nothing.
 */
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { ADVISORY_LOCK_CLASSES } from '@kitchensink/db-schema-guard';
import {
    recipePhotoKeyPrefix,
    recipePhotoLargeKey,
    recipePhotoSchema,
    recipePhotoThumbnailKey,
    recipeSchema,
} from '@kitchensink/recipe-core';
import { photoUploadUrlResponseSchema } from '@kitchensink/schema-recipe';

import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';
import { recipeDb } from '../../support/roleDb.js';
import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../../src/__fixtures__/index.js';
import { createRecipeDrizzle } from '../../../src/database/client.js';
import { recipePhotos } from '../../../src/database/schema/photos.js';
import { RecipeMediaKeysDal } from '../../../src/media/recipeMediaKeys.dal.js';
import { PhotosDal } from '../../../src/photos/dal/photos.dal.js';
import {
    PhotosService,
    PHOTOS_CDN,
    PHOTOS_STORAGE,
    type PhotoStoragePort,
} from '../../../src/photos/photos.service.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';

const OWNER = '01JPHOTOSTOREOWNER000000AA';
const roleDb = recipeDb();

let booted: BootedRecipeApp;
let storage: PhotoStoragePort;
let s3: S3Client;
const pools: pg.Pool[] = [];
let admin: pg.Pool;
let picture: Uint8Array;

/** A new recipe of the cook. @sideEffect One HTTP request. */
async function newRecipe(): Promise<string> {
    const response = await fetch(`${booted.baseUrl}/api/v1/recipes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
            title: 'Photo Store Recipe',
            servings: 2,
            prepTimeMinutes: 5,
            cookTimeMinutes: 10,
            totalTimeMinutes: 15,
            cuisine: 'Italian',
            tags: [],
            dietaryFlags: [],
            ingredients: [
                { ingredientId: '00000000-0000-4000-8000-0000000000bb', quantity: { kind: 'exact', value: 1 } },
            ],
            steps: [{ instruction: 'Mix.' }],
        }),
    });

    return recipeSchema.pick({ id: true }).parse(await response.json()).id;
}

/** Upload these bytes under a new name, or under none when `bytes` is absent. @sideEffect HTTP and S3 requests. */
async function upload(recipeId: string, bytes?: Uint8Array): Promise<string> {
    const response = await fetch(`${booted.baseUrl}/api/v1/recipes/${recipeId}/photos/upload-url`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
            fileName: 'dish.png',
            contentType: 'image/png',
            fileSize: Math.max(1, bytes?.length ?? 0),
        }),
    });
    const { uploadUrl, key } = photoUploadUrlResponseSchema.parse(await response.json());

    if (bytes !== undefined) {
        await fetch(uploadUrl, {
            method: 'PUT',
            headers: { 'content-type': 'image/png' },
            body: new Uint8Array(bytes),
        });
    }

    return key;
}

/** The last step. @sideEffect One HTTP request. */
async function confirm(recipeId: string, key: string): Promise<{ status: number; id?: string }> {
    const response = await fetch(`${booted.baseUrl}/api/v1/recipes/${recipeId}/photos/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key, contentType: 'image/png' }),
    });
    const id =
        response.status === 201 ? recipePhotoSchema.pick({ id: true }).parse(await response.json()).id : undefined;

    return { status: response.status, id };
}

/** Order two texts. Pure. */
const byText = (a: string, b: string): number => a.localeCompare(b);

/** The names stored in a recipe's photo folder, with their change marks. @sideEffect One S3 request. */
async function folder(recipeId: string): Promise<string[]> {
    const listed = await s3.send(
        new ListObjectsV2Command({
            Bucket: process.env['S3_BUCKET_PHOTOS'] ?? 'commise-photos',
            Prefix: recipePhotoKeyPrefix(await booted.app.get(RecipeMediaKeysDal).findByRecipe(recipeId)),
        }),
    );

    return (listed.Contents ?? []).map((object) => `${String(object.Key)} ${String(object.ETag)}`).sort(byText);
}

/** The names alone. */
async function names(recipeId: string): Promise<string[]> {
    return (await folder(recipeId)).map((entry) => entry.split(' ', 1).join(''));
}

/** The recipe's photo rows. @sideEffect One database read. */
async function rows(recipeId: string) {
    const db = createRecipeDrizzle(admin);

    return db.select().from(recipePhotos).where(eq(recipePhotos.recipeId, recipeId));
}

/** The three names of one upload, sorted. */
const allThree = (key: string): string[] => [key, recipePhotoThumbnailKey(key), recipePhotoLargeKey(key)].sort(byText);

beforeAll(async () => {
    booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: OWNER });
    storage = booted.app.get(PHOTOS_STORAGE);
    s3 = new S3Client({
        endpoint: process.env['S3_ENDPOINT'] ?? 'http://localhost:4566',
        region: 'us-east-1',
        forcePathStyle: true,
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    admin = new pg.Pool({ connectionString: roleDb.appUrl });
    picture = await sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 9, g: 90, b: 200 } } })
        .png()
        .toBuffer();
});

afterAll(async () => {
    await Promise.all([admin, ...pools].map((pool) => pool.end()));
    s3.destroy();
    await booted.close();
});

describe('the last step of a photo upload', () => {
    it('stores the file and both copies, and saves one row that names them', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);

        const answer = await confirm(recipeId, key);

        expect(answer.status).toBe(201);
        expect(await names(recipeId)).toEqual(allThree(key));
        expect(await rows(recipeId)).toMatchObject([
            { s3Key: key, thumbnailKey: recipePhotoThumbnailKey(key), largeKey: recipePhotoLargeKey(key) },
        ]);
    });

    it('leaves no file and no row when the large copy cannot be stored', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);
        const real = storage.putObject.bind(storage);
        const spy = vi.spyOn(storage, 'putObject').mockImplementation(async (input, signal) => {
            if (input.s3Key === recipePhotoLargeKey(key)) {
                throw new Error('the store is away');
            }

            await real(input, signal);
        });

        const answer = await confirm(recipeId, key);
        spy.mockRestore();

        expect(answer.status).toBe(500);
        expect(await names(recipeId)).toEqual([]);
        expect(await rows(recipeId)).toEqual([]);
    });

    it.each([
        ['an empty file', new Uint8Array()],
        ['a file that is no picture', new Uint8Array([1, 2, 3, 4, 5, 6])],
    ])('answers 422 for %s, and leaves no file and no row', async (_what, bytes) => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, bytes);

        const answer = await confirm(recipeId, key);

        expect(answer.status).toBe(422);
        expect(await names(recipeId)).toEqual([]);
        expect(await rows(recipeId)).toEqual([]);
    });

    it('answers 400 when nothing was uploaded under the name', async () => {
        const recipeId = await newRecipe();

        expect((await confirm(recipeId, await upload(recipeId))).status).toBe(400);
    });

    it('answers a repeat with the saved photo and writes no copy again', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);
        const first = await confirm(recipeId, key);
        const stored = await folder(recipeId);
        const spy = vi.spyOn(storage, 'putObject');

        const second = await confirm(recipeId, key);
        const writes = spy.mock.calls.length;
        spy.mockRestore();

        expect(second.id).toBe(first.id);
        expect(writes).toBe(0);
        expect(await folder(recipeId)).toEqual(stored);
    });

    it('refuses the name of a copy, and changes neither rows nor files', async () => {
        const recipeId = await newRecipe();
        const keys = [await upload(recipeId, picture), await upload(recipeId, picture)];

        for (const key of keys) {
            await confirm(recipeId, key);
        }

        const before = [await rows(recipeId), await folder(recipeId)];
        const answers = [];

        for (const key of keys) {
            for (const copy of [recipePhotoThumbnailKey(key), recipePhotoLargeKey(key)]) {
                answers.push((await confirm(recipeId, copy)).status);
            }
        }

        expect(answers).toEqual([400, 400, 400, 400]);
        expect([await rows(recipeId), await folder(recipeId)]).toEqual(before);
    });
});

describe('two calls for one upload, one of them failing', () => {
    /** A call of its own: its own database connections, and the real store behind the given changes. */
    function caller(changes: (real: PhotoStoragePort) => Partial<PhotoStoragePort>): PhotosService {
        const pool = new pg.Pool({ connectionString: roleDb.appUrl });
        pools.push(pool);

        return new PhotosService(
            new PhotosDal(createRecipeDrizzle(pool)),
            { ...storage, ...changes(storage) },
            { mediaCdnUrl: 'https://media.example.com', thumbnailMaxPx: 400, thumbnailQuality: 80 },
            booted.app.get(RecipesService),
            booted.app.get(PHOTOS_CDN),
            booted.app.get(RecipeMediaKeysDal),
        );
    }

    /** A step that stops until the test lets it go, and says when it was reached. */
    function gate(): { pass: () => Promise<void>; reached: Promise<void>; open: () => void } {
        let open!: () => void;
        let arrive!: () => void;
        const opened = new Promise<void>((resolve) => {
            open = resolve;
        });
        const reached = new Promise<void>((resolve) => {
            arrive = resolve;
        });

        return {
            pass: async () => {
                arrive();
                await opened;
            },
            reached,
            open,
        };
    }

    /** Wait until a call is seen waiting for an advisory lock. */
    async function lockWaiter(): Promise<void> {
        await vi.waitFor(
            async () => {
                const { rowCount } = await admin.query(
                    `SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND classid = $1::oid`,
                    [ADVISORY_LOCK_CLASSES.recipePhoto],
                );
                expect(rowCount).toBeGreaterThan(0);
            },
            { interval: 20, timeout: 1000 },
        );
    }

    /** How a call ended. */
    const outcomeOf = (call: Promise<unknown>): Promise<string> =>
        call.then(
            () => 'answered',
            () => 'failed',
        );

    /** The failing call: its large copy cannot be stored. */
    const noLarge =
        (large: string) =>
        (real: PhotoStoragePort): Partial<PhotoStoragePort> => ({
            putObject: async (input, signal) => {
                if (input.s3Key === large) {
                    throw new Error('the store is away');
                }

                await real.putObject(input, signal);
            },
        });

    it('answers 500 within 8.5 seconds while another holder never gives up the recipe’s lock', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);
        const holder = await admin.connect();
        await holder.query('SELECT pg_advisory_lock($1, hashtext($2))', [ADVISORY_LOCK_CLASSES.recipePhoto, recipeId]);
        const startedAt = Date.now();

        const answer = await confirm(recipeId, key);
        const took = Date.now() - startedAt;
        holder.release(true);

        expect(answer.status).toBe(500);
        expect(took).toBeLessThan(8500);
        expect(await rows(recipeId)).toEqual([]);
        // Nothing is removed without the lock.
        expect(await names(recipeId)).toEqual(allThree(key));
    });

    // An insert of the same name that is not committed yet makes this one wait on the unique index.
    it('gives an insert that never answers a time limit, and leaves nothing behind', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);
        const holder = await admin.connect();
        await holder.query('BEGIN');
        await holder.query(`INSERT INTO recipe_photos (recipe_id, s3_key, content_type) VALUES ($1, $2, 'image/png')`, [
            recipeId,
            key,
        ]);
        const startedAt = Date.now();

        const answer = await confirm(recipeId, key);
        const took = Date.now() - startedAt;
        await holder.query('ROLLBACK');
        holder.release();

        expect(answer.status).toBe(500);
        expect(took).toBeLessThan(4000);
        expect(await rows(recipeId)).toEqual([]);
        expect(await names(recipeId)).toEqual([]);
    });

    it('the removal holds the lock first: neither call saves, and nothing is left', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);
        const removal = gate();
        const failing = caller((real) => ({
            ...noLarge(recipePhotoLargeKey(key))(real),
            deleteObject: async (name, signal) => {
                await removal.pass();
                await real.deleteObject(name, signal);
            },
        }));

        const failed = outcomeOf(failing.confirm(OWNER, recipeId, key));
        await removal.reached;
        const good = outcomeOf(caller(() => ({})).confirm(OWNER, recipeId, key));
        await lockWaiter();
        removal.open();

        expect(await Promise.all([failed, good])).toEqual(['failed', 'failed']);
        expect(await rows(recipeId)).toEqual([]);
        expect(await names(recipeId)).toEqual([]);
    });

    it('the save holds the lock first: the failing call answers the saved photo, and all three files stay', async () => {
        const recipeId = await newRecipe();
        const key = await upload(recipeId, picture);
        const check = gate();
        const saving = caller((real) => ({
            exists: async (name, signal) => {
                await check.pass();

                return real.exists(name, signal);
            },
        }));

        const good = saving.confirm(OWNER, recipeId, key);
        await check.reached;
        const failing = caller(noLarge(recipePhotoLargeKey(key))).confirm(OWNER, recipeId, key);
        await lockWaiter();
        check.open();
        const [saved, answered] = await Promise.all([good, failing]);

        expect(answered.id).toBe(saved.id);
        expect(await rows(recipeId)).toHaveLength(1);
        expect(await names(recipeId)).toEqual(allThree(key));
    });
});
