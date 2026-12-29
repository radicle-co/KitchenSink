/**
 * The order the owner's recipe list asks the database for, over the REAL HTTP pipeline, service and DAL, with the
 * database mocked (`docs/CODING_STANDARDS.md` section 7.1a). The fake does not sort, so the order is read from the
 * query that was built; that the database answers in it is the LOCAL e2e tier's (`listOrder.e2e.test.ts`).
 */
import 'reflect-metadata';

import { is, SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeFakeDrizzle } from '../../../src/__testing__/makeFakeDrizzle.js';
import type { RecipeDrizzle } from '../../../src/database/client.js';
import { RecipesDal } from '../../../src/recipes/dal/recipes.dal.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';
import { recipesDalDouble } from '../../../tests/support/recipesDalDouble.js';

const OWNER = '01JLISTORDEROWNER00000001';

const fake = makeFakeDrizzle<RecipeDrizzle>();
let booted: BootedServiceApp;

beforeAll(async () => {
    const dal = new RecipesDal(fake.db);

    booted = await bootMockedRecipeApp({ doubles: [recipesDalDouble({ findAll: dal.findAll.bind(dal) })] });
});

afterAll(async () => {
    await booted.close();
});

/** The `ORDER BY` terms of the one query the request built, as Postgres text. */
async function orderOf(sortBy: string): Promise<string[]> {
    const mark = fake.calls.length;
    // An empty page, then the count: an empty page reads no cover and no holding.
    fake.enqueue([], [{ count: 0 }]);

    const response = await asPrincipal(OWNER, () =>
        fetch(`${booted.baseUrl}/api/v1/recipes?sortBy=${sortBy}`, {
            headers: { authorization: bearerFor(OWNER) },
        }),
    );
    expect(response.status).toBe(200);

    const terms = fake.calls.slice(mark).find((call) => call.method === 'orderBy')?.args ?? [];

    return terms.map((term) => {
        if (!is(term, SQL)) {
            throw new Error('an ORDER BY term is not SQL');
        }

        return new PgDialect().sqlToQuery(term).sql;
    });
}

describe('GET /api/v1/recipes, the order of the rows', () => {
    it.each([
        ['updatedAt', '"recipes"."updated_at" desc'],
        ['createdAt', '"recipes"."created_at" desc'],
        ['title', '"recipes"."title" asc'],
    ])('sorts by %s, and equal values by id', async (sortBy, first) => {
        await expect(orderOf(sortBy)).resolves.toEqual([first, '"recipes"."id" asc']);
    });
});
