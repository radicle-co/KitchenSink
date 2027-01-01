/**
 * T035-test — unit tests for {@link PhotosService} over a fake {@link PhotosDal} and a mocked S3 storage
 * port (presigner + object reads).
 *
 * Pins the vertical's domain rules with NO network and NO database:
 * - `upload-url` presigns a PUT only for an allowlisted `ContentType` (jpeg/png/webp), passing the
 *   5 MB `maxBytes` bound and a recipe-scoped object key to the presigner; a disallowed type is rejected.
 * - `confirm` reads the uploaded object once, accepts jpeg/png/webp by MAGIC BYTES up to 5 MB, stores two copies
 *   and inserts the row. A try that fails leaves no file, and the whole step ends at its deadline.
 * - `list` / `delete` / `reorder` delegate to the DAL and shape rows into the `RecipePhoto` contract.
 */
import { inspect } from 'node:util';

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';

// The issue path is a different product from the log line, so it needs its own observation point.
const { mockCaptureException } = vi.hoisted(() => ({ mockCaptureException: vi.fn() }));

vi.mock('@sentry/nestjs', () => ({
    captureException: mockCaptureException,
    getClient: () => undefined,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
import {
    parseMediaKey,
    recipePhotoSchema,
    recipePhotoLargeKey,
    recipePhotoThumbnailKey,
} from '@kitchensink/recipe-core';
import {
    BadRequestException,
    ConflictException,
    HttpException,
    NotFoundException,
    PayloadTooLargeException,
    UnprocessableEntityException,
    UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { Logger } from '@nestjs/common';

import {
    MAX_UPLOAD_BYTES,
    PhotosService,
    type CdnInvalidationPort,
    type PhotoStoragePort,
    type PhotosConfig,
} from '../photos.service.js';
import type { PhotosDal } from '../dal/photos.dal.js';
import type { RecipeMediaKeysDal } from '../../media/recipeMediaKeys.dal.js';
import type { RecipesService } from '../../recipes/recipes.service.js';
import { isRecipeDomainError, notOwner, recipeNotFound } from '../../recipes/recipe.error.js';
import { makeRecipePhotoRow } from '../../__fixtures__/index.js';
import { reportableError } from '../../database/postgresError.js';
import type { RecipePhotoRow } from '../../database/schema/index.js';
import { makeDeepPng, ONE_PIXEL_PNG as PNG } from '../__fixtures__/pictureBytes.js';
import { makePhotoCopies, type PhotoCopies } from '../photoCopies.js';
import { isDeadlineExceededError } from '../../common/boundedBy.js';

// The real picture work, with a seam for the tests that end it by hand.
vi.mock('../photoCopies.js', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../photoCopies.js')>();

    return { ...actual, makePhotoCopies: vi.fn(actual.makePhotoCopies) };
});

/** A row as a save gives it: with its copy. */
const savedRow = (overrides: Parameters<typeof makeRecipePhotoRow>[0] = {}) =>
    makeRecipePhotoRow({ thumbnailKey: 'saved.thumb.jpg', ...overrides });

const OWNER = '01J000000000000000000FREE0';
const OTHER = '01J00000000000000000OTHER0';
const RECIPE_ID = '00000000-0000-4000-8000-00000000a001';
const OWNER_KEY = parseMediaKey('6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c');
const RECIPE_KEY = parseMediaKey('0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d');
const OTHER_KEY = parseMediaKey('11111111-2222-4333-8444-555555555555');
const CONFIG: PhotosConfig = { mediaCdnUrl: 'https://cdn.example.com', thumbnailMaxPx: 400, thumbnailQuality: 80 };

/**
 * A recipes service answering the two row-only permission checks — by default, a recipe the caller owns.
 *
 * ⛔ REWRITTEN. The ownership rule lives once, in `RecipesService.findOwnedRecipe`, so a non-owner is
 * simulated by that method REJECTING — and `getById`, the DETAIL read, throws, so a photos path that uses
 * the detail read as a permission check fails loudly instead of passing.
 */
function fakeRecipes(
    access: {
        readonly findReadableRecipe?: ReturnType<typeof vi.fn>;
        readonly findOwnedRecipe?: ReturnType<typeof vi.fn>;
    } = {},
): RecipesService & {
    findReadableRecipe: ReturnType<typeof vi.fn>;
    findOwnedRecipe: ReturnType<typeof vi.fn>;
} {
    return {
        findReadableRecipe: access.findReadableRecipe ?? vi.fn().mockResolvedValue({ ownerId: OWNER }),
        findOwnedRecipe: access.findOwnedRecipe ?? vi.fn().mockResolvedValue({ ownerId: OWNER }),
        getById: vi.fn().mockRejectedValue(new Error('photos must not authorize through the detail read')),
    } as unknown as RecipesService & {
        findReadableRecipe: ReturnType<typeof vi.fn>;
        findOwnedRecipe: ReturnType<typeof vi.fn>;
    };
}

/** The media keys the recipe's objects are named by; a test can hand in its own read. */
function fakeMediaKeys(
    findByRecipe = vi
        .fn<RecipeMediaKeysDal['findByRecipe']>()
        .mockResolvedValue({ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY }),
): Pick<RecipeMediaKeysDal, 'findByRecipe'> {
    return { findByRecipe };
}

// Magic-byte signatures (only the leading bytes matter to the detector).
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const HEIC = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]);
const GARBAGE = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);
/** A ready answer of the picture work. */
const COPIES: PhotoCopies = { large: PNG, small: PNG };
/** The start of a JPEG, then nothing a decoder can use. */
const GARBAGE_JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);

/** The DAL methods the service calls. */
type DalDouble = {
    [K in 'create' | 'findByKey' | 'removeUnlessSaved' | 'findByRecipe' | 'findById' | 'delete' | 'reorder']: Mock<
        PhotosDal[K]
    >;
};

function fakeDal(overrides: Partial<DalDouble> = {}): PhotosDal & DalDouble {
    const double: DalDouble = {
        create: vi.fn<PhotosDal['create']>(),
        findByKey: vi.fn<PhotosDal['findByKey']>().mockResolvedValue(undefined),
        removeUnlessSaved: vi.fn<PhotosDal['removeUnlessSaved']>(async (_recipeId, _names, remove) => {
            await remove();

            return undefined;
        }),
        // Unless a test says otherwise, the recipe holds the row that the double gave.
        findByRecipe: vi.fn<PhotosDal['findByRecipe']>(() =>
            Promise.resolve(
                [double.create, double.findByKey, double.removeUnlessSaved]
                    .flatMap((method) => method.mock.settledResults)
                    .flatMap((result) =>
                        result.type === 'fulfilled' && result.value !== undefined ? [result.value] : [],
                    )
                    .slice(-1),
            ),
        ),
        findById: vi.fn<PhotosDal['findById']>(),
        delete: vi.fn<PhotosDal['delete']>(),
        reorder: vi.fn<PhotosDal['reorder']>(),
        ...overrides,
    };

    // The class has a private field, so a double cannot be one without a cast.
    return double as unknown as PhotosDal & DalDouble;
}

