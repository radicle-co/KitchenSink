/**
 * T035 — recipe-photo orchestration for the presign → upload → confirm flow.
 *
 * Sits between the controller (which supplies the authenticated owner key) and the {@link PhotosDal} +
 * an injected {@link PhotoStoragePort} (the S3 presigner + object reads and writes). It owns the rules the DAL and
 * the storage layer do not:
 * - **`upload-url`** — presigns an S3 PUT for an ALLOWLISTED `ContentType` only (jpeg/png/webp),
 *   passing the 5 MB {@link MAX_UPLOAD_BYTES} bound and a generated object key under the recipe's media prefix.
 * - **`confirm`** — reads the uploaded object ONCE, accepts jpeg/png/webp up to 5 MB by MAGIC BYTES (never the
 *   client-sent Content-Type), stores a small and a large copy made from it, and then inserts the row. It has one
 *   deadline: after it no write and no save starts. A try that fails removes the upload's three names, unless the
 *   row is saved, and a saved photo with a copy is answered as it is. There is no processing state machine.
 * - **response shaping** — persistence rows → the shared `RecipePhoto` wire contract
 *   (`{ id, recipeId, key, url, contentType, order, createdAt }`): the server resolves the full CDN `url`, and
 *   `order` is the 1-based display position.
 *
 * Input-validation failures surface as framework `HttpException`s (415/422/413/404); the 10-photo cap
 * is a domain `MAX_PHOTOS_EXCEEDED` thrown by the DAL.
 */
import * as Sentry from '@sentry/nestjs';
import { DrizzleQueryError } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';

import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    PayloadTooLargeException,
    UnprocessableEntityException,
    UnsupportedMediaTypeException,
} from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';
import pLimit from 'p-limit';
import {
    ALLOWED_RECIPE_PHOTO_MIME_TYPES,
    cdnPathForKey,
    isRecipePhotoCopyKey,
    MAX_RECIPE_PHOTO_UPLOAD_BYTES,
    recipePhotoKeyPrefix,
    recipePhotoLargeKey,
    recipePhotoOriginalKey,
    recipePhotoThumbnailKey,
    type CdnInvalidationPort,
    type RecipePhoto,
} from '@kitchensink/recipe-core';

import { PhotosDal } from './dal/photos.dal.js';
import { RecipeMediaKeysDal } from '../media/recipeMediaKeys.dal.js';
import { resolvePhotoViews } from './photoView.js';
import { isPhotoCopyError, makePhotoCopies, PHOTO_COPY_CONTENT_TYPE, type PhotoCopies } from './photoCopies.js';
import { postgresErrorOf, reportableError } from '../database/postgresError.js';
import { boundedBy } from '../common/boundedBy.js';
import { RecipesService } from '../recipes/recipes.service.js';
import type { RecipePhotoRow } from '../database/schema/index.js';

/** DI token for the photo DAL — provided by `PhotosModule` via `useFactory` over the Drizzle client. */
export const PHOTOS_DAL = 'PHOTOS_DAL';

/** DI token for the S3 storage port (presigner + object reads) — adapted from the real `S3Client`. */
export const PHOTOS_STORAGE = 'PHOTOS_STORAGE';

/**
 * DI token for the CDN-invalidation port (HAZ-051/067/039) — adapted from the real
 * `@aws-sdk/client-cloudfront` `CloudFrontClient`, or a no-op when no distribution is configured. See
 * {@link CdnInvalidationPort}.
 */
export const PHOTOS_CDN = 'PHOTOS_CDN';

/** DI token for the photos runtime config (CloudFront base URL for response shaping). */
export const PHOTOS_CONFIG = 'PHOTOS_CONFIG';

/** Re-exported so callers can type their {@link PHOTOS_CDN} provider without reaching into recipe-core. */
export type { CdnInvalidationPort };

/**
 * The hard upload size limit: 5 MB, enforced at presign (bound) and at confirm (the read, authoritative).
 * Re-exports the single recipe-core source (`MAX_RECIPE_PHOTO_UPLOAD_BYTES`) — also the client's
 * pre-transmission size guard (REQ-011) — under this module's existing local name so callers/tests are
 * unaffected; see that constant's own doc for why it lives in recipe-core, not here.
 */
