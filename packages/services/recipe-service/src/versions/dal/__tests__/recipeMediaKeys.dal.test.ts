/** Unit tests for the media-keys read over a fake Drizzle select chain. The join itself is proven by the e2e. */
import { describe, expect, it, vi } from 'vitest';

import { RecipeMediaKeysDal } from '../recipeMediaKeys.dal.js';
import { isRecipeMediaKeysMissingError } from '../recipeMediaKeys.error.js';
import type { RecipeDrizzle } from '../../../database/client.js';

const OWNER_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const RECIPE_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';

/** A client whose one select chain answers `rows`. */
function dbAnswering(rows: unknown[]): RecipeDrizzle {
    const where = vi.fn().mockResolvedValue(rows);
    const chain = { from: () => ({ innerJoin: () => ({ where }) }) };

    return { select: () => chain } as unknown as RecipeDrizzle;
}

describe('RecipeMediaKeysDal.findByRecipe', () => {
    it('gives the owner’s key and the recipe’s', async () => {
        const dal = new RecipeMediaKeysDal(dbAnswering([{ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY }]));

        await expect(dal.findByRecipe('r-1')).resolves.toEqual({ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY });
    });

    it('throws when there is no pair of keys for the recipe', async () => {
        const outcome = await new RecipeMediaKeysDal(dbAnswering([])).findByRecipe('r-1').catch((e: unknown) => e);

        expect(isRecipeMediaKeysMissingError(outcome)).toBe(true);
    });
});