/** A presigned-URL TTL the fake storage reports back so the service can echo `expiresIn`. */
const PRESIGN_TTL_SECONDS = 900;

type StorageDouble = { [K in keyof PhotoStoragePort]: Mock<PhotoStoragePort[K]> };

function fakeStorage(overrides: Partial<StorageDouble> = {}): StorageDouble {
    return {
        presignUpload: vi
            .fn<PhotoStoragePort['presignUpload']>()
            .mockResolvedValue({ uploadUrl: 'https://s3.example.com/put?sig=abc', expiresIn: PRESIGN_TTL_SECONDS }),
        readAtMost: vi.fn<PhotoStoragePort['readAtMost']>().mockResolvedValue(PNG),
        exists: vi.fn<PhotoStoragePort['exists']>().mockResolvedValue(true),
        putObject: vi.fn<PhotoStoragePort['putObject']>().mockResolvedValue(undefined),
        deleteObject: vi.fn<PhotoStoragePort['deleteObject']>().mockResolvedValue(undefined),
        ...overrides,
    };
}

/** A fake {@link CdnInvalidationPort} whose `invalidate` resolves cleanly by default. */
function fakeCdn(overrides: Partial<CdnInvalidationPort> = {}): CdnInvalidationPort {
    return {
        invalidate: vi.fn().mockResolvedValue(undefined),
        ...overrides,
    } as unknown as CdnInvalidationPort;
}

/** A promise that the test settles by hand. */
function deferred<T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((_resolve) => {
        resolve = _resolve;
    });

    return { promise, resolve };
}

/** A valid `upload-url` request body for a small image of the given content type. */
function uploadRequest(
    contentType: string,
    fileSize = 1024,
): { contentType: string; fileName: string; fileSize: number } {
    return { contentType, fileName: 'dish.jpg', fileSize };
}

/** Capture the error a rejected promise throws, or fail if it resolves. */
async function catchError(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }

    throw new Error('Expected the promise to reject, but it resolved.');
}

/** An s3 key under the recipe's media prefix, which `confirm` requires. */
function keyFor(suffix = 'photo-1'): string {
    return `recipes/${OWNER_KEY}/${RECIPE_KEY}/photos/${suffix}`;
}

describe('PhotosService.createUploadUrl', () => {
    let storage: PhotoStoragePort;
    let service: PhotosService;

    beforeEach(() => {
        storage = fakeStorage();
        service = new PhotosService(fakeDal(), storage, CONFIG, fakeRecipes(), fakeCdn(), fakeMediaKeys());
    });

    it.each(['image/jpeg', 'image/png', 'image/webp'])('presigns a PUT for the allowlisted type %s', async (type) => {
        const result = await service.createUploadUrl(OWNER, RECIPE_ID, uploadRequest(type));

        expect(result.uploadUrl).toBe('https://s3.example.com/put?sig=abc');
        expect(result.maxBytes).toBe(MAX_UPLOAD_BYTES); // 5 MB ContentLengthRange bound
        expect(result.expiresIn).toBe(PRESIGN_TTL_SECONDS); // echoed from the presigner's TTL
        expect(result.key).not.toContain(RECIPE_ID);
        expect(result.key).not.toContain(OWNER);
        expect(storage.presignUpload).toHaveBeenCalledWith(
            expect.objectContaining({ contentType: type, maxBytes: MAX_UPLOAD_BYTES, s3Key: result.key }),
        );
    });

    it('reads the media keys of the recipe in the request', async () => {
        const keys = fakeMediaKeys();
        service = new PhotosService(fakeDal(), storage, CONFIG, fakeRecipes(), fakeCdn(), keys);

        await service.createUploadUrl(OWNER, RECIPE_ID, uploadRequest('image/jpeg'));

        expect(keys.findByRecipe).toHaveBeenCalledWith(RECIPE_ID);
    });

    it('names the object by the media keys of the recipe and its owner (never the client fileName)', async () => {
        const result = await service.createUploadUrl(OWNER, RECIPE_ID, {
            contentType: 'image/jpeg',
            fileName: '../../etc/passwd',
            fileSize: 1024,
        });

        expect(result.key.startsWith(`recipes/${OWNER_KEY}/${RECIPE_KEY}/photos/`)).toBe(true);
        expect(result.key).not.toContain('passwd'); // the client-supplied name never shapes the key
    });

    it.each(['image/heic', 'image/heif', 'image/gif', 'application/pdf', 'text/plain'])(
        'rejects the disallowed content type %s without presigning',
        async (type) => {
            const error = await catchError(service.createUploadUrl(OWNER, RECIPE_ID, uploadRequest(type)));

            expect(error).toBeInstanceOf(UnsupportedMediaTypeException);
            expect(storage.presignUpload).not.toHaveBeenCalled();
        },
    );

    it('rejects a declared fileSize over the 5 MB limit BEFORE presigning (413)', async () => {
        const error = await catchError(
            service.createUploadUrl(OWNER, RECIPE_ID, uploadRequest('image/jpeg', MAX_UPLOAD_BYTES + 1)),
        );

        expect(error).toBeInstanceOf(PayloadTooLargeException);
        expect(storage.presignUpload).not.toHaveBeenCalled();
    });

    it('presigns a declared fileSize exactly at the 5 MB boundary', async () => {
        const result = await service.createUploadUrl(OWNER, RECIPE_ID, uploadRequest('image/jpeg', MAX_UPLOAD_BYTES));

        expect(result.uploadUrl).toBe('https://s3.example.com/put?sig=abc');
        expect(storage.presignUpload).toHaveBeenCalledOnce();
    });
});

/** The three names of one upload: the file, its small copy, its large copy. */
function namesOf(key: string): string[] {
    return [key, recipePhotoThumbnailKey(key), recipePhotoLargeKey(key)];
}

/** A service over these doubles, with a recipe the caller owns. */
function serviceWith(dal: PhotosDal, storage: PhotoStoragePort): PhotosService {
    return new PhotosService(dal, storage, CONFIG, fakeRecipes(), fakeCdn(), fakeMediaKeys());
}

/** The names a storage double was told to delete. */
function deleted(storage: StorageDouble): string[] {
    return storage.deleteObject.mock.calls.map(([name]) => name);
}