export const MAX_UPLOAD_BYTES = MAX_RECIPE_PHOTO_UPLOAD_BYTES;

/**
 * The only accepted upload content types (also the only signatures `detectImageContentType` accepts).
 * Re-exports the single recipe-core allowlist (`ALLOWED_RECIPE_PHOTO_MIME_TYPES`) — also the client's
 * pre-transmission MIME guard (REQ-012) — under this module's existing local name so callers/tests are
 * unaffected; see that constant's own doc for why HEIC/HEIF are deliberately excluded from BOTH sides.
 */
export const ALLOWED_UPLOAD_CONTENT_TYPES = ALLOWED_RECIPE_PHOTO_MIME_TYPES;

/** The longest the last step may take, from its start to its save, in milliseconds. */
const CONFIRM_DEADLINE_MS = 5000;

/** The longest the storage calls made under the recipe's photo lock may take, in milliseconds. */
const STORAGE_UNDER_LOCK_MS = 1500;
// file-type parses past the bare signature (a PNG's IHDR chunk, for one), so it gets its recommended sample rather
// than the few signature bytes, or a good upload is read short. The type needs the first bytes only.
const MAGIC_BYTE_READ_LENGTH = 4100;
/** The SQLSTATE of a lock that was not free in time. */
const LOCK_NOT_AVAILABLE = '55P03';

/** Runtime configuration the photos vertical needs (the CloudFront base for the `RecipePhoto` cdn url). */
export interface PhotosConfig {
    /** CloudFront distribution base URL that fronts the photo bucket. */
    readonly mediaCdnUrl: string;
    /** Max longest-edge (px) of a photo's small copy. */
    readonly thumbnailMaxPx: number;
    /** JPEG quality (1–100) of a photo's small copy. */
    readonly thumbnailQuality: number;
}

/** The presign inputs the storage port signs into the PUT URL. */
export interface PresignUploadInput {
    /** The object key the client PUTs to (and echoes back on confirm). */
    readonly s3Key: string;
    /** The allowlisted content type to sign into the URL. */
    readonly contentType: string;
    /** The 5 MB size bound to associate with the upload. */
    readonly maxBytes: number;
}

/** A presigned upload: the URL the client PUTs to and the TTL (seconds) the signature is valid for. */
export interface PresignedUpload {
    /** The presigned S3 PUT URL. */
    readonly uploadUrl: string;
    /** The signature's validity window, in seconds. */
    readonly expiresIn: number;
}

/** An object to store: its key, bytes, and content type. */
export interface PutObjectInput {
    /** The object key (under the recipe's media prefix). */
    readonly s3Key: string;
    /** The object's bytes. */
    readonly body: Uint8Array;
    /** The content type to store the object with (CloudFront sends it with the object). */
    readonly contentType: string;
}

/** A private address that opens one stored file, and the moment it stops working (ISO 8601). */
export interface PhotoDownload {
    readonly url: string;
    readonly expiresAt: string;
}

/** What gives a cook the private address of their own upload. */
export interface PhotoDownloadPort {
    presignDownload(s3Key: string): Promise<PhotoDownload>;
}

/**
 * The narrow S3 surface the service depends on — the real adapter wraps `S3Client` + `getSignedUrl`
 * (`s3-request-presigner`); unit tests inject a mock. This is the "S3 + presigner" seam.
 */
export interface PhotoStoragePort {
    /** Presign an S3 PUT for a new photo object and return the upload URL + its expiry. */
    presignUpload(input: PresignUploadInput): Promise<PresignedUpload>;
    /** Read an object's first `byteCount` bytes, in one request. `undefined` when there is no such object. */
    readAtMost(s3Key: string, byteCount: number, signal: AbortSignal): Promise<Uint8Array | undefined>;
    /** Whether an object is stored. */
    exists(s3Key: string, signal: AbortSignal): Promise<boolean>;
    /** Write an object (a photo's copy). */
    putObject(input: PutObjectInput, signal: AbortSignal): Promise<void>;
    /** Delete an object. Deleting a name that holds nothing succeeds. */
    deleteObject(s3Key: string, signal?: AbortSignal): Promise<void>;
}

