/**
 * `recipe_public_ids` and `recipe_retired_public_ids` (0118): the only recipe id a public surface may carry, and the
 * ids that ended. A database trigger on `recipes` writes the current id with the recipe.
 */
import { pgTable, uuid } from 'drizzle-orm/pg-core';

import { recipes } from './recipes.js';

export const recipePublicIds = pgTable('recipe_public_ids', {
    /** A version 4 UUID, made by the database. */
    publicId: uuid('public_id').primaryKey().defaultRandom(),
    recipeId: uuid('recipe_id')
        .notNull()
        .unique('recipe_public_ids_recipe_id_key')
        .references(() => recipes.id, { onDelete: 'cascade' }),
});

export const recipeRetiredPublicIds = pgTable('recipe_retired_public_ids', {
    publicId: uuid('public_id').primaryKey(),
});
