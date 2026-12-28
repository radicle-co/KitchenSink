/**
 * The media keys of a recipe and its owner: what names the recipe's objects in the media-key form.
 *
 * DESIGN PATTERN: Data Access Object.
 *
 * @sideEffect Reads Postgres via the injected Drizzle client.
 */
import { Inject, Injectable } from '@nestjs/common';
import { parseMediaKey, type MediaKey } from '@kitchensink/recipe-core';
import { eq } from 'drizzle-orm';

import { DrizzleProvider } from '../../database/database.module.js';
import type { RecipeDrizzle } from '../../database/client.js';
import { ownerMediaKeys, recipes } from '../../database/schema/index.js';

/** A recipe that has no readable pair of media keys. The database gives every recipe and owner one, so it is a fault. */
export class RecipeMediaKeysMissingError extends Error {
    constructor(readonly recipeId: string) {
        super(`no media keys for recipe ${recipeId}`);
        this.name = 'RecipeMediaKeysMissingError';
        Object.setPrototypeOf(this, RecipeMediaKeysMissingError.prototype);
    }
}

/**
 * Type guard for {@link RecipeMediaKeysMissingError}.
 *
 * @param error - The value to check.
 * @returns True for a {@link RecipeMediaKeysMissingError}.
 */
export const isRecipeMediaKeysMissingError = (error: unknown): error is RecipeMediaKeysMissingError =>
    error instanceof RecipeMediaKeysMissingError;

/** The two keys that name a recipe's objects. */
export interface RecipeMediaKeys {
    readonly ownerKey: MediaKey;
    readonly recipeKey: MediaKey;
}

@Injectable()
export class RecipeMediaKeysDal {
    public constructor(@Inject(DrizzleProvider) private readonly db: RecipeDrizzle) {}

    /**
     * @param recipeId - The recipe.
     * @returns Its owner's media key and its own.
     * @throws {RecipeMediaKeysMissingError} When there is no such pair.
     * @sideEffect Reads `recipes` and `owner_media_keys`.
     */
    public async findByRecipe(recipeId: string): Promise<RecipeMediaKeys> {
        const [row] = await this.db
            .select({ ownerKey: ownerMediaKeys.mediaKey, recipeKey: recipes.mediaKey })
            .from(recipes)
            .innerJoin(ownerMediaKeys, eq(ownerMediaKeys.ownerId, recipes.ownerId))
            .where(eq(recipes.id, recipeId));

        if (!row) {
            throw new RecipeMediaKeysMissingError(recipeId);
        }

        return { ownerKey: parseMediaKey(row.ownerKey), recipeKey: parseMediaKey(row.recipeKey) };
    }
}