/** The client's `upload-url` request: the file it intends to upload (for the allowlist + size pre-check). */
export interface CreatePhotoUploadInput {
    /** The client's intended content type (allowlist-gated to jpeg/png/webp). */
    readonly contentType: string;
    /** The original file name (carried for the contract; the server assigns its own opaque object key). */
    readonly fileName: string;
    /** The intended object size in bytes — pre-checked against {@link MAX_UPLOAD_BYTES} before presigning. */
    readonly fileSize: number;
}

/** The `upload-url` response: the presigned target the client uploads to, its key, expiry, and size bound. */
export interface UploadUrlResponse {
    /** The presigned S3 PUT URL. */
    readonly uploadUrl: string;
    /** The object key the client MUST echo back on confirm. */
    readonly key: string;
    /** The presigned URL's validity window, in seconds. */
    readonly expiresIn: number;
    /** The maximum object size (bytes) the client must respect. */
    readonly maxBytes: number;
}

/**
 * Detect the upload's content type from its leading bytes and accept it ONLY if it is an
 * accepted upload format (JPEG/PNG/WebP). Detection is delegated to the maintained `file-type` library — it recognizes
 * these three (and hundreds of other formats, with the edge cases a hand-rolled signature check gets
 * wrong); this function's job is the SECURITY allowlist gate: a format `file-type` recognizes but that
 * is NOT accepted — notably HEIC/HEIF — returns `undefined` so the caller rejects it.
 *
 * @sideEffect None — reads the in-memory buffer only. Async because `file-type` parses the buffer.
 */
export async function detectImageContentType(
    bytes: Uint8Array,
): Promise<(typeof ALLOWED_UPLOAD_CONTENT_TYPES)[number] | undefined> {
    let detected: Awaited<ReturnType<typeof fileTypeFromBuffer>>;

    try {
        detected = await fileTypeFromBuffer(bytes);
    } catch {
        // file-type throws (EndOfStream) on a truncated/malformed buffer — treat that as "not a
        // determinable valid image", i.e. reject (→ 422), never let it escape as a 500.
        return undefined;
    }

    if (detected === undefined) {
        return undefined;
    }

    return (ALLOWED_UPLOAD_CONTENT_TYPES as readonly string[]).includes(detected.mime)
        ? (detected.mime as (typeof ALLOWED_UPLOAD_CONTENT_TYPES)[number])
        : undefined;
}

/** The three names of one upload: the file, its small copy and its large copy. Pure. */
function photoNames(s3Key: string, thumbnailKey = recipePhotoThumbnailKey(s3Key)): [string, string, string] {
    return [s3Key, thumbnailKey, recipePhotoLargeKey(s3Key)];
}

/** One request's time: the signal that fires at its deadline, and when that is. */
interface Deadline {
    readonly signal: AbortSignal;
    readonly at: number;
}

@Injectable()
export class PhotosService {
    private readonly logger = new Logger(PhotosService.name);

    /**
     * One picture at a time per task: opening a picture is bounded by the task's memory and processor. The slot
     * is held until the work really ends, also after the request that asked for it has given up.
     */
    private readonly pictureSlot = pLimit(1);

    public constructor(
        @Inject(PHOTOS_DAL) private readonly dal: PhotosDal,
        @Inject(PHOTOS_STORAGE) private readonly storage: PhotoStoragePort,
        @Inject(PHOTOS_CONFIG) private readonly config: PhotosConfig,
        private readonly recipes: RecipesService,
        @Inject(PHOTOS_CDN) private readonly cdn: CdnInvalidationPort,
        @Inject(RecipeMediaKeysDal) private readonly mediaKeys: Pick<RecipeMediaKeysDal, 'findByRecipe'>,
    ) {}

