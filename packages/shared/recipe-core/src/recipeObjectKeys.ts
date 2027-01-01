/**
 * The single authoritative S3 object-key scheme for recipe media (ARCH-BE-3).
 *
 * This is ONE piece of knowledge — where a recipe's objects live in S3 — and it is consumed from three
 * places that must never disagree: the recipe service (which archives version snapshots beyond the
 * FR-007b retention window), the version-archive worker (which does the same asynchronously, FR-007b-i),
 * and the account-erasure worker (which deletes an owner's objects wholesale for GDPR right-to-erasure,
 * C-007). Each previously built the key itself, and the service and worker had already drifted onto
 * different schemes (`versionNumber` vs the internal `versionId`), which would archive one snapshot to
 * two different objects.
 *
 * **Two forms.** An object of one recipe lives under `recipes/{owner media key}/{recipe media key}/` (the
 * media-key form, which writers use) or under `recipes/{ownerId}/{recipeId}/` (the owner-id form, which holds
 * what was stored before it). Whatever deletes or reads stored objects covers both.
 *
 * **The containment invariant.** Every per-object key MUST live under its recipe prefix, because
 * erasure sweeps exactly the recipe prefixes and nothing else. A key outside it silently survives a
 * right-to-erasure request — the defect `verticals-8` recorded, where an owner-less
 * `recipes/{recipeId}/versions/…` key escaped the sweep. Keeping both functions here, with that
 * invariant pinned by `__tests__/recipeObjectKeys.test.ts`, is what makes the guarantee structural
 * rather than coincidental.
 *
 * Lives in `@kitchensink/recipe-core` because it is shared platform knowledge: `@kitchensink/recipe-service`
 * and `@kitchensink/recipe-workers` both depend on it, and neither may own it alone. Every function here
 * is pure.
 */

import type { MediaKey } from './ids.js';

/**
 * The media-key form of an owner's prefix, `recipes/{owner media key}/`, slash-terminated.
 *
 * @param ownerKey - The owner's media key.
 * @returns The prefix. Pure.
 */
export function ownerMediaPrefix(ownerKey: MediaKey): string {
    return `recipes/${ownerKey}/`;
}

/**
 * The two media keys that name one recipe's objects. One object, so that the two cannot be passed in the wrong
 * order.
 */
export interface RecipeMediaKeys {
    readonly ownerKey: MediaKey;
    readonly recipeKey: MediaKey;
}

/**
 * The media-key form of one recipe's prefix, `recipes/{owner media key}/{recipe media key}/`.
 *
 * @param keys - The owner's media key and the recipe's.
 * @returns The prefix. Pure.
 */
export function recipeMediaPrefix({ ownerKey, recipeKey }: RecipeMediaKeys): string {
    return `${ownerMediaPrefix(ownerKey)}${recipeKey}/`;
}

/**
 * The owner-id form of an owner's prefix, `recipes/{ownerId}/`.
 *
 * The trailing slash is load-bearing: an S3 `ListObjectsV2` prefix scan is a plain string match, so a
 * prefix without the delimiter (`recipes/{ownerId}`) would also match `recipes/{ownerId}2/…` and reach
 * into a different owner's objects.
 *
 * @param ownerId - The app-user ULID.
 * @returns The owner-scoped, slash-terminated prefix. Pure.
 */
export function ownerIdPrefix(ownerId: string): string {
    return `recipes/${ownerId}/`;
}

/**
 * The owner-id form of one recipe's prefix, `recipes/{ownerId}/{recipeId}/`. It covers the recipe's photo
 * objects ({@link recipePhotoKeyPrefix}) and its archived versions ({@link versionArchiveKeyUnder}).
 *
 * Erasure sweeps one of these per REMOVED recipe and never the whole owner prefix, because an owner may keep
 * public and donated recipes whose media must survive. The trailing slash stops recipe `r1` matching `r10`.
 *
 * @param ownerId - The app-user ULID that owns the recipe.
 * @param recipeId - The recipe.
 * @returns The owner+recipe-scoped, slash-terminated prefix. Pure.
 */
export function recipeIdPrefix(ownerId: string, recipeId: string): string {
    return `${ownerIdPrefix(ownerId)}${recipeId}/`;
}

