/**
 * T034 — the recipe-photo data-access layer.
 *
 * Owns every SQL touch of the `recipe_photos` rows (defined in `database/schema/photos.ts`). A photo is
 * an uploaded object (`s3_key`, `content_type`, `size_bytes`) with a small and a large copy
 * (`thumbnail_key`, `large_key`); there is no processing state machine. The DAL enforces the 10-photos-per-recipe cap
 * ({@link MAX_PHOTOS_PER_RECIPE}) inside {@link PhotosDal.create}: it COUNTs the existing rows in the
 * same transaction as the INSERT and throws `MAX_PHOTOS_EXCEEDED` before writing, and it assigns the new
 * row's `sortOrder` as append-to-end (`= count`). Ordering, HTTP mapping, and S3 validation live above
 * it (service layer); the DAL is authorization-agnostic and only ever scopes by `recipeId`.
 *
 * @sideEffect Every method reads and/or writes Postgres via the injected Drizzle client.
 */
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';

import type { RecipeDrizzle } from '../../database/client.js';
import { recipePhotos, type RecipePhotoRow } from '../../database/schema/index.js';
import { type RecipeTx, type Writer } from '../../database/unitOfWork.js';
import { maxPhotosExceeded } from '../photo.error.js';
import { isExactReorder } from '../photoReorder.js';
import { ADVISORY_LOCK_CLASSES } from '@kitchensink/db-schema-guard';
import { shownKeyOf } from '../photoView.js';

/** The hard cap on photos per recipe, enforced by {@link PhotosDal.create}. */
export const MAX_PHOTOS_PER_RECIPE = 10;

/** Everything the DAL needs to persist a confirmed photo's metadata row. */
export interface CreatePhotoInput {
    recipeId: string;
    /** The full-size stored object key (validated by magic bytes upstream). */
    s3Key: string;
    /** The small copy's object key. */
    thumbnailKey: string;
    /** The large copy's object key. */
    largeKey: string;
    /** The DETECTED (sniffed) content type — never a client-sent header. */
    contentType: string;
    /** The object's byte size (validated ≤ 5 MB upstream). */
    sizeBytes: number;
}

/** What a save asks before it writes. */
export interface SaveGuard {
    /** Aborted when the request's time is up; nothing is inserted after that. */
    readonly signal: AbortSignal;
    /** The time left for the wait for the recipe's lock, in milliseconds. */
    remainingMs(): number;
    /** Whether every file of the photo is still stored. Asked under the lock. */
    filesPresent(): Promise<boolean>;
}

/** The longest a removal waits for the recipe's lock, in milliseconds. */
const REMOVAL_LOCK_WAIT_MS = 2000;

/** The longest one statement under the lock may run, in milliseconds. */
const STATEMENT_LIMIT_MS = 1000;

export class PhotosDal {
    public constructor(private readonly db: RecipeDrizzle) {}

    /**
     * Persist a confirmed photo's metadata, enforcing the {@link MAX_PHOTOS_PER_RECIPE} cap. Runs in one
     * transaction under the recipe's photo lock, and assigns the new row's `sortOrder` as append-to-end. A key
     * that already has a row (a repeated confirm) returns that row and writes nothing.
     *
     * @throws `MAX_PHOTOS_EXCEEDED` when the recipe already holds {@link MAX_PHOTOS_PER_RECIPE} photos.
     * @throws {Error} when a file of the photo is gone, and the guard's abort reason when its time is up.
     * @sideEffect Takes the lock, reads, and inserts one `recipe_photos` row.
     */
    public async create(input: CreatePhotoInput, guard: SaveGuard): Promise<RecipePhotoRow> {
        return this.underRecipeLock(
            input.recipeId,
            () => guard.remainingMs(),
            async (tx) => {
                // A repeat comes BEFORE the cap check, because it adds no photo and must not fail as "over the cap".
                const existing = await this.loadByKey(tx, input.recipeId, input.s3Key);

                if (existing) {
                    return existing;
                }

                const count = await this.countByRecipe(tx, input.recipeId);

                if (count >= MAX_PHOTOS_PER_RECIPE) {
                    throw maxPhotosExceeded(input.recipeId, MAX_PHOTOS_PER_RECIPE);
                }

                if (!(await guard.filesPresent())) {
                    throw new Error('A file of the photo is missing.');
                }

                guard.signal.throwIfAborted();

                const inserted = await tx
                    .insert(recipePhotos)
                    .values({ ...input, sortOrder: count })
                    .returning();
                // `at`, so the type says the insert can return no row.
                const row = inserted.at(0);

                if (!row) {
                    throw new Error('PhotosDal.create: insert returned no photo row');
                }

                return row;
            },
        );
    }