    /**
     * Read-authorize access to a recipe's photos: allowed for the owner, or for anyone on a viewable (public,
     * published) recipe. Throws `RECIPE_NOT_FOUND` (404) for a missing, tombstoned or unviewable recipe — never
     * a 403, which would confirm it exists. One row read; see {@link RecipesService.findReadableRecipe}.
     */
    private async assertCanRead(ownerId: string, recipeId: string): Promise<void> {
        await this.recipes.findReadableRecipe(ownerId, recipeId);
    }

    /**
     * Owner-only authorize a mutation on a recipe's photos. A viewable recipe owned by someone else is
     * `NOT_OWNER` (403); one the caller cannot see is `RECIPE_NOT_FOUND` (404). One row read; the rule lives
     * in {@link RecipesService.findOwnedRecipe}, not here.
     */
    private async assertOwner(ownerId: string, recipeId: string): Promise<void> {
        await this.recipes.findOwnedRecipe(ownerId, recipeId);
    }

    /**
     * Presign an S3 PUT for a new photo. Rejects any content type outside the allowlist BEFORE
     * presigning, pre-checks the declared file size against the 5 MB bound (the object is re-checked
     * authoritatively at confirm, by reading it), and scopes the generated object key to the recipe's
     * media prefix. The server assigns its own opaque object key — the client-supplied `fileName` is never used
     * to construct the key (a client-controlled key would let a caller write outside its prefix).
     *
     * @throws `UnsupportedMediaTypeException` (415) when `contentType` is not jpeg/png/webp.
     * @throws `PayloadTooLargeException` (413) when the declared `fileSize` exceeds {@link MAX_UPLOAD_BYTES}.
     */
    public async createUploadUrl(
        ownerId: string,
        recipeId: string,
        input: CreatePhotoUploadInput,
    ): Promise<UploadUrlResponse> {
        await this.assertOwner(ownerId, recipeId);

        if (!isAllowedContentType(input.contentType)) {
            throw new UnsupportedMediaTypeException(
                `Unsupported photo content type '${input.contentType}'. Allowed: ${ALLOWED_UPLOAD_CONTENT_TYPES.join(', ')}.`,
            );
        }

        if (input.fileSize > MAX_UPLOAD_BYTES) {
            throw new PayloadTooLargeException(
                `The declared file size ${input.fileSize} exceeds the ${MAX_UPLOAD_BYTES}-byte limit.`,
            );
        }

        const key = recipePhotoOriginalKey(await this.mediaKeys.findByRecipe(recipeId), randomUUID());
        const { uploadUrl, expiresIn } = await this.storage.presignUpload({
            s3Key: key,
            contentType: input.contentType,
            maxBytes: MAX_UPLOAD_BYTES,
        });

        return { uploadUrl, key, expiresIn, maxBytes: MAX_UPLOAD_BYTES };
    }

