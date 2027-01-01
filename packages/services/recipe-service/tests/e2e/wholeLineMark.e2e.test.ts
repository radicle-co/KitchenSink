/**
 * The whole-line mark of a declared name (migration 0121; T054), through the fully assembled app, a real Postgres and a
 * food-service fake (LOCAL e2e).
 *
 * What a mocked store cannot prove and these cases do: the column exists, the declaration's INSERT writes it, the binding
 * reads it back, and it stays through an edit of the line and a restore of a version, whether the binding still stands or
 * was deleted when the cook picked a food.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { recipeSchema } from '@kitchensink/recipe-core';

import { bootRecipeApp, type BootedRecipeApp } from './harness.js';
import { bearerFor, startFoodFake, type FoodFake } from '../support/foodFake.js';
import { deleteBindingsMatching } from '../support/bindingCleanup.js';
import { recipeDb } from '../support/roleDb.js';
import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../src/__fixtures__/index.js';
import { canonicalIngredientName } from '../../src/ingredients/domain/ingredientName.js';
import { IngredientsService } from '../../src/ingredients/ingredients.service.js';

const roleDb = recipeDb();

const SCOPE = 'e2e-whole-line';
const AUTHOR = '01JWHOLELINEE2E00AUTHOR000';
const BRISKET = `${SCOPE}-brisket`;

/** What the recipe's one line is bound to now. */
interface BoundLine {
    readonly lookupId: string;
    readonly isWholeLine: boolean | null;
}

let booted: BootedRecipeApp;
let pool: pg.Pool;
let food: FoodFake;