    /**
     * Run `remove` for an upload that failed, unless a row of the recipe holds one of its names. It runs under the
     * same lock as {@link PhotosDal.create}, so a save and a removal of one upload never pass each other.
     *
     * @param recipeId - The recipe.
     * @param names - The upload's key, then the names of its copies.
     * @param remove - Removes the stored files.
     * @returns The row of this upload when it was saved, else `undefined`.
     * @sideEffect Takes the lock, reads `recipe_photos`, and may call `remove`.
     */
    public async removeUnlessSaved(
        recipeId: string,
        names: readonly [string, ...string[]],
        remove: () => Promise<void>,
    ): Promise<RecipePhotoRow | undefined> {
        return this.underRecipeLock(
            recipeId,
            () => REMOVAL_LOCK_WAIT_MS,
            async (tx) => {
                const holders = await tx
                    .select()
                    .from(recipePhotos)
                    .where(
                        and(
                            eq(recipePhotos.recipeId, recipeId),
                            or(
                                inArray(recipePhotos.s3Key, names),
                                inArray(recipePhotos.thumbnailKey, names),
                                inArray(recipePhotos.largeKey, names),
                            ),
                        ),
                    );

                if (holders.length === 0) {
                    await remove();
                }

                return holders.find((row) => row.s3Key === names[0]);
            },
        );
    }

    /**
     * The row of one upload on one recipe.
     *
     * @returns The row, or `undefined` when the upload is not saved.
     * @sideEffect Reads `recipe_photos`.
     */
    public async findByKey(recipeId: string, s3Key: string): Promise<RecipePhotoRow | undefined> {
        return this.loadByKey(this.db, recipeId, s3Key);
    }

    /**
     * List one recipe's photos, ordered by `sortOrder` then insertion time.
     *
     * @sideEffect Reads `recipe_photos`.
     */
    public async findByRecipe(recipeId: string): Promise<RecipePhotoRow[]> {
        return this.loadByRecipe(this.db, recipeId);
    }

    /**
     * Load one photo by id.
     *
     * @returns The row, or `undefined` when no photo has that id.
     * @sideEffect Reads `recipe_photos`.
     */
    public async findById(id: string): Promise<RecipePhotoRow | undefined> {
        const [row] = await this.db.select().from(recipePhotos).where(eq(recipePhotos.id, id)).limit(1);

        return row;
    }

    /**
     * Hard-delete a photo (the table has no soft-delete column — a removed photo is gone), scoped to its
     * recipe so a mismatched `recipeId` never deletes another recipe's photo.
     *
     * Returns the FULL removed row (not a bare boolean): the caller needs its `s3Key`/`thumbnailKey` to
     * delete the underlying S3 object(s) and invalidate their CloudFront paths (HAZ-051/067/039), and
     * `.returning()` already hands back everything the DELETE just removed — a follow-up SELECT for the
     * same row would be both a race (nothing to select once the row is gone) and a wasted round trip.
     *
     * @returns The removed row, or `undefined` when none matched.
     * @sideEffect Deletes at most one `recipe_photos` row.
     */
    public async delete(recipeId: string, id: string): Promise<RecipePhotoRow | undefined> {
        const [removed] = await this.db
            .delete(recipePhotos)
            .where(and(eq(recipePhotos.id, id), eq(recipePhotos.recipeId, recipeId)))
            .returning();

        return removed;
    }