/**
 * The deterministic key for one immutable version-snapshot archive object, in either form.
 *
 * @param recipePrefix - The recipe's prefix, from {@link recipeIdPrefix} or {@link recipeMediaPrefix}.
 * @param versionNumber - The 1-based version number the API exposes (`/recipes/{id}/versions/{n}`), NOT the
 *   internal `recipe_versions.id`. It is unique within a recipe, so it is collision-free and legible.
 * @returns The object key. Pure.
 */
export function versionArchiveKeyUnder(recipePrefix: string, versionNumber: number): string {
    return `${recipePrefix}versions/${String(versionNumber)}.json`;
}

/**
 * The prefix of one recipe's photo objects, `{recipe media prefix}photos/`, slash-terminated. The recipe service
 * names a new upload under it and accepts at confirm only a name under it, so no upload lands outside the prefix
 * that an erasure removes.
 *
 * @param keys - The owner's media key and the recipe's.
 * @returns The prefix. Pure.
 */
export function recipePhotoKeyPrefix(keys: RecipeMediaKeys): string {
    return `${recipeMediaPrefix(keys)}photos/`;
}

/**
 * The key of one recipe photo's original, `{prefix}{objectId}` under {@link recipePhotoKeyPrefix}. The server
 * assigns `objectId`; a client never supplies it.
 *
 * @param keys - The owner's media key and the recipe's.
 * @param objectId - The server-assigned opaque object id (e.g. a UUID).
 * @returns The photo's original object key. Pure.
 */
export function recipePhotoOriginalKey(keys: RecipeMediaKeys, objectId: string): string {
    return `${recipePhotoKeyPrefix(keys)}${objectId}`;
}

/**
 * The suffix that turns a recipe-photo original-object key into its thumbnail-variant key.
 *
 * `.thumb.jpg`, not a sibling folder, on purpose: the variant is DERIVED from the original key by
 * appending, which is what makes {@link recipePhotoThumbnailKey}'s containment structural rather than
 * coincidental (see below). The `.jpg` records the format the recipe service writes the thumbnail in;
 * because the resolved key is persisted per row (`recipe_photos.thumbnail_key`), the service can evolve
 * the format without orphaning existing objects. A delete works the name out only for a row that has none.
 */
export const RECIPE_PHOTO_THUMBNAIL_SUFFIX = '.thumb.jpg';

/**
 * The deterministic key for a recipe photo's thumbnail rendition (FOLLOW-UP-CR-001-A), placed BESIDE the
 * original by appending {@link RECIPE_PHOTO_THUMBNAIL_SUFFIX} to the original object key.
 *
 * Appending, and not a folder of its own, keeps the copy under every prefix the original is under, so an erasure
 * that removes the original removes the copy too.
 *
 * @param originalPhotoKey - The recipe photo's original object key.
 * @returns The thumbnail object key: the original key plus the thumbnail suffix. Pure.
 */
export function recipePhotoThumbnailKey(originalPhotoKey: string): string {
    return `${originalPhotoKey}${RECIPE_PHOTO_THUMBNAIL_SUFFIX}`;
}

/** The suffix of a recipe photo's large copy. Rows and public addresses hold this name, so it never changes. */
const RECIPE_PHOTO_LARGE_SUFFIX = '.large.jpg';

/**
 * The key of a recipe photo's large copy, beside the original like {@link recipePhotoThumbnailKey}, so it is
 * under the same erasure prefix.
 *
 * @param originalPhotoKey - The recipe photo's original object key.
 * @returns The original key followed by {@link RECIPE_PHOTO_LARGE_SUFFIX}. Pure.
 */
export function recipePhotoLargeKey(originalPhotoKey: string): string {
    return `${originalPhotoKey}${RECIPE_PHOTO_LARGE_SUFFIX}`;
}

/**
 * Whether a key names one of a recipe photo's copies, and so never an upload a cook can confirm.
 *
 * @param key - An object key.
 * @returns `true` for the small and the large copy's name. Pure.
 */
export function isRecipePhotoCopyKey(key: string): boolean {
    return key.endsWith(RECIPE_PHOTO_THUMBNAIL_SUFFIX) || key.endsWith(RECIPE_PHOTO_LARGE_SUFFIX);
}
