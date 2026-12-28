/**
 * Drizzle definition for `recipe_photos` (T013). Mirrors data-model.md EXACTLY. Photos are accepted with
 * a size limit and validated by magic bytes. There is no processing state machine.
 *
 * On confirm the service stores two copies beside the uploaded object (`s3_key`), under the same owner erasure
 * prefix: a small one (`thumbnail_key`) and a large one (`large_key`). Both columns are NULLABLE: a row written
 * before them has no value, and the cover projections `COALESCE(thumbnail_key, s3_key)` for it. The keys are
 * persisted (not recomputed) so the erasure sweep and the format can each evolve independently.
 *
 * The 10-photos-per-recipe cap is enforced in the service layer (COUNT + advisory lock), so
 * `max_photos_per_recipe` is an advisory CHECK (true) only.
 */
import { sql, type InferInsertModel, type InferSelectModel } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { recipes } from './recipes.js';

export const recipePhotos = pgTable(
    'recipe_photos',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        recipeId: uuid('recipe_id')
            .notNull()
            .references(() => recipes.id, { onDelete: 'cascade' }),
        s3Key: text('s3_key').notNull(),
        // The small copy's object key. NULL on a row with no copy; the cover LATERALs COALESCE to `s3_key`.
        thumbnailKey: text('thumbnail_key'),
        // The large copy's object key. NULL on a row written before the column; a row that has it has a small one too.
        largeKey: text('large_key'),
        contentType: text('content_type').notNull(),
        sizeBytes: integer('size_bytes'),
        sortOrder: integer('sort_order').notNull().default(0),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        // Advisory only — the real cap is enforced in the service layer (COUNT + advisory lock).
        check('max_photos_per_recipe', sql`true`),
        check('recipe_photos_large_needs_small', sql`${table.largeKey} IS NULL OR ${table.thumbnailKey} IS NOT NULL`),
        index('idx_recipe_photos_recipe_id').on(table.recipeId),
        // One S3 object, one row: a retried confirm must not make two rows that share (and delete) one object.
        uniqueIndex('uq_recipe_photos_s3_key').on(table.s3Key),
        // CR-001 / FR-001c: serves the cover-photo LATERAL on the recipe LIST projection (lowest
        // sort_order, ties broken by created_at then id). The (recipe_id, sort_order, created_at, id)
        // ordering matches the LATERAL's ORDER BY so the LIMIT 1 is an index-only lookup.
        index('idx_recipe_photos_recipe_cover').on(table.recipeId, table.sortOrder, table.createdAt, table.id),
    ],
);

/** A `recipe_photos` row as selected. */
export type RecipePhotoRow = InferSelectModel<typeof recipePhotos>;
/** A `recipe_photos` row for insert. */
export type NewRecipePhotoRow = InferInsertModel<typeof recipePhotos>;