    /**
     * Confirm an uploaded object: make and store its two copies, then persist the row with the DETECTED content
     * type. A repeated call answers the photo that is saved already.
     *
     * @throws `BadRequestException` when the key is not under this recipe's media prefix, names a copy, or holds no file.
     * @throws `UnprocessableEntityException` (422) when the file can never be read as a supported picture.
     * @throws `PayloadTooLargeException` (413) when the object exceeds 5 MB.
     * @throws `ConflictException` (409) when the photo is saved and has no copy.
     * @sideEffect Reads, writes and may delete S3 objects, and may insert one `recipe_photos` row.
     */
    public async confirm(ownerId: string, recipeId: string, key: string): Promise<RecipePhoto> {
        const controller = new AbortController();
        const deadline: Deadline = { signal: controller.signal, at: Date.now() + CONFIRM_DEADLINE_MS };
        const timer = setTimeout(() => {
            controller.abort();
        }, CONFIRM_DEADLINE_MS);

        try {
            await boundedBy(deadline.signal, () => this.assertOwner(ownerId, recipeId));

            const mediaKeys = await boundedBy(deadline.signal, () => this.mediaKeys.findByRecipe(recipeId));

            if (!key.startsWith(recipePhotoKeyPrefix(mediaKeys))) {
                throw new BadRequestException('The upload key is not scoped to this recipe.');
            }

            if (isRecipePhotoCopyKey(key)) {
                throw new BadRequestException('The upload key names a copy of a photo.');
            }

            const saved = await boundedBy(deadline.signal, () => this.dal.findByKey(recipeId, key));

            return await (saved === undefined ? this.saveOrRemove(recipeId, key, deadline) : this.answerSaved(saved));
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * Save a new upload, and leave nothing behind when that fails. When the removal finds that the row was saved
     * after all, the answer is that photo.
     *
     * @sideEffect See {@link PhotosService.confirm}.
     */
    private async saveOrRemove(recipeId: string, key: string, deadline: Deadline): Promise<RecipePhoto> {
        let row: RecipePhotoRow | undefined;

        try {
            row = await this.saveUpload(recipeId, key, deadline);
        } catch (error) {
            const savedAfterAll = await this.removeUpload(recipeId, key);

            if (savedAfterAll === undefined) {
                throw error;
            }

            this.logger.warn(`A try failed on recipe ${recipeId}, but its photo is saved. ${messageOf(error)}`);

            return this.answerSaved(savedAfterAll);
        }

        if (row === undefined) {
            throw new BadRequestException('The uploaded file is not there. Upload it again.');
        }

        // Checked again: during a deploy the insert can find a row that has no copy.
        return this.answerSaved(row);
    }

    /**
     * Read, check, copy, store and save one upload.
     *
     * @returns The saved row, or `undefined` when no file was uploaded under the key.
     * @sideEffect Reads and writes S3 objects, and inserts one `recipe_photos` row.
     */
    private async saveUpload(recipeId: string, key: string, deadline: Deadline): Promise<RecipePhotoRow | undefined> {
        const { signal } = deadline;
        const bytes = await boundedBy(signal, () => this.storage.readAtMost(key, MAX_UPLOAD_BYTES + 1, signal));

        if (bytes === undefined) {
            return undefined;
        }

        if (bytes.length > MAX_UPLOAD_BYTES) {
            throw new PayloadTooLargeException(`The uploaded object exceeds the ${MAX_UPLOAD_BYTES}-byte limit.`);
        }

        const contentType = await detectImageContentType(bytes.subarray(0, MAGIC_BYTE_READ_LENGTH));

        if (contentType === undefined) {
            throw unsupportedPicture();
        }

        const copies = await this.makeCopies(bytes, signal);
        const names = photoNames(key);
        const [, thumbnailKey, largeKey] = names;

        signal.throwIfAborted();
        // Both writes have ended before anything is removed, also when one of them failed.
        const writes = await Promise.allSettled(
            [
                { s3Key: thumbnailKey, body: copies.small },
                { s3Key: largeKey, body: copies.large },
            ].map((copy) => this.storage.putObject({ ...copy, contentType: PHOTO_COPY_CONTENT_TYPE }, signal)),
        );
        const failed = writes.find((write) => write.status === 'rejected');

        if (failed !== undefined) {
            throw failed.reason;
        }

        signal.throwIfAborted();

        // Not bounded by the deadline: an insert that was sent is waited for, and its result counts.
        return this.dal.create(
            { recipeId, s3Key: key, thumbnailKey, largeKey, contentType, sizeBytes: bytes.length },
            { signal, remainingMs: () => deadline.at - Date.now(), filesPresent: () => this.allStored(names, signal) },
        );
    }

    /**
     * Make both copies, one picture at a time. Waiting for the slot counts in the deadline, and a picture whose
     * deadline passed while it waited never starts.
     *
     * @throws `UnprocessableEntityException` when the file cannot be read as a picture.
     */
    private async makeCopies(bytes: Uint8Array, signal: AbortSignal): Promise<PhotoCopies> {
        try {
            return await boundedBy(signal, () =>
                this.pictureSlot(() => {
                    signal.throwIfAborted();

                    return makePhotoCopies(bytes, {
                        maxPx: this.config.thumbnailMaxPx,
                        quality: this.config.thumbnailQuality,
                    });
                }),
            );
        } catch (error) {
            if (!isPhotoCopyError(error)) {
                throw error;
            }

            // Without this line a broken image library looks like cooks who send bad files.
            const cause = error.cause === undefined ? '' : ` ${messageOf(error.cause)}`;
            this.logger.warn(`A picture was refused (${error.reason}).${cause}`);
            throw unsupportedPicture();
        }
    }

    /** Whether every one of these names holds an object. @sideEffect One S3 request per name. */
    private async allStored(names: readonly string[], deadline: AbortSignal): Promise<boolean> {
        const signal = AbortSignal.any([deadline, AbortSignal.timeout(STORAGE_UNDER_LOCK_MS)]);
        const found = await Promise.all(
            names.map((name) => boundedBy(signal, () => this.storage.exists(name, signal))),
        );

        return found.every(Boolean);
    }

    /**
     * Remove the three names of a failed upload, unless a saved photo holds one of them.
     *
     * A removal that fails for another reason is reported, and the first answer stands.
     *
     * @returns The row of this upload when it was saved, else `undefined`.
     * @throws The database's fault when the recipe's lock is not free.
     * @sideEffect Takes the recipe's photo lock and deletes S3 objects.
     */
    private async removeUpload(recipeId: string, key: string): Promise<RecipePhotoRow | undefined> {
        const names = photoNames(key);

        try {
            return await this.dal.removeUnlessSaved(recipeId, names, async () => {
                await this.removeFiles(
                    names,
                    `a failed upload on recipe ${recipeId}`,
                    AbortSignal.timeout(STORAGE_UNDER_LOCK_MS),
                );
            });
        } catch (error) {
            this.logger.error(`A failed upload on recipe ${recipeId} was not removed. ${messageOf(error)}`);

            if (postgresErrorOf(error)?.code === LOCK_NOT_AVAILABLE) {
                throw error;
            }

            Sentry.captureException(reportableError(error));

            return undefined;
        }
    }

    /**
     * The answer for a photo that is saved already, in the place the list gives it.
     *
     * @throws `ConflictException` when it has no copy, so there is nothing to show.
     * @sideEffect Reads `recipe_photos`.
     */
    private async answerSaved(row: RecipePhotoRow): Promise<RecipePhoto> {
        const rows = await this.dal.findByRecipe(row.recipeId);
        const view = resolvePhotoViews(rows, this.config.mediaCdnUrl).find((photo) => photo.id === row.id);

        if (view === undefined) {
            throw new ConflictException('This photo has no copy to show.');
        }

        return view;
    }

    /** List a recipe's photos, ordered, shaped into the `RecipePhoto` contract. Read-authorized. */
    public async list(ownerId: string, recipeId: string): Promise<RecipePhoto[]> {
        await this.assertCanRead(ownerId, recipeId);

        const rows = await this.dal.findByRecipe(recipeId);

        return resolvePhotoViews(rows, this.config.mediaCdnUrl);
    }

    /**
     * Delete a recipe's photo. Owner-only.
     *
     * The DB row (the source of truth for what the API lists) is removed first — that alone is the
     * request's success criterion. Removing the underlying S3 object(s) and purging their CloudFront edge
     * cache (HAZ-051/067/039 — photos are served UNSIGNED/public via CDN, so a cached edge copy keeps
     * serving a "deleted" photo until TTL expiry otherwise) is best-effort cleanup layered on top: see
     * {@link invalidateDeletedPhoto} for exactly how a partial failure there is handled and why.
     *
     * @throws `NotFoundException` when no such photo exists on the recipe.
     */
    public async delete(ownerId: string, recipeId: string, photoId: string): Promise<void> {
        await this.assertOwner(ownerId, recipeId);

        const removed = await this.dal.delete(recipeId, photoId);

        if (!removed) {
            throw new NotFoundException(`Photo ${photoId} not found on recipe ${recipeId}.`);
        }

        await this.invalidateDeletedPhoto(removed);
    }

    /**
     * Remove a just-deleted photo's files and tell the network to forget those that were removed (HAZ-051/067/039).
     *
     * A photo has three names (original, small copy, large copy) and a delete covers all three. The large
     * name is always worked out from the original's. The small one is the row's, else worked out. Deleting a
     * name that holds no object does no harm.
     *
     * Best-effort with respect to the response: the row is already gone, so the cook's delete has happened.
     *
     * @sideEffect Deletes the photo's files and issues a CloudFront invalidation for the removed ones.
     */
    private async invalidateDeletedPhoto(row: RecipePhotoRow): Promise<void> {
        const removed = await this.removeFiles(
            photoNames(row.s3Key, row.thumbnailKey ?? undefined),
            `photo ${row.id} (recipe ${row.recipeId})`,
        );

        if (removed.length === 0) {
            return;
        }

        try {
            await this.cdn.invalidate(removed.map(cdnPathForKey));
        } catch (error) {
            this.logger.error(
                `CDN invalidation failed for photo ${row.id} (recipe ${row.recipeId}); the removed files may be ` +
                    `served from an edge cache until TTL expiry (HAZ-039 residual). ${messageOf(error)}`,
            );
        }
    }

    /**
     * Try to remove every named file, and report each one that could not be removed.
     *
     * ⛔ AN ISSUE, NOT ONLY A LOG (plan U22a step 3): nothing retries a removal, so the operator has to learn that
     * one failed, and which S3 failure it was.
     *
     * @returns The names that were removed.
     * @sideEffect Deletes from S3; a failure goes to Sentry and the error log.
     */
    private async removeFiles(keys: readonly string[], subject: string, signal?: AbortSignal): Promise<string[]> {
        const removed = await Promise.all(
            keys.map(async (key) => {
                try {
                    await (signal === undefined
                        ? this.storage.deleteObject(key)
                        : boundedBy(signal, () => this.storage.deleteObject(key, signal)));

                    return [key];
                } catch (error) {
                    Sentry.captureException(error);
                    this.logger.error(
                        `Failed to remove a file of ${subject}; it stays in the bucket. ${messageOf(error)}`,
                    );

                    return [];
                }
            }),
        );

        return removed.flat();
    }

    /**
     * Reorder a recipe's photos to the given id order and return the reordered objects. Owner-only.
     * `photoIds` must be an exact reordering of the photos the recipe shows — a partial, duplicate, or
     * foreign-id list is rejected (400) rather than silently corrupting `sortOrder`.
     */
    public async reorder(ownerId: string, recipeId: string, photoIds: string[]): Promise<RecipePhoto[]> {
        await this.assertOwner(ownerId, recipeId);

        const rows = await this.dal.reorder(recipeId, photoIds);

        if (rows === null) {
            throw new BadRequestException(
                "photoIds must be an exact reordering of the recipe's current photos (no missing, extra, or duplicate ids).",
            );
        }

        return resolvePhotoViews(rows, this.config.mediaCdnUrl);
    }
}

/**
 * The message of a thrown value. For a failed statement it is the database's message: the ORM's own holds the whole
 * statement with its values, and a log line holds no object name. Pure.
 */
function messageOf(error: unknown): string {
    const fault = error instanceof DrizzleQueryError ? (error.cause ?? 'a failed statement') : error;

    return fault instanceof Error ? fault.message : String(fault);
}

/** The one answer for a file that can never be read: the app offers no retry for it. Pure. */
function unsupportedPicture(): UnprocessableEntityException {
    return new UnprocessableEntityException(
        'The uploaded object is not a supported image (accepted: JPEG, PNG, WebP).',
    );
}

/** Narrowing allowlist check for the upload content type. Pure. */
function isAllowedContentType(contentType: string): contentType is (typeof ALLOWED_UPLOAD_CONTENT_TYPES)[number] {
    return (ALLOWED_UPLOAD_CONTENT_TYPES as readonly string[]).includes(contentType);
}