describe('the order that a confirm answers', () => {
    const row = (id: string, sortOrder: number): RecipePhotoRow => savedRow({ recipeId: RECIPE_ID, id, sortOrder });
    const hidden = savedRow({ recipeId: RECIPE_ID, id: 'p-hidden', thumbnailKey: null, largeKey: null, sortOrder: 0 });
    const added = row('p-added', 2);
    const recipeRows = (): Mock => vi.fn().mockResolvedValue([hidden, row('p-earlier', 1), added, row('p-later', 3)]);

    it.each([
        ['a new upload', { create: vi.fn().mockResolvedValue(added) }],
        ['an upload that is saved already', { findByKey: vi.fn().mockResolvedValue(added) }],
    ])('is the one the list gives, for %s after a photo that is not shown', async (_what, dal) => {
        const findByRecipe = recipeRows();
        const service = serviceWith(fakeDal({ ...dal, findByRecipe }), fakeStorage());

        const response = await service.confirm(OWNER, RECIPE_ID, keyFor());

        expect(findByRecipe).toHaveBeenCalledWith(RECIPE_ID);
        expect([response.id, response.order]).toStrictEqual(['p-added', 2]);
        expect((await service.list(OWNER, RECIPE_ID)).map((photo) => [photo.id, photo.order])).toStrictEqual([
            ['p-earlier', 1],
            ['p-added', 2],
            ['p-later', 3],
        ]);
    });

    it('fails without removing the saved photo when the read after the save fails, and a retry answers it', async () => {
        const failure = new Error('read failed');
        const findByRecipe = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue([added]);
        const findByKey = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue(added);
        const removeUnlessSaved = vi.fn<PhotosDal['removeUnlessSaved']>();
        const create = vi.fn().mockResolvedValue(added);
        const dal = fakeDal({ create, findByKey, findByRecipe, removeUnlessSaved });
        const storage = fakeStorage();
        const service = serviceWith(dal, storage);

        await expect(service.confirm(OWNER, RECIPE_ID, keyFor())).rejects.toBe(failure);
        expect(removeUnlessSaved).not.toHaveBeenCalled();
        expect(storage.deleteObject).not.toHaveBeenCalled();

        await expect(service.confirm(OWNER, RECIPE_ID, keyFor())).resolves.toMatchObject({ id: 'p-added', order: 1 });
    });
});

