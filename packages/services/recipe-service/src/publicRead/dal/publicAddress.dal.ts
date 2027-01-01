/**
 * The reads behind a public recipe's address, each one statement.
 *
 * @pattern Data Access Object
 * @sideEffect Reads Postgres.
 */
import { eq, or } from 'drizzle-orm';

import type { RecipeDrizzle } from '../../database/client.js';
import { recipePublicIds, recipeRetiredPublicIds } from '../../database/schema/recipePublicIds.js';
import { recipes } from '../../database/schema/recipes.js';
import { readableRecipeColumns, type ReadableRecipeRow } from '../../recipes/dal/recipePredicates.js';

/** A recipe as the read rule takes it, and its current public id. */
export type PublicAddressRow = ReadableRecipeRow & { readonly publicId: string };

export class PublicAddressDal {
    public constructor(private readonly db: RecipeDrizzle) {}

    /**
     * Whether a public id ended.
     *
     * @param publicId - A UUID.
     * @returns `true` only for an id on the list of ended ids.
     * @sideEffect Reads `recipe_retired_public_ids`.
     */
    public async isRetired(publicId: string): Promise<boolean> {
        const rows = await this.db
            .select({ publicId: recipeRetiredPublicIds.publicId })
            .from(recipeRetiredPublicIds)
            .where(eq(recipeRetiredPublicIds.publicId, publicId))
            .limit(1);

        return rows.length > 0;
    }

    /**
     * The recipe that a row id or a current public id names, marked or not. It decides no right.
     *
     * @param id - A UUID.
     * @returns The row and its public id, or `undefined`.
     * @sideEffect Reads `recipes` and `recipe_public_ids`.
     */
    public async findRecipe(id: string): Promise<PublicAddressRow | undefined> {
        const rows = await this.db
            .select({ ...readableRecipeColumns(), publicId: recipePublicIds.publicId })
            .from(recipes)
            .innerJoin(recipePublicIds, eq(recipePublicIds.recipeId, recipes.id))
            .where(or(eq(recipePublicIds.publicId, id), eq(recipePublicIds.recipeId, id)))
            .limit(1);

        return rows.at(0);
    }
}
