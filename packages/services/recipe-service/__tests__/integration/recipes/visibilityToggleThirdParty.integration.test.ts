/**
 * T189 (003B-FR-015): the visibility toggle on a copy that keeps the source's wording (a third-party import) refuses a move to
 * Public and leaves the recipe private. Over the REAL HTTP pipeline with its dependencies MOCKED
 * (`docs/CODING_STANDARDS.md` section 7.1a).
 */
import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { recipeApiErrorSchema } from '../../../src/common/apiError.schema.js';
import { makeRecipeRow, PUBLIC_CONFIRMATION_AS_SHOWN } from '../../../src/__fixtures__/index.js';
import type { RecipeRow } from '../../../src/database/schema/index.js';
import { RecipeSourceEvidenceDal } from '../../../src/recipes/dal/recipeSourceEvidence.dal.js';
import { RecipeStatementAttestationsDal } from '../../../src/recipes/dal/recipeStatementAttestations.dal.js';
import { FAKE_TX, readableAggregateOf } from '../../../src/recipes/__fixtures__/recipesDal.fixture.js';
import { lockedFactsOf } from '../../../src/recipes/__fixtures__/lockedRecipeFacts.fixture.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor, startFoodFake, type FoodFake } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';
import { recipesDalDouble } from '../../../tests/support/recipesDalDouble.js';

const COOK = '01JTHIRDPARTYCOOK00000001';
const RECIPE_ID = '00000000-0000-4000-8000-0000000000d9';

let stored: RecipeRow;
const setVisibility = vi.fn(() => Promise.resolve(undefined));
let food: FoodFake;
let booted: BootedServiceApp;

beforeAll(async () => {
    food = await startFoodFake();
    booted = await bootMockedRecipeApp({
        foodServiceUrl: food.origin,
        doubles: [
            recipesDalDouble({
                findById: () => Promise.resolve(readableAggregateOf({ recipe: stored, steps: [], ingredients: [] })),
                lockSlotFacts: () => Promise.resolve(lockedFactsOf(stored)),
                lockAndCountPrivateSlots: () => Promise.resolve(0),
                setVisibility,
                transaction: (work) => work(FAKE_TX),
            }),
            {
                provide: RecipeSourceEvidenceDal,
                useValue: { insert: () => Promise.resolve(), list: () => Promise.resolve([]) },
            },
            {
                provide: RecipeStatementAttestationsDal,
                useValue: { insertMany: () => Promise.resolve(), hasFromPerson: () => Promise.resolve(false) },
            },
        ],
    });
});

afterAll(async () => {
    await booted.close();
    await food.close();
});

describe('Make public on a third-party import that keeps the source wording', () => {
    it.each([
        ['a copy of a web page', { sourceType: 'imported_public', sourceKind: 'public_web' }],
        ['a book import', { sourceType: 'imported_physical', sourceKind: 'book' }],
        ['a paid-site import', { sourceType: 'imported_paid', sourceKind: 'paid_site' }],
    ] as const)('%s: 400 INVALID_VISIBILITY and stays private', async (_name, source) => {
        stored = makeRecipeRow({ id: RECIPE_ID, ownerId: COOK, visibility: 'private', ...source });

        const response = await asPrincipal(COOK, () =>
            fetch(`${booted.baseUrl}/api/v1/recipes/${RECIPE_ID}/visibility`, {
                method: 'PATCH',
                headers: { 'content-type': 'application/json', authorization: bearerFor(COOK) },
                body: JSON.stringify({ visibility: 'public', publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN }),
            }),
        );

        expect(response.status).toBe(400);
        expect(recipeApiErrorSchema.parse(await response.json()).code).toBe('INVALID_VISIBILITY');
        expect(setVisibility).not.toHaveBeenCalled();
    });
});
