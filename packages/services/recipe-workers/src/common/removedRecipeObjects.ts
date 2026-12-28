/**
 * The plan of an erasure's file sweep, shared by the erasure worker and the orphan sweeper: which recipes the jobs of
 * one cook removed, and which prefixes hold their objects, in both key forms. Every function here is pure and
 * throws before the first storage call, so a refusal deletes no object.
 *
 * DESIGN PATTERN: Policy (a pure decision over stored records).
 */
import {
    cdnPrefixInvalidationPath,
    isMediaKey,
    ownerIdPrefix,
    ownerMediaPrefix,
    recipeIdPrefix,
    recipeMediaPrefix,
    type MediaKey,
} from '@kitchensink/recipe-core';

/** What one erasure job remembers of the rows it deleted. */
export interface ErasureRecord {
    readonly removedRecipeIds: readonly string[] | null;
    /** `{ recipe id: media key | null }`, or null when the job's writer recorded no keys. */
    readonly removedMediaKeys: Readonly<Record<string, unknown>> | null;
}

/** One removed recipe. `mediaKey` is null when no object of the media-key form can exist for it. */
export interface RemovedRecipe {
    readonly recipeId: string;
    readonly mediaKey: MediaKey | null;
}

/** One prefix to sweep, in one of the two key forms. */
export interface RemovedPrefix {
    readonly recipeId: string;
    readonly form: 'old' | 'new';
    readonly prefix: string;
}

/** What one erasure sweeps and purges: each removed recipe with its prefixes, and the CDN paths over their media. */
export interface ErasurePlan {
    readonly removed: readonly RemovedRecipe[];
    readonly recipes: readonly { readonly recipeId: string; readonly prefixes: readonly RemovedPrefix[] }[];
    readonly cdnPaths: string[];
}

/** The records of a removed recipe cannot say where its objects are. It names ids, never a key. */
export class ErasureMediaKeyError extends Error {
    constructor(
        readonly ownerId: string,
        readonly recipeId: string | null,
        problem: string,
    ) {
        const recipe = recipeId === null ? '' : `, recipe ${recipeId}`;
        super(`${problem} for owner ${ownerId}${recipe}`);
        this.name = 'ErasureMediaKeyError';
        Object.setPrototypeOf(this, ErasureMediaKeyError.prototype);
    }
}

/**
 * Type guard for {@link ErasureMediaKeyError}.
 *
 * @param error - The value to check.
 * @returns True for an {@link ErasureMediaKeyError}.
 */
export const isErasureMediaKeyError = (error: unknown): error is ErasureMediaKeyError =>
    error instanceof ErasureMediaKeyError;

/**
 * One entry per removed recipe, over ALL the jobs of a cook. A key in any job wins over a null, and a job with no map
 * reads as a null entry for each of its ids.
 *
 * @param ownerId - The cook, for the refusal.
 * @param jobs - Every erasure job of the cook.
 * @returns The removed recipes, each once. Pure.
 * @throws {ErasureMediaKeyError} When a stored value is not a version 4 UUID or null, or a removed id has no entry.
 */
export function removedRecipesOf(ownerId: string, jobs: readonly ErasureRecord[]): readonly RemovedRecipe[] {
    const keys = new Map<string, MediaKey | null>();

    for (const job of jobs) {
        const entries: readonly (readonly [string, unknown])[] =
            job.removedMediaKeys === null
                ? (job.removedRecipeIds ?? []).map((id) => [id, null] as const)
                : Object.entries(job.removedMediaKeys);

        for (const [recipeId, value] of entries) {
            if (value !== null && !isMediaKey(value)) {
                throw new ErasureMediaKeyError(ownerId, recipeId, 'a stored media key is not a version 4 UUID');
            }

            if (value !== null || !keys.has(recipeId)) {
                keys.set(recipeId, value);
            }
        }
    }

    return [...new Set(jobs.flatMap((job) => job.removedRecipeIds ?? []))].map((recipeId) => {
        const mediaKey = keys.get(recipeId);

        if (mediaKey === undefined) {
            throw new ErasureMediaKeyError(ownerId, recipeId, 'no erasure job records a media key entry');
        }

        return { recipeId, mediaKey };
    });
}

/**
 * The cook's media key as stored, or null when they have none.
 *
 * @throws {ErasureMediaKeyError} When the stored value is not a version 4 UUID.
 */
export function ownerMediaKeyOf(ownerId: string, stored: string | null): MediaKey | null {
    if (stored === null || isMediaKey(stored)) {
        return stored;
    }

    throw new ErasureMediaKeyError(ownerId, null, "the cook's media key is not a version 4 UUID");
}

/**
 * Every prefix that holds an object of a removed recipe.
 *
 * @param ownerId - The cook.
 * @param storedOwnerKey - `owner_media_keys.media_key`, or null. Needed only when a removed recipe has a key.
 * @param removed - From {@link removedRecipesOf}.
 * @returns The owner-id prefix of each recipe, and its media-key prefix when it has a key. Pure.
 * @throws {ErasureMediaKeyError} On a blank id, or a recipe with a key and no usable owner key.
 */
export function erasedObjectPrefixes(
    ownerId: string,
    storedOwnerKey: string | null,
    removed: readonly RemovedRecipe[],
): readonly RemovedPrefix[] {
    return removed.flatMap(({ recipeId, mediaKey }): readonly RemovedPrefix[] => {
        // A blank segment would list nothing, or too much.
        if (ownerId.trim() === '' || recipeId.trim() === '') {
            throw new ErasureMediaKeyError(ownerId, recipeId, 'a blank id cannot name a prefix');
        }

        const old: RemovedPrefix = { recipeId, form: 'old', prefix: recipeIdPrefix(ownerId, recipeId) };

        if (mediaKey === null) {
            return [old];
        }

        const ownerKey = ownerMediaKeyOf(ownerId, storedOwnerKey);

        if (ownerKey === null) {
            throw new ErasureMediaKeyError(ownerId, recipeId, "the cook's media key is missing");
        }

        return [old, { recipeId, form: 'new', prefix: recipeMediaPrefix(ownerKey, mediaKey) }];
    });
}

/**
 * The CDN paths over a cook's whole media, one per key form.
 *
 * @param ownerId - The cook.
 * @param storedOwnerKey - `owner_media_keys.media_key`, or null for a cook who never had a recipe.
 * @returns The invalidation paths. Pure.
 * @throws {ErasureMediaKeyError} When the stored key is not a version 4 UUID.
 */
export function cdnMediaPaths(ownerId: string, storedOwnerKey: string | null): string[] {
    const ownerKey = ownerMediaKeyOf(ownerId, storedOwnerKey);

    return [ownerIdPrefix(ownerId), ...(ownerKey === null ? [] : [ownerMediaPrefix(ownerKey)])].map(
        cdnPrefixInvalidationPath,
    );
}