    /**
     * Rewrite the `sortOrder` of a recipe's photos in one transaction, then return the rows in the new order.
     * `orderedIds` MUST be an exact reordering of the photos a reader is shown (those with a copy); otherwise no row
     * is touched and `null` is returned (the caller maps it to a 400). A photo with no copy takes a place after
     * them, so no two rows share one. The current rows are read `FOR UPDATE` so the permutation check and the
     * rewrite are atomic — a concurrent add/delete cannot slip in a gap or duplicate `sortOrder` between validate
     * and write. Returning `null` (rather than throwing) keeps the DAL free of HTTP/domain-error coupling.
     *
     * @sideEffect Updates `sortOrder` on the recipe's `recipe_photos` rows when the request is valid.
     */
    public async reorder(recipeId: string, orderedIds: string[]): Promise<RecipePhotoRow[] | null> {
        return this.db.transaction(async (tx) => {
            const current = await tx
                .select({
                    id: recipePhotos.id,
                    thumbnailKey: recipePhotos.thumbnailKey,
                    largeKey: recipePhotos.largeKey,
                })
                .from(recipePhotos)
                .where(eq(recipePhotos.recipeId, recipeId))
                .orderBy(asc(recipePhotos.sortOrder), asc(recipePhotos.createdAt), asc(recipePhotos.id))
                .for('update');
            const shown = current.filter((row) => shownKeyOf(row) !== null).map((row) => row.id);

            if (!isExactReorder(shown, orderedIds)) {
                return null;
            }

            const hidden = current.filter((row) => shownKeyOf(row) === null).map((row) => row.id);

            for (const [index, id] of [...orderedIds, ...hidden].entries()) {
                await tx
                    .update(recipePhotos)
                    .set({ sortOrder: index, updatedAt: new Date() })
                    .where(and(eq(recipePhotos.id, id), eq(recipePhotos.recipeId, recipeId)));
            }

            return this.loadByRecipe(tx, recipeId);
        });
    }

    /**
     * Run `fn` in a transaction that holds the recipe's photo lock. The lock wait has its own limit, set before the
     * lock is asked for; the statement limit is set after it, or it would cut that wait short.
     */
    private async underRecipeLock<T>(
        recipeId: string,
        lockWaitMs: () => number,
        fn: (tx: RecipeTx) => Promise<T>,
    ): Promise<T> {
        return this.db.transaction(async (tx) => {
            // Read here, with the connection in hand.
            const lockWait = `${String(Math.max(1, Math.ceil(lockWaitMs())))}ms`;
            const statementLimit = `${String(STATEMENT_LIMIT_MS)}ms`;
            await tx.execute(sql`select set_config('lock_timeout', ${lockWait}, true)`);
            await tx.execute(
                sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_CLASSES.recipePhoto}, hashtext(${recipeId}))`,
            );
            await tx.execute(sql`select set_config('statement_timeout', ${statementLimit}, true)`);

            return fn(tx);
        });
    }

    /** The row of one upload, over any reader. */
    private async loadByKey(
        reader: Pick<Writer, 'select'>,
        recipeId: string,
        s3Key: string,
    ): Promise<RecipePhotoRow | undefined> {
        const [row] = await reader
            .select()
            .from(recipePhotos)
            .where(and(eq(recipePhotos.recipeId, recipeId), eq(recipePhotos.s3Key, s3Key)))
            .limit(1);

        return row;
    }

    /** COUNT a recipe's photos over the given reader (client or transaction). */
    private async countByRecipe(reader: Pick<RecipeDrizzle, 'select'>, recipeId: string): Promise<number> {
        const rows = await reader
            .select({ count: sql<number>`count(*)::int` })
            .from(recipePhotos)
            .where(eq(recipePhotos.recipeId, recipeId));

        return rows[0]?.count ?? 0;
    }

    /** Load a recipe's photos ordered by `sortOrder` then `createdAt`, over any reader. */
    private async loadByRecipe(reader: Pick<Writer, 'select'>, recipeId: string): Promise<RecipePhotoRow[]> {
        return reader
            .select()
            .from(recipePhotos)
            .where(eq(recipePhotos.recipeId, recipeId))
            .orderBy(asc(recipePhotos.sortOrder), asc(recipePhotos.createdAt), asc(recipePhotos.id));
    }
}
