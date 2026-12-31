/**
 * The whole bodies of the five reads for ten ordinary recipes, over the real HTTP pipeline with the data layer doubled
 * (`docs/CODING_STANDARDS.md` §7.1a). A change to how a stored origin is read must leave these as they are.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startFoodFake, type FoodFake } from '../../../tests/support/foodFake.js';
import {
    bootPublicReads,
    READS_COLLECTION,
    recipeIdOf,
    tenRecipeRows,
    type PublicReads,
} from '../../../tests/support/publicReads.js';

let food: FoodFake;
let reads: PublicReads;

beforeAll(async () => {
    food = await startFoodFake();
    reads = await bootPublicReads(food, { rows: tenRecipeRows(), total: 10 });
});

afterAll(async () => {
    await reads?.booted.close();
    await food?.close();
});

/** The body of a read that answered. @sideEffect One HTTP request. */
async function bodyOf(path: string): Promise<Record<string, unknown>> {
    const response = await reads.get(path);

    expect(response.status).toBe(200);

    return (await response.json()) as Record<string, unknown>;
}

describe('the reads of ten ordinary recipes (integration: real pipeline, mocked dependencies)', () => {
    it.each([
        ["the cook's list", '/api/v1/recipes'],
        ['search', '/api/v1/search/recipes'],
        ['a collection', `/api/v1/collections/${READS_COLLECTION}`],
    ])('answers %s', async (_read, path) => {
        await expect(bodyOf(path)).resolves.toMatchSnapshot();
    });

    it('answers the detail of each', async () => {
        const bodies = [];

        for (const [index] of tenRecipeRows().entries()) {
            bodies.push(await bodyOf(`/api/v1/recipes/${recipeIdOf(index + 1)}`));
        }

        expect(bodies).toMatchSnapshot();
    });

    it('answers the account export', async () => {
        const body = await bodyOf('/api/v1/account/export');
        // The one value that differs on each run.
        Reflect.deleteProperty(body, 'exportedAt');

        expect(body).toMatchSnapshot();
    });
});