describe('PhotosService.confirm', () => {
    it.each([
        ['image/jpeg', 'jpeg'],
        ['image/png', 'png'],
        ['image/webp', 'webp'],
    ] as const)('stores both copies of a %s, then saves the row with the detected type', async (detected, format) => {
        const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 1, g: 2, b: 3 } } })
            .toFormat(format)
            .toBuffer();
        const row = savedRow({ recipeId: RECIPE_ID, contentType: detected });
        const create = vi.fn().mockResolvedValue(row);
        const storage = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(bytes) });

        const response = await serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, keyFor());

        const [, thumbnailKey, largeKey] = namesOf(keyFor());
        expect(vi.mocked(storage.putObject).mock.calls.map(([put]) => [put.s3Key, put.contentType])).toEqual([
            [thumbnailKey, 'image/jpeg'],
            [largeKey, 'image/jpeg'],
        ]);
        expect(create).toHaveBeenCalledWith(
            {
                recipeId: RECIPE_ID,
                s3Key: keyFor(),
                thumbnailKey,
                largeKey,
                contentType: detected,
                sizeBytes: bytes.length,
            },
            expect.anything(),
        );
        expect(recipePhotoSchema.safeParse(response).success).toBe(true);
        // The answer shows the large copy, which is a JPEG whatever was sent.
        expect(response).toMatchObject({
            key: row.largeKey,
            url: `${CONFIG.mediaCdnUrl}/${String(row.largeKey)}`,
            contentType: 'image/jpeg',
            order: 1,
        });
        expect(storage.deleteObject).not.toHaveBeenCalled();
    });

    it.each([
        ['bytes that are no picture', GARBAGE],
        ['a HEIC picture', HEIC],
        ['an empty file', new Uint8Array()],
        ['a picture that is cut off', JPEG],
        ['rubbish that starts like a WebP', WEBP],
    ])('answers 422 for %s, removes the three names and saves nothing', async (_what, bytes) => {
        const create = vi.fn();
        const storage = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(bytes) });

        const error = await catchError(serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(error).toBeInstanceOf(UnprocessableEntityException);
        expect(create).not.toHaveBeenCalled();
        expect(deleted(storage)).toEqual(namesOf(keyFor()));
    });

    it('reads the file once, and at most one byte past the limit', async () => {
        const storage = fakeStorage();
        const create = vi.fn().mockResolvedValue(savedRow());

        await serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, keyFor());

        expect(vi.mocked(storage.readAtMost).mock.calls.map(([name, count]) => [name, count])).toEqual([
            [keyFor(), MAX_UPLOAD_BYTES + 1],
        ]);
    });

    it('accepts a file of exactly 5 MB, and answers 413 for one byte more and removes it', async () => {
        const create = vi.fn().mockResolvedValue(savedRow());
        const atLimit = new Uint8Array(MAX_UPLOAD_BYTES);
        atLimit.set(PNG);
        const fits = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(atLimit) });

        await serviceWith(fakeDal({ create }), fits).confirm(OWNER, RECIPE_ID, keyFor());

        const over = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(new Uint8Array(MAX_UPLOAD_BYTES + 1)) });
        const error = await catchError(serviceWith(fakeDal(), over).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(create).toHaveBeenCalledOnce();
        expect(error).toBeInstanceOf(PayloadTooLargeException);
        expect(deleted(over)).toEqual(namesOf(keyFor()));
    });

    it('answers 400 when no file is there, and removes nothing', async () => {
        const removeUnlessSaved = vi.fn();
        const storage = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(undefined) });

        const error = await catchError(
            serviceWith(fakeDal({ removeUnlessSaved }), storage).confirm(OWNER, RECIPE_ID, keyFor()),
        );

        expect(error).toBeInstanceOf(BadRequestException);
        expect(removeUnlessSaved).not.toHaveBeenCalled();
    });

    it.each([
        ['the small copy', '.thumb.jpg'],
        ['the large copy', '.large.jpg'],
    ])('answers 400 for the name of %s, and reads and removes nothing', async (_what, suffix) => {
        const storage = fakeStorage();
        const findByKey = vi.fn<PhotosDal['findByKey']>();
        const removeUnlessSaved = vi.fn<PhotosDal['removeUnlessSaved']>();
        const dal = fakeDal({ findByKey, removeUnlessSaved });

        const error = await catchError(serviceWith(dal, storage).confirm(OWNER, RECIPE_ID, `${keyFor()}${suffix}`));

        expect(error).toBeInstanceOf(BadRequestException);
        expect(storage.readAtMost).not.toHaveBeenCalled();
        expect(findByKey).not.toHaveBeenCalled();
        expect(removeUnlessSaved).not.toHaveBeenCalled();
    });

    it('reports a failed removal without the values of its statement', async () => {
        const failure = new DrizzleQueryError('delete from recipe_photos', [keyFor()], new Error('away'));
        const dal = fakeDal({
            create: vi.fn().mockRejectedValue(new Error('the database is away')),
            removeUnlessSaved: vi.fn<PhotosDal['removeUnlessSaved']>().mockRejectedValue(failure),
        });
        mockCaptureException.mockClear();

        await catchError(serviceWith(dal, fakeStorage()).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(mockCaptureException).toHaveBeenCalledTimes(1);
        expect(inspect(mockCaptureException.mock.calls, { depth: 10 })).not.toContain(keyFor());
    });

    it('answers a photo that is saved already, without touching its files', async () => {
        const row = makeRecipePhotoRow({ recipeId: RECIPE_ID, s3Key: keyFor(), thumbnailKey: `${keyFor()}.thumb.jpg` });
        const removeUnlessSaved = vi.fn<PhotosDal['removeUnlessSaved']>();
        const dal = fakeDal({ findByKey: vi.fn().mockResolvedValue(row), removeUnlessSaved });
        const storage = fakeStorage();

        const response = await serviceWith(dal, storage).confirm(OWNER, RECIPE_ID, keyFor());

        expect(response.id).toBe(row.id);
        expect(storage.readAtMost).not.toHaveBeenCalled();
        expect(storage.putObject).not.toHaveBeenCalled();
        expect(removeUnlessSaved).not.toHaveBeenCalled();
    });

    it('answers 409 for a saved photo that has no copy', async () => {
        const row = makeRecipePhotoRow({ s3Key: keyFor(), thumbnailKey: null, largeKey: null });
        const dal = fakeDal({ findByKey: vi.fn().mockResolvedValue(row) });

        const error = await catchError(serviceWith(dal, fakeStorage()).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(error).toBeInstanceOf(ConflictException);
    });

    it.each([
        ['the read fails', { readAtMost: vi.fn().mockRejectedValue(new Error('the store is away')) }],
        ['a copy cannot be stored', { putObject: vi.fn().mockRejectedValue(new Error('S3 5xx')) }],
    ])('passes the fault on unchanged when %s (500), and removes the three names', async (_what, overrides) => {
        const create = vi.fn();
        const storage = fakeStorage(overrides);
        const fault = await catchError(serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(fault).toBeInstanceOf(Error);
        expect(fault).not.toBeInstanceOf(HttpException);
        expect(create).not.toHaveBeenCalled();
        expect(deleted(storage)).toEqual(namesOf(keyFor()));
    });

    it('waits for the write that goes on when the other failed, before it removes', async () => {
        const second = deferred<boolean>();
        const putObject = vi.fn().mockRejectedValueOnce(new Error('S3 5xx')).mockReturnValueOnce(second.promise);
        const storage = fakeStorage({ putObject });
        const answer = catchError(serviceWith(fakeDal(), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        await vi.waitFor(() => {
            expect(putObject).toHaveBeenCalledTimes(2);
        });
        await new Promise((resolve) => setImmediate(resolve));
        expect(storage.deleteObject).not.toHaveBeenCalled();
        second.resolve(true);
        await answer;

        expect(deleted(storage)).toEqual(namesOf(keyFor()));
    });

    it.each([
        ['the recipe is full', new ConflictException('full')],
        ['the database fails', new Error('the database is away')],
    ])('removes the three names when the save fails because %s', async (_what, failure) => {
        const storage = fakeStorage();
        const dal = fakeDal({ create: vi.fn().mockRejectedValue(failure) });

        await expect(serviceWith(dal, storage).confirm(OWNER, RECIPE_ID, keyFor())).rejects.toBe(failure);

        expect(deleted(storage)).toEqual(namesOf(keyFor()));
    });

    it('answers the saved photo when the removal finds that the save went through', async () => {
        const row = makeRecipePhotoRow({ recipeId: RECIPE_ID, s3Key: keyFor(), thumbnailKey: `${keyFor()}.thumb.jpg` });
        const dal = fakeDal({
            create: vi
                .fn()
                .mockRejectedValue(new DrizzleQueryError('insert', [keyFor()], new Error('the answer was lost'))),
            removeUnlessSaved: vi.fn().mockResolvedValue(row),
        });
        const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

        await expect(serviceWith(dal, fakeStorage()).confirm(OWNER, RECIPE_ID, keyFor())).resolves.toMatchObject({
            id: row.id,
        });
        // The fault is not the cook's answer, so the log is where it stays.
        const lines = warn.mock.calls.map(([line]) => String(line));
        warn.mockRestore();
        expect(lines).toEqual([expect.stringContaining('Database statement failed: insert')]);
        // The ORM's own message is the statement with its values, the upload's name among them.
        expect(lines.join()).not.toContain(keyFor());
    });

    it('keeps the first answer when a file cannot be removed, and reports it', async () => {
        const failure = new Error('AccessDenied');
        const storage = fakeStorage({
            readAtMost: vi.fn().mockResolvedValue(GARBAGE),
            deleteObject: vi.fn().mockRejectedValueOnce(failure).mockResolvedValue(undefined),
        });
        mockCaptureException.mockClear();

        const error = await catchError(serviceWith(fakeDal(), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(error).toBeInstanceOf(UnprocessableEntityException);
        expect(mockCaptureException.mock.calls).toEqual([[failure]]);
    });

    /** A fault of the database with this SQLSTATE, as the ORM throws it. */
    function databaseFault(code: string): DrizzleQueryError {
        const cause = new DatabaseError('refused', 0, 'error');
        cause.code = code;

        return new DrizzleQueryError('select', [], cause);
    }

    it('answers 500 when the removal does not get the lock, and removes nothing', async () => {
        const blocked = databaseFault('55P03');
        const dal = fakeDal({ removeUnlessSaved: vi.fn().mockRejectedValue(blocked) });
        const storage = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(GARBAGE) });
        mockCaptureException.mockClear();

        await expect(serviceWith(dal, storage).confirm(OWNER, RECIPE_ID, keyFor())).rejects.toBe(blocked);

        expect(mockCaptureException).not.toHaveBeenCalled();
        expect(storage.deleteObject).not.toHaveBeenCalled();
    });

    it('keeps the first answer when the removal fails for another reason, and reports it', async () => {
        const fault = databaseFault('57P01');
        const dal = fakeDal({ removeUnlessSaved: vi.fn().mockRejectedValue(fault) });
        const storage = fakeStorage({ readAtMost: vi.fn().mockResolvedValue(GARBAGE) });
        mockCaptureException.mockClear();

        const error = await catchError(serviceWith(dal, storage).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(error).toBeInstanceOf(UnprocessableEntityException);
        // The report form of the fault: its state, not the error itself, which holds the statement's values.
        expect(mockCaptureException.mock.calls).toEqual([[reportableError(fault)]]);
        expect(reportableError(fault)).not.toBe(fault);
    });

    it.each([
        ['cannot be read', 'unreadable', () => Promise.resolve(GARBAGE_JPEG)],
        // Its header alone says it is over the limit.
        ['is too large to open', 'tooLarge', () => makeDeepPng(9000, 9000, { cutData: true })],
    ])('logs why a picture that %s was refused, and nothing that names it', async (_what, reason, make) => {
        const bytes = await make();
        const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        const storage = fakeStorage({ readAtMost: vi.fn<PhotoStoragePort['readAtMost']>().mockResolvedValue(bytes) });

        await catchError(serviceWith(fakeDal(), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        const lines = warn.mock.calls.map(([line]) => String(line));
        warn.mockRestore();
        // An unreadable picture's line goes on with the image library's own words.
        const words = reason === 'unreadable' ? ' \\S[\\s\\S]*' : '';
        expect(lines).toEqual([
            expect.stringMatching(new RegExp(`^A picture was refused \\(${reason}\\)\\.${words}$`, 'u')),
        ]);
        expect(lines.join()).not.toContain(RECIPE_ID);
    });

    it('answers 409 when the save gives a row that has no copy', async () => {
        const create = vi
            .fn<PhotosDal['create']>()
            .mockResolvedValue(makeRecipePhotoRow({ thumbnailKey: null, largeKey: null }));

        const error = await catchError(
            serviceWith(fakeDal({ create }), fakeStorage()).confirm(OWNER, RECIPE_ID, keyFor()),
        );

        expect(error).toBeInstanceOf(ConflictException);
    });

    // The two limits run on the real clock: a store call that never answers must still give the lock back.
    it('gives up on a check that never answers, so the save ends', async () => {
        // A ready picture, so real picture work cannot use up the deadline before the check is asked.
        vi.mocked(makePhotoCopies).mockResolvedValueOnce(COPIES);
        // Measured from the stalled call, so the time of the picture work does not count.
        let askedAt = 0;
        const storage = fakeStorage({
            exists: vi.fn<PhotoStoragePort['exists']>(() => {
                askedAt ||= performance.now();

                return new Promise<boolean>(() => undefined);
            }),
        });
        const create = vi.fn<PhotosDal['create']>(async (_input, guard) => {
            await guard.filesPresent();

            return savedRow();
        });

        const error = await catchError(serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        expect(isDeadlineExceededError(error)).toBe(true);
        expect(storage.exists).toHaveBeenCalled();
        // The check's own limit of 1.5 s, not the request's deadline of 5 s.
        expect(performance.now() - askedAt).toBeLessThan(3000);
        expect(deleted(storage)).toEqual(namesOf(keyFor()));
    });

    it('gives up on a removal that never answers, and keeps the first answer', async () => {
        // Measured from the stalled call, so the time of the picture work does not count.
        let askedAt = 0;
        const storage = fakeStorage({
            readAtMost: vi.fn().mockResolvedValue(GARBAGE),
            deleteObject: vi.fn<PhotoStoragePort['deleteObject']>(() => {
                askedAt ||= performance.now();

                return new Promise<void>(() => undefined);
            }),
        });

        const error = await catchError(serviceWith(fakeDal(), storage).confirm(OWNER, RECIPE_ID, keyFor()));

        // The removal's own limit of 1.5 s.
        expect(performance.now() - askedAt).toBeLessThan(3000);
        expect(error).toBeInstanceOf(UnprocessableEntityException);
    });

    it('tells the save whether all three files are still stored', async () => {
        const storage = fakeStorage({ exists: vi.fn((name: string) => Promise.resolve(!name.endsWith('.large.jpg'))) });
        let present: boolean | undefined;
        const create = vi.fn<PhotosDal['create']>(async (_input, guard) => {
            present = await guard.filesPresent();

            return savedRow();
        });

        await serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, keyFor());

        expect(present).toBe(false);
        expect(vi.mocked(storage.exists).mock.calls.map(([name]) => name)).toEqual(namesOf(keyFor()));
    });

    it.each([
        ['another recipe of the same cook', `recipes/${OWNER_KEY}/${OTHER_KEY}/photos/x`],
        ['another cook', `recipes/${OTHER_KEY}/${RECIPE_KEY}/photos/x`],
        ['an address that holds the ids', `recipes/${OWNER}/${RECIPE_ID}/photos/x`],
    ])('rejects the key of %s (no reads, no insert)', async (_what, key) => {
        const create = vi.fn();
        const storage = fakeStorage();

        const error = await catchError(serviceWith(fakeDal({ create }), storage).confirm(OWNER, RECIPE_ID, key));

        expect(error).toBeInstanceOf(BadRequestException);
        expect((error as BadRequestException).message).toBe('The upload key is not scoped to this recipe.');
        expect(storage.readAtMost).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
    });

    it('reads the media keys of the recipe in the request', async () => {
        const findByRecipe = vi
            .fn<RecipeMediaKeysDal['findByRecipe']>()
            .mockResolvedValue({ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY });
        const service = new PhotosService(
            fakeDal({ create: vi.fn().mockResolvedValue(savedRow()) }),
            fakeStorage(),
            CONFIG,
            fakeRecipes(),
            fakeCdn(),
            fakeMediaKeys(findByRecipe),
        );

        await service.confirm(OWNER, RECIPE_ID, keyFor());

        expect(findByRecipe).toHaveBeenCalledWith(RECIPE_ID);
    });
});

describe('PhotosService.list', () => {
    it('returns the recipe photos shaped into the RecipePhoto contract', async () => {
        const rows = [
            makeRecipePhotoRow({ id: 'p-1', recipeId: RECIPE_ID, sortOrder: 0 }),
            makeRecipePhotoRow({ id: 'p-2', recipeId: RECIPE_ID, sortOrder: 1 }),
        ];
        const dal = fakeDal({ findByRecipe: vi.fn().mockResolvedValue(rows) });
        const service = new PhotosService(dal, fakeStorage(), CONFIG, fakeRecipes(), fakeCdn(), fakeMediaKeys());

        const response = await service.list(OWNER, RECIPE_ID);

        expect(dal.findByRecipe).toHaveBeenCalledWith(RECIPE_ID);
        expect(response).toHaveLength(2);
        expect(response.every((photo) => recipePhotoSchema.safeParse(photo).success)).toBe(true);
        expect(response[0]?.url.startsWith(CONFIG.mediaCdnUrl)).toBe(true);
        expect(response.map((photo) => photo.order)).toEqual([1, 2]); // 1-based, in stored order
    });
});

/**
 * Delete one photo whose row holds these names, while the named CDN paths cannot be removed.
 *
 * @returns The names it tried to remove, the paths it cleared (one entry per request) and the faults it reported.
 */
async function deleteRow(s3Key: string, thumbnailKey: string | null, failing = new Map<string, Error>()) {
    const row = makeRecipePhotoRow({ id: 'p-1', recipeId: RECIPE_ID, s3Key, thumbnailKey, largeKey: null });
    const deleteObject = vi.fn<PhotoStoragePort['deleteObject']>((key) => {
        const failure = failing.get(`/${key}`);

        return failure === undefined ? Promise.resolve() : Promise.reject(failure);
    });
    const invalidate = vi.fn<CdnInvalidationPort['invalidate']>().mockResolvedValue(undefined);
    const service = new PhotosService(
        fakeDal({ delete: vi.fn().mockResolvedValue(row) }),
        fakeStorage({ deleteObject }),
        CONFIG,
        fakeRecipes(),
        fakeCdn({ invalidate }),
        fakeMediaKeys(),
    );

    mockCaptureException.mockClear();
    await expect(service.delete(OWNER, RECIPE_ID, 'p-1')).resolves.toBeUndefined();

    return {
        deleted: deleteObject.mock.calls.map(([key]) => key),
        cleared: invalidate.mock.calls.map(([paths]) => paths),
        reported: mockCaptureException.mock.calls.map(([error]): unknown => error),
    };
}

describe('PhotosService.delete (HAZ-051/067/039 — S3 delete + CDN invalidation)', () => {
    it('delegates to the DAL and resolves when a row was removed', async () => {
        const row = makeRecipePhotoRow({ id: 'p-1', recipeId: RECIPE_ID });
        const del = vi.fn().mockResolvedValue(row);
        const service = new PhotosService(
            fakeDal({ delete: del }),
            fakeStorage(),
            CONFIG,
            fakeRecipes(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        await expect(service.delete(OWNER, RECIPE_ID, 'p-1')).resolves.toBeUndefined();
        expect(del).toHaveBeenCalledWith(RECIPE_ID, 'p-1');
    });

    it('throws NotFound when nothing matched, and never touches S3 or the CDN', async () => {
        const del = vi.fn().mockResolvedValue(undefined);
        const storage = fakeStorage();
        const cdn = fakeCdn();
        const service = new PhotosService(
            fakeDal({ delete: del }),
            storage,
            CONFIG,
            fakeRecipes(),
            cdn,
            fakeMediaKeys(),
        );

        await expect(service.delete(OWNER, RECIPE_ID, 'missing')).rejects.toThrow(
            new NotFoundException(`Photo missing not found on recipe ${RECIPE_ID}.`),
        );
        expect(storage.deleteObject).not.toHaveBeenCalled();
        expect(cdn.invalidate).not.toHaveBeenCalled();
    });

    it('removes and clears all three names of a photo whose row holds no thumbnail name', async () => {
        const s3Key = keyFor('orig');
        const names = namesOf(s3Key);

        const { deleted: removed, cleared } = await deleteRow(s3Key, null);

        expect(removed).toEqual(names);
        // ONE clearing request, with all three paths.
        expect(cleared).toEqual([names.map((name) => `/${name}`)]);
    });

    it('takes the small name from the row and works the large name out of the original', async () => {
        const s3Key = keyFor('orig');
        // Not the worked-out small name, so this row tells the two sources apart.
        const stored = `${s3Key}.stored-small.jpg`;
        const names = [s3Key, stored, recipePhotoLargeKey(s3Key)];

        const { deleted: removed, cleared } = await deleteRow(s3Key, stored);

        expect(removed).toEqual(names);
        expect(cleared).toEqual([names.map((name) => `/${name}`)]);
    });

    const NAMES = namesOf(keyFor('orig'));
    const PATHS = NAMES.map((name) => `/${name}`);

    it.each(PATHS)('tells the network to forget the two files that were removed when %s stays', async (stays) => {
        const failure = new Error('S3 5xx');

        const outcome = await deleteRow(keyFor('orig'), null, new Map([[stays, failure]]));

        expect(outcome).toEqual({
            deleted: NAMES,
            cleared: [PATHS.filter((path) => path !== stays)],
            reported: [failure],
        });
    });

    it('tells the network nothing when no file could be removed, and reports each failure', async () => {
        const failures = [new Error('one'), new Error('two'), new Error('three')];

        const outcome = await deleteRow(
            keyFor('orig'),
            null,
            new Map(failures.map((failure, index) => [`/${NAMES[index]}`, failure])),
        );

        expect(outcome).toEqual({ deleted: NAMES, cleared: [], reported: failures });
    });

    it('reports both reasons when two files fail for different reasons', async () => {
        const [slow, denied] = [new Error('SlowDown'), new Error('AccessDenied')];

        const outcome = await deleteRow(
            keyFor('orig'),
            null,
            new Map([
                [`/${keyFor('orig')}`, slow],
                [`/${recipePhotoLargeKey(keyFor('orig'))}`, denied],
            ]),
        );

        expect(outcome.reported).toEqual([slow, denied]);
        expect(outcome.cleared).toEqual([[`/${recipePhotoThumbnailKey(keyFor('orig'))}`]]);
    });

    /**
     * ⛔ THE ORPHAN IS REPORTED, not just logged (plan U22a step 3). The DB row is already gone when this
     * fires, so nothing references the object any more: there is no sweeper, no retry and no second chance,
     * and the residue is a photo of the user's that outlived their delete. HAZ-039 calls that tolerable only
     * because the path is expected to succeed almost always — which is a statement the operator has to be
     * able to check. A log line does not group, does not alert, and does not say WHICH S3 failure it was,
     * and throttling and a permissions regression need opposite responses.
     */
    it('⛔ raises an issue when the S3 delete fails, because the object is now orphaned', async () => {
        const row = makeRecipePhotoRow({ id: 'p-1', recipeId: RECIPE_ID, s3Key: keyFor('orig'), thumbnailKey: null });
        const failure = new Error('AccessDenied');
        const storage = fakeStorage({ deleteObject: vi.fn().mockRejectedValue(failure) });
        const service = new PhotosService(
            fakeDal({ delete: vi.fn().mockResolvedValue(row) }),
            storage,
            CONFIG,
            fakeRecipes(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        mockCaptureException.mockClear();
        await service.delete(OWNER, RECIPE_ID, 'p-1');

        expect(mockCaptureException).toHaveBeenCalledWith(failure);
    });

    it('⚠️ raises NO issue on a successful delete — an issue per photo is how a project becomes ignored', async () => {
        const row = makeRecipePhotoRow({ id: 'p-2', recipeId: RECIPE_ID, s3Key: keyFor('orig'), thumbnailKey: null });
        const service = new PhotosService(
            fakeDal({ delete: vi.fn().mockResolvedValue(row) }),
            fakeStorage(),
            CONFIG,
            fakeRecipes(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        mockCaptureException.mockClear();
        await service.delete(OWNER, RECIPE_ID, 'p-2');

        expect(mockCaptureException).not.toHaveBeenCalled();
    });

    it('does not fail the request when CDN invalidation fails after a successful S3 delete', async () => {
        const row = makeRecipePhotoRow({ id: 'p-1', recipeId: RECIPE_ID, s3Key: keyFor('orig'), thumbnailKey: null });
        const del = vi.fn().mockResolvedValue(row);
        const deleteObject = vi.fn<PhotoStoragePort['deleteObject']>().mockResolvedValue(undefined);
        const invalidate = vi
            .fn<CdnInvalidationPort['invalidate']>()
            .mockRejectedValue(new Error('CloudFront throttled'));
        const service = new PhotosService(
            fakeDal({ delete: del }),
            fakeStorage({ deleteObject }),
            CONFIG,
            fakeRecipes(),
            fakeCdn({ invalidate }),
            fakeMediaKeys(),
        );

        // The origin object is genuinely gone; only the CDN edge cache may still serve it until TTL expiry
        // (the accepted HAZ-039 residual) — that must not surface as a failed delete request to the caller.
        await expect(service.delete(OWNER, RECIPE_ID, 'p-1')).resolves.toBeUndefined();
        expect(deleteObject.mock.calls.map(([key]) => key)).toEqual([
            row.s3Key,
            recipePhotoThumbnailKey(row.s3Key),
            recipePhotoLargeKey(row.s3Key),
        ]);
        expect(invalidate).toHaveBeenCalledTimes(1);
    });
});

describe('PhotosService.reorder', () => {
    it('delegates the ordered ids to the DAL and shapes the reordered rows', async () => {
        const rows = [makeRecipePhotoRow({ id: 'p-2', sortOrder: 0 }), makeRecipePhotoRow({ id: 'p-1', sortOrder: 1 })];
        const reorder = vi.fn().mockResolvedValue(rows);
        const service = new PhotosService(
            fakeDal({ reorder }),
            fakeStorage(),
            CONFIG,
            fakeRecipes(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        const response = await service.reorder(OWNER, RECIPE_ID, ['p-2', 'p-1']);

        expect(reorder).toHaveBeenCalledWith(RECIPE_ID, ['p-2', 'p-1']);
        expect(response.map((photo) => photo.id)).toEqual(['p-2', 'p-1']);
        expect(response.every((photo) => recipePhotoSchema.safeParse(photo).success)).toBe(true);
    });

    // The DAL returns null when the request is not an exact permutation of the current photos (validated
    // atomically in-tx); the service must surface that as a 400, not pass null through to row shaping.
    it('rejects a non-permutation reorder (DAL null) with 400 BadRequest', async () => {
        const reorder = vi.fn().mockResolvedValue(null);
        const service = new PhotosService(
            fakeDal({ reorder }),
            fakeStorage(),
            CONFIG,
            fakeRecipes(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        await expect(service.reorder(OWNER, RECIPE_ID, ['p-1'])).rejects.toBeInstanceOf(BadRequestException);
    });
});

describe('PhotosService recipe-ownership authorization', () => {
    // A PUBLIC recipe owned by OWNER: readable by anyone, owned only by OWNER — so for OTHER the read passes
    // and the owner check answers NOT_OWNER. Drives the mutation-rejection + public-read-allowed cases.
    const publicOwnedByOwner = (): RecipesService =>
        fakeRecipes({ findOwnedRecipe: vi.fn().mockRejectedValue(notOwner(RECIPE_ID)) });
    // A private recipe of another owner: not even visible, so BOTH checks answer RECIPE_NOT_FOUND (W8-a.4).
    const privateOtherOwner = (): RecipesService =>
        fakeRecipes({
            findReadableRecipe: vi.fn().mockRejectedValue(recipeNotFound(RECIPE_ID)),
            findOwnedRecipe: vi.fn().mockRejectedValue(recipeNotFound(RECIPE_ID)),
        });
    // A missing recipe: both checks answer RECIPE_NOT_FOUND.
    const missingRecipe = (): RecipesService =>
        fakeRecipes({
            findReadableRecipe: vi.fn().mockRejectedValue(recipeNotFound(RECIPE_ID)),
            findOwnedRecipe: vi.fn().mockRejectedValue(recipeNotFound(RECIPE_ID)),
        });

    it('reads authorize through findReadableRecipe and mutations through findOwnedRecipe — never getById', async () => {
        const recipes = fakeRecipes();
        const dal = fakeDal({ findByRecipe: vi.fn().mockResolvedValue([]) });
        const service = new PhotosService(dal, fakeStorage(), CONFIG, recipes, fakeCdn(), fakeMediaKeys());

        await service.list(OTHER, RECIPE_ID);
        expect(recipes.findReadableRecipe).toHaveBeenCalledWith(OTHER, RECIPE_ID);

        await service.createUploadUrl(OWNER, RECIPE_ID, uploadRequest('image/jpeg'));
        expect(recipes.findOwnedRecipe).toHaveBeenCalledWith(OWNER, RECIPE_ID);
    });

    it('createUploadUrl rejects a non-owner before presigning', async () => {
        const storage = fakeStorage();
        const service = new PhotosService(fakeDal(), storage, CONFIG, publicOwnedByOwner(), fakeCdn(), fakeMediaKeys());

        const error = await catchError(service.createUploadUrl(OTHER, RECIPE_ID, uploadRequest('image/jpeg')));

        expect(isRecipeDomainError(error)).toBe(true);
        expect(storage.presignUpload).not.toHaveBeenCalled();
    });

    it('confirm rejects a non-owner before reading the object or inserting', async () => {
        const create = vi.fn();
        const storage = fakeStorage();
        const service = new PhotosService(
            fakeDal({ create }),
            storage,
            CONFIG,
            publicOwnedByOwner(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        const error = await catchError(service.confirm(OTHER, RECIPE_ID, keyFor()));

        expect(isRecipeDomainError(error)).toBe(true);
        expect(storage.readAtMost).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
    });

    it('delete rejects a non-owner without touching the DAL', async () => {
        const del = vi.fn();
        const service = new PhotosService(
            fakeDal({ delete: del }),
            fakeStorage(),
            CONFIG,
            publicOwnedByOwner(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        await catchError(service.delete(OTHER, RECIPE_ID, 'p-1'));

        expect(del).not.toHaveBeenCalled();
    });

    it('reorder rejects a non-owner without touching the DAL', async () => {
        const reorder = vi.fn();
        const service = new PhotosService(
            fakeDal({ reorder }),
            fakeStorage(),
            CONFIG,
            publicOwnedByOwner(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        await catchError(service.reorder(OTHER, RECIPE_ID, ['p-1']));

        expect(reorder).not.toHaveBeenCalled();
    });

    // ⛔ REWRITTEN: not NOT_OWNER, which is not what the route answers — a private recipe the caller cannot
    // see is RECIPE_NOT_FOUND (404), never a 403 that would confirm it exists.
    it('propagates RECIPE_NOT_FOUND when the recipe is private and owned by someone else', async () => {
        const service = new PhotosService(
            fakeDal(),
            fakeStorage(),
            CONFIG,
            privateOtherOwner(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        const error = await catchError(service.list(OTHER, RECIPE_ID));

        expect(isRecipeDomainError(error) && error.code).toBe('RECIPE_NOT_FOUND');
    });

    it('propagates RECIPE_NOT_FOUND for a missing recipe', async () => {
        const service = new PhotosService(
            fakeDal(),
            fakeStorage(),
            CONFIG,
            missingRecipe(),
            fakeCdn(),
            fakeMediaKeys(),
        );

        const error = await catchError(service.list(OWNER, RECIPE_ID));

        expect(isRecipeDomainError(error) && error.code).toBe('RECIPE_NOT_FOUND');
    });

    it('allows listing a PUBLIC recipe owned by someone else (read is owner-or-public)', async () => {
        const rows = [makeRecipePhotoRow({ recipeId: RECIPE_ID })];
        const dal = fakeDal({ findByRecipe: vi.fn().mockResolvedValue(rows) });
        const service = new PhotosService(dal, fakeStorage(), CONFIG, publicOwnedByOwner(), fakeCdn(), fakeMediaKeys());

        await expect(service.list(OTHER, RECIPE_ID)).resolves.toHaveLength(1);
    });
});

describe('PhotosService.confirm — the deadline and the one picture at a time', () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.mocked(makePhotoCopies).mockReset();
    });

    /** Picture work that each call ends by hand. */
    function handEndedPictures(): { started: () => number; end: (call: number) => void } {
        const calls: ReturnType<typeof deferred<PhotoCopies>>[] = [];
        vi.mocked(makePhotoCopies).mockImplementation(() => {
            const call = deferred<PhotoCopies>();
            calls.push(call);

            return call.promise;
        });

        return {
            started: () => calls.length,
            end: (call) => {
                calls.at(call)?.resolve(COPIES);
            },
        };
    }

    /** Start a confirm, and read its outcome later. */
    function start(service: PhotosService, key: string): { outcome: () => unknown } {
        let outcome: unknown = 'running';

        const settle = async (): Promise<void> => {
            try {
                outcome = await service.confirm(OWNER, RECIPE_ID, key);
            } catch (error) {
                outcome = error;
            }
        };

        void settle();

        return { outcome: () => outcome };
    }

    /** Let time pass, and everything that waits on it run. */
    const pass = async (milliseconds: number): Promise<void> => {
        await vi.advanceTimersByTimeAsync(milliseconds);
    };

    it('stops at 5 seconds: it removes, and the work that ends later stores and saves nothing', async () => {
        const pictures = handEndedPictures();
        const create = vi.fn();
        const storage = fakeStorage();
        const call = start(serviceWith(fakeDal({ create }), storage), keyFor());

        await pass(4999);
        expect(call.outcome()).toBe('running');
        await pass(1);
        expect(call.outcome()).toBeInstanceOf(Error);
        expect(call.outcome()).not.toBeInstanceOf(HttpException);
        expect(deleted(storage)).toEqual(namesOf(keyFor()));

        pictures.end(0);
        await pass(0);

        expect(storage.putObject).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
    });

    it('stops at 5 seconds when the read of the media keys does not end', async () => {
        const hanging = vi.fn<RecipeMediaKeysDal['findByRecipe']>(() => new Promise(() => undefined));
        const storage = fakeStorage();
        const call = start(
            new PhotosService(fakeDal(), storage, CONFIG, fakeRecipes(), fakeCdn(), fakeMediaKeys(hanging)),
            keyFor(),
        );

        await pass(5000);

        expect(call.outcome()).toBeInstanceOf(Error);
        expect(storage.readAtMost).not.toHaveBeenCalled();
    });

    it('stores when the work ends before the deadline, and tells the save the time left', async () => {
        const pictures = handEndedPictures();
        let remaining: number | undefined;
        const create = vi.fn<PhotosDal['create']>((_input, guard) => {
            remaining = guard.remainingMs();

            return Promise.resolve(savedRow());
        });
        const storage = fakeStorage();
        start(serviceWith(fakeDal({ create }), storage), keyFor());

        await pass(4000);
        pictures.end(0);
        await pass(0);

        expect(storage.putObject).toHaveBeenCalledTimes(2);
        expect(remaining).toBe(1000);
    });

    it('waits for an insert that runs past the deadline, and answers the photo it saved', async () => {
        vi.mocked(makePhotoCopies).mockResolvedValue(COPIES);
        const inserted = deferred<ReturnType<typeof makeRecipePhotoRow>>();
        const create = vi.fn<PhotosDal['create']>(() => inserted.promise);
        const storage = fakeStorage();
        const row = savedRow();
        const call = start(serviceWith(fakeDal({ create }), storage), keyFor());

        await pass(6000);
        expect(call.outcome()).toBe('running');
        inserted.resolve(row);
        await pass(0);

        expect(call.outcome()).toMatchObject({ id: row.id });
        expect(storage.deleteObject).not.toHaveBeenCalled();
    });

    it('gives up at the deadline on a file check that never answers', async () => {
        const pictures = handEndedPictures();
        const storage = fakeStorage({
            exists: vi.fn<PhotoStoragePort['exists']>(() => new Promise<boolean>(() => undefined)),
        });
        const create = vi.fn<PhotosDal['create']>(async (_input, guard) => {
            await guard.filesPresent();

            return savedRow();
        });
        const call = start(serviceWith(fakeDal({ create }), storage), keyFor());

        await pass(4500);
        pictures.end(0);
        await pass(0);
        expect(call.outcome()).toBe('running');
        await pass(500);

        expect(call.outcome()).toBeInstanceOf(Error);
    });

    it('stops the writes at the deadline, and both have ended before the first removal', async () => {
        vi.mocked(makePhotoCopies).mockResolvedValue(COPIES);
        const events: string[] = [];
        const putObject = vi.fn<PhotoStoragePort['putObject']>(
            (put, signal) =>
                new Promise((_resolve, reject) => {
                    signal.addEventListener('abort', () => {
                        events.push(`write ended ${put.s3Key.slice(-9)}`);
                        reject(new Error('aborted'));
                    });
                }),
        );
        const deleteObject = vi.fn(() => {
            events.push('removal');

            return Promise.resolve();
        });
        const create = vi.fn();
        start(serviceWith(fakeDal({ create }), fakeStorage({ putObject, deleteObject })), keyFor());

        await pass(5000);

        expect(events).toEqual(['write ended thumb.jpg', 'write ended large.jpg', 'removal', 'removal', 'removal']);
        expect(create).not.toHaveBeenCalled();
    });

    it('starts the next picture only when the one before has really ended', async () => {
        const pictures = handEndedPictures();
        const service = serviceWith(
            fakeDal({ create: vi.fn().mockResolvedValue(makeRecipePhotoRow()) }),
            fakeStorage(),
        );
        const first = start(service, keyFor('one'));
        await pass(4000);
        start(service, keyFor('two'));

        await pass(1000);
        expect(first.outcome()).toBeInstanceOf(Error);
        await pass(1000);
        expect(pictures.started()).toBe(1);

        pictures.end(0);
        await pass(0);

        expect(pictures.started()).toBe(2);
    });

    it('never starts a picture whose deadline passed while it waited', async () => {
        const pictures = handEndedPictures();
        const service = serviceWith(fakeDal(), fakeStorage());
        start(service, keyFor('one'));
        await pass(1000);
        const second = start(service, keyFor('two'));

        await pass(5000);
        expect(second.outcome()).toBeInstanceOf(Error);
        pictures.end(0);
        await pass(0);

        expect(pictures.started()).toBe(1);
    });
});
