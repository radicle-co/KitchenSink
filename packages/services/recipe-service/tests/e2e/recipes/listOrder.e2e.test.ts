/**
 * The owner's recipe list has a fixed order for equal values, against a real database. Five recipes share one title, one
 * creation time and one update time, are written in a mixed order of their ids, and are read two at a time.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { paginatedResponseSchema, recipeSchema } from '@kitchensink/recipe-core';

import type { RecipeDrizzle } from '../../../src/database/client.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import { recipes } from '../../../src/database/schema/recipes.js';
import { recipeDb } from '../../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const OWNER = '01JLISTORDERE2EOWNER00001';
const SAME_TIME = new Date('2026-01-01T00:00:00.000Z');
const id = (n: number): string => `00000000-0000-4000-8000-00000000e00${String(n)}`;

const roleDb = recipeDb();

describe('GET /api/v1/recipes, equal values', () => {
    let booted: BootedRecipeApp;
    let db: RecipeDrizzle;

    beforeAll(async () => {
        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: OWNER });
        db = booted.app.get<RecipeDrizzle>(DrizzleProvider);
        await db.delete(recipes).where(eq(recipes.ownerId, OWNER));

        for (const n of [3, 5, 1, 4, 2]) {
            await db.insert(recipes).values({
                id: id(n),
                ownerId: OWNER,
                title: 'Same title',
                ingredientNamesText: '',
                prepTimeMinutes: 1,
                cookTimeMinutes: 1,
                totalTimeMinutes: 2,
                servings: 1,
                createdAt: SAME_TIME,
                updatedAt: SAME_TIME,
            });
        }
    });

    afterAll(async () => {
        await db.delete(recipes).where(eq(recipes.ownerId, OWNER));
        await booted.close();
    });

    it.each(['updatedAt', 'createdAt', 'title'])('reads equal %s by id, across pages', async (sortBy) => {
        const read: string[] = [];

        for (const page of [1, 2, 3]) {
            const response = await fetch(
                `${booted.baseUrl}/api/v1/recipes?sortBy=${sortBy}&page=${String(page)}&pageSize=2`,
            );
            expect(response.status).toBe(200);
            const body = paginatedResponseSchema(recipeSchema).parse(await response.json());
            read.push(...body.data.map((recipe) => recipe.id));
        }

        expect(read).toEqual([1, 2, 3, 4, 5].map(id));
    });
});
