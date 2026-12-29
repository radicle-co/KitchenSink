/**
 * Pure mapping from a persisted `recipe_photos` row to the shared `RecipePhoto` wire contract.
 *
 * Shared by the photos vertical (list/confirm/reorder responses) AND the recipes vertical (which embeds
 * a recipe's photos in the `RecipeDetail` read), so the single stored object → wire shape is defined ONCE:
 * the server resolves the full CDN `url` (clients never concatenate), and
 * `order` is the 1-based display position (the stored `sort_order` is 0-based).
 *
 * A reader is shown a copy or nothing: a photo shows its large copy, else its small one, and a row with neither is
 * left out. A recipe's cover is the small copy of its first photo that has one; `coverPhotoSql.ts` says it in SQL.
 */
import type { RecipePhoto } from '@kitchensink/recipe-core';

import type { RecipePhotoRow } from '../database/schema/index.js';
import { PHOTO_COPY_CONTENT_TYPE } from './photoCopies.js';

/** Join a CDN base URL and an object key into a single URL, tolerating a trailing slash on the base. Pure. */
export function resolveCdnUrl(mediaCdnUrl: string, key: string): string {
    return `${mediaCdnUrl.replace(/\/+$/, '')}/${key}`;
}

/** The name of the copy a reader is shown for this row, or `null` when it has none. Pure. */
export function shownKeyOf(row: Pick<RecipePhotoRow, 'largeKey' | 'thumbnailKey'>): string | null {
    return row.largeKey ?? row.thumbnailKey;
}

/** The URL of the cover among a recipe's rows in display order, or `undefined` when no row has a copy. Pure. */
export function resolveCoverUrl(rows: readonly RecipePhotoRow[], mediaCdnUrl: string): string | undefined {
    const key = rows.find((row) => row.thumbnailKey !== null)?.thumbnailKey;

    return key == null ? undefined : resolveCdnUrl(mediaCdnUrl, key);
}

/** Map one row to the `RecipePhoto` contract, or `undefined` when the row has no copy. Pure. */
export function resolvePhotoView(row: RecipePhotoRow, mediaCdnUrl: string): RecipePhoto | undefined {
    const key = shownKeyOf(row);

    if (key === null) {
        return undefined;
    }

    return {
        id: row.id,
        recipeId: row.recipeId,
        key,
        url: resolveCdnUrl(mediaCdnUrl, key),
        contentType: PHOTO_COPY_CONTENT_TYPE,
        order: row.sortOrder + 1,
        createdAt: row.createdAt.toISOString(),
    };
}

/** The photos a list shows, in the rows' order, numbered from 1 among themselves. Pure. */
export function resolvePhotoViews(rows: readonly RecipePhotoRow[], mediaCdnUrl: string): RecipePhoto[] {
    return rows
        .flatMap((row) => resolvePhotoView(row, mediaCdnUrl) ?? [])
        .map((view, index) => ({ ...view, order: index + 1 }));
}
