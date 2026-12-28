/** Unit tests for the media-keys read over the house fake Drizzle client. The join against real rows is the e2e's. */
import { describe, expect, it } from 'vitest';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

import { makeFakeDrizzle, type FakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { RecipeMediaKeysDal } from '../recipeMediaKeys.dal.js';
import { isRecipeMediaKeysMissingError } from '../recipeMediaKeys.error.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import { ownerMediaKeys, recipes } from '../../../database/schema/index.js';

const OWNER_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const RECIPE_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';

/** A client whose one read answers `rows`. */
function fakeAnswering(rows: unknown[]): FakeDrizzle<RecipeDrizzle> {
    const fake = makeFakeDrizzle<RecipeDrizzle>();
    fake.enqueue(rows);

    return fake;
}

/** The fake after one read of recipe `r-1` that found its keys. */
async function fakeAfterRead(): Promise<FakeDrizzle<RecipeDrizzle>> {
    const fake = fakeAnswering([{ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY }]);
    await new RecipeMediaKeysDal(fake.db).findByRecipe('r-1');

    return fake;
}

const argsOf = (fake: FakeDrizzle<RecipeDrizzle>, method: string): readonly unknown[] | undefined =>
    fake.calls.find((call) => call.method === method)?.args;

const render = (condition: unknown): { sql: string; params: unknown[] } => new PgDialect().sqlToQuery(condition as SQL);

describe('RecipeMediaKeysDal.findByRecipe', () => {
    it('gives the owner’s key and the recipe’s', async () => {
        const dal = new RecipeMediaKeysDal(fakeAnswering([{ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY }]).db);

        await expect(dal.findByRecipe('r-1')).resolves.toEqual({ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY });
    });

    it('reads the owner’s key from the owner’s table and the recipe’s from the recipe’s', async () => {
        const fake = await fakeAfterRead();

        expect(argsOf(fake, 'select')).toEqual([{ ownerKey: ownerMediaKeys.mediaKey, recipeKey: recipes.mediaKey }]);
    });

    it('joins the owner’s key row to the recipe’s owner', async () => {
        const fake = await fakeAfterRead();

        expect(render(argsOf(fake, 'innerJoin')?.[1]).sql).toBe('"owner_media_keys"."owner_id" = "recipes"."owner_id"');
    });

    it('reads the one recipe it was asked for', async () => {
        const fake = await fakeAfterRead();

        expect(render(argsOf(fake, 'where')?.[0])).toMatchObject({ sql: '"recipes"."id" = $1', params: ['r-1'] });
    });

    it('names the recipe in the error of a missing pair', async () => {
        await expect(new RecipeMediaKeysDal(fakeAnswering([]).db).findByRecipe('r-1')).rejects.toMatchObject({
            name: 'RecipeMediaKeysMissingError',
            message: 'no media keys for recipe r-1',
        });
    });

    it('throws when there is no pair of keys for the recipe', async () => {
        const outcome = await new RecipeMediaKeysDal(fakeAnswering([]).db).findByRecipe('r-1').catch((e: unknown) => e);

        expect(isRecipeMediaKeysMissingError(outcome)).toBe(true);
    });
});