async function json(method: string, path: string, expected: number, body?: unknown): Promise<unknown> {
    const response = await fetch(`${booted.baseUrl}${path}`, {
        method,
        headers: { authorization: bearerFor(AUTHOR), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();

    if (response.status !== expected) {
        throw new Error(`${method} ${path} answered ${String(response.status)}, expected ${String(expected)}: ${text}`);
    }

    return JSON.parse(text);
}

const recipeRefSchema = recipeSchema.pick({ id: true, currentVersion: true });
type RecipeRef = ReturnType<typeof recipeRefSchema.parse>;

/** Declare a name the way the import's save does. */
async function declare(words: string, isWholeLine: boolean): Promise<string> {
    const name = canonicalIngredientName(`${SCOPE} ${words}`);

    if (name === undefined) {
        throw new Error(`no name in "${words}"`);
    }

    const ids = { failureId: randomUUID(), lookupId: randomUUID() };

    return (await booted.app.get(IngredientsService).createFreeformOnce(name, ids, isWholeLine)).id;
}

/** The recipe's one line: its binding, and the mark of the declared name behind it (`null` for a food). */
async function lineOf(recipeId: string): Promise<BoundLine> {
    const { rows } = await pool.query<BoundLine>(
        `SELECT i.food_lookup_id::text AS "lookupId", u.is_whole_line AS "isWholeLine"
           FROM ingredients i
           JOIN food_lookups fl ON fl.id = i.food_lookup_id
           LEFT JOIN unresolved_foods u ON u.id = fl.unresolved_food_id
          WHERE i.recipe_id = $1`,
        [recipeId],
    );
    const line = rows.at(0);

    if (rows.length !== 1 || line === undefined) {
        throw new Error(`recipe ${recipeId} has ${String(rows.length)} lines, expected one`);
    }

    return line;
}

async function createRecipe(ingredientId: string): Promise<RecipeRef> {
    const created = await json('POST', '/api/v1/recipes', 201, {
        publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        title: `${SCOPE} braise`,
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 10,
        totalTimeMinutes: 15,
        cuisine: 'Italian',
        ingredients: [{ ingredientId, quantity: { kind: 'exact', value: 1 }, unit: 'g' }],
        steps: [{ instruction: 'Braise.' }],
    });

    return recipeRefSchema.parse(created);
}

async function currentVersionOf(recipeId: string): Promise<number> {
    return recipeRefSchema.parse(await json('GET', `/api/v1/recipes/${recipeId}`, 200)).currentVersion;
}

async function restore(recipeId: string, versionNumber: number): Promise<void> {
    await json('POST', `/api/v1/recipes/${recipeId}/versions/${String(versionNumber)}/restore`, 200, {});
}

describe('the whole-line mark (e2e, assembled app + real database)', () => {
    beforeAll(async () => {
        food = await startFoodFake();
        food.foods.set(BRISKET, { name: 'Beef brisket', status: 'RESOLVED' });
        process.env['FOOD_SERVICE_URL'] = food.origin;

        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: AUTHOR });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 3 });
    });

    afterAll(async () => {
        await pool.query(`DELETE FROM recipes WHERE owner_id = $1`, [AUTHOR]);
        await pool.query(`DELETE FROM ingredient_resolution_mappings WHERE user_id = $1`, [AUTHOR]);
        await deleteBindingsMatching(pool, `${SCOPE}%`);
        await pool.end();
        await booted.close();
        await food.close();
    });

    it('adds a boolean column that is never null and is false by default', async () => {
        const { rows } = await pool.query<{ data_type: string; is_nullable: string; column_default: string }>(
            `SELECT data_type, is_nullable, column_default
               FROM information_schema.columns
              WHERE table_name = 'unresolved_foods' AND column_name = 'is_whole_line'`,
        );

        expect(rows).toStrictEqual([{ data_type: 'boolean', is_nullable: 'NO', column_default: 'false' }]);
    });

    it.each([true, false])('stores the mark %s with a declared name and reads it back', async (isWholeLine) => {
        const recipe = await createRecipe(await declare(`stored ${String(isWholeLine)}`, isWholeLine));

        expect((await lineOf(recipe.id)).isWholeLine).toBe(isWholeLine);

        const { rows } = await pool.query<{ snapshot: { ingredients: { isWholeLine?: boolean }[] } }>(
            `SELECT snapshot FROM recipe_versions WHERE recipe_id = $1`,
            [recipe.id],
        );

        // The version is cut from the binding as the service READ it back.
        expect(rows.map((row) => row.snapshot.ingredients[0]?.isWholeLine)).toStrictEqual([
            isWholeLine ? true : undefined,
        ]);
    });

    it('⛔ keeps the mark through an amount edit and a restore, and declares it again with the mark', async () => {
        const declared = await declare('for the sauce', true);
        const recipe = await createRecipe(declared);

        await json('PATCH', `/api/v1/recipes/${recipe.id}`, 200, {
            expectedVersion: recipe.currentVersion,
            ingredients: [{ ingredientId: declared, quantity: { kind: 'exact', value: 3 }, unit: 'g' }],
        });
        expect(await lineOf(recipe.id)).toStrictEqual({ lookupId: declared, isWholeLine: true });
        const edited = await currentVersionOf(recipe.id);

        await restore(recipe.id, recipe.currentVersion);
        expect(await lineOf(recipe.id)).toStrictEqual({ lookupId: declared, isWholeLine: true });

        await json('POST', `/api/v1/recipes/${recipe.id}/ingredients/0/rebind`, 200, {
            expectedVersion: await currentVersionOf(recipe.id),
            target: { kind: 'catalogFood', foodId: BRISKET },
        });
        expect((await lineOf(recipe.id)).isWholeLine).toBeNull();
        // The declaration is gone, so the restore below cannot reuse it.
        const { rows } = await pool.query<{ id: string }>(`SELECT id FROM food_lookups WHERE id = $1`, [declared]);
        expect(rows).toStrictEqual([]);

        await restore(recipe.id, edited);
        const restored = await lineOf(recipe.id);
        expect(restored.isWholeLine).toBe(true);
        expect(restored.lookupId).not.toBe(declared);
    });
});
