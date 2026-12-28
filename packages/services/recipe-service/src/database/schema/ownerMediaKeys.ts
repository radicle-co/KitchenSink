/**
 * `owner_media_keys` (0106): the random key that names a cook's folder of stored objects. A database trigger on
 * `recipes` writes the row with the cook's first recipe.
 */
import type { InferSelectModel } from 'drizzle-orm';
import { pgTable, uuid, varchar } from 'drizzle-orm/pg-core';

export const ownerMediaKeys = pgTable('owner_media_keys', {
    /** The recipe owner id, as `recipes.owner_id` holds it. */
    ownerId: varchar('owner_id', { length: 255 }).primaryKey(),
    /** A version 4 UUID, made by the database. */
    mediaKey: uuid('media_key').notNull().defaultRandom().unique('owner_media_keys_media_key_key'),
});

/** An `owner_media_keys` row as selected. */
export type OwnerMediaKeyRow = InferSelectModel<typeof ownerMediaKeys>;
