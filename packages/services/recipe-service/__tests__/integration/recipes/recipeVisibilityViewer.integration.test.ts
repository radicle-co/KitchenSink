/**
 * 003A T015: what each of the five in-memory call sites of the read rule answers for another cook and for the owner,
 * pinned before the rule takes a viewer object. Over the real app with the DALs MOCKED (`docs/CODING_STANDARDS.md`
 * section 7.1a): the real services and the real in-memory rule.
 *
 * `recipeReadRule.integration.test.ts` holds the held-recipe rows of another cook at `getById`, `findReadableRecipe`,
 * `clone` and `assertOwner`, and the owner rows of `getById` and `findReadableRecipe`; they are not repeated here.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeRecipeRow } from '../../../src/__fixtures__/index.js';
import { makeCollectionsActor } from '../../../src/auth/__fixtures__/actingPrincipal.fixtures.js';
import type { Principal } from '../../../src/auth/principal.js';
import { makeCollectionRow, makeMembershipRow } from '../../../src/collections/__fixtures__/collections.fixtures.js';
import { CollectionsService } from '../../../src/collections/collections.service.js';
import { CollectionsDal } from '../../../src/collections/dal/collections.dal.js';
import type { ReadableRecipeAggregate } from '../../../src/recipes/dal/recipes.dal.js';
import { RecipeSourceEvidenceDal } from '../../../src/recipes/dal/recipeSourceEvidence.dal.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';
import { recipesDalDouble } from '../../../tests/support/recipesDalDouble.js';

const OWNER = '01JVIEWEROWNER000000000001';
const OTHER = '01JVIEWEROTHER000000000001';
const COLLECTION_ID = '00000000-0000-4000-8000-00000000c101';
/** `clone` got past the read rule: the double refuses the write that follows it, so no clone machinery is faked. */
const PAST_THE_RULE = 'past the read rule';

const STATES = {
    private: { id: '00000000-0000-4000-8000-00000000f101', visibility: 'private', status: 'published', held: false },
    publicDraft: { id: '00000000-0000-4000-8000-00000000f102', visibility: 'public', status: 'draft', held: false },
    held: { id: '00000000-0000-4000-8000-00000000f103', visibility: 'public', status: 'published', held: true },
    clean: { id: '00000000-0000-4000-8000-00000000f104', visibility: 'public', status: 'published', held: false },
} as const;

const stored = new Map<string, ReadableRecipeAggregate>(
    Object.values(STATES).map(({ id, visibility, status, held }) => [
        id,
        {
            recipe: { ...makeRecipeRow({ id, ownerId: OWNER, visibility, status }), heldFromReaders: held },
            steps: [],
            ingredients: [],
        },
    ]),
);

const principal = (userId: string): Principal => ({
    userId,
    sub: userId,
    scopes: [],
    permissions: [],
    roles: [],
    principalKind: 'real',
    containment: 'enforce',
});

/** The collection always belongs to whoever is adding to it, so only the recipe's rule can refuse. */
let currentCollectionOwner = OWNER;
let booted: BootedServiceApp;
let recipes: RecipesService;
let collections: CollectionsService;

beforeAll(async () => {
    booted = await bootMockedRecipeApp({
        doubles: [
            recipesDalDouble({
                findById: (id: string) => Promise.resolve(stored.get(id)),
                findRowById: (id: string) => Promise.resolve(stored.get(id)?.recipe),
                privateFoodLines: () => Promise.resolve([]),
                transaction: () => {
                    throw new Error(PAST_THE_RULE);
                },
            }),
            {
                provide: RecipeSourceEvidenceDal,
                useValue: { insert: () => Promise.resolve(undefined), list: () => Promise.resolve([]) },
            },
            {
                provide: CollectionsDal,
                useValue: {
                    findById: () =>
                        Promise.resolve(makeCollectionRow({ id: COLLECTION_ID, ownerId: currentCollectionOwner })),
                    findActiveRecipe: (id: string) => Promise.resolve(stored.get(id)?.recipe),
                    addRecipe: (_collectionId: string, recipeId: string) =>
                        Promise.resolve({ row: makeMembershipRow({ recipeId }), created: false }),
                },
            },
        ],
    });
    recipes = booted.app.get(RecipesService);
    collections = booted.app.get(CollectionsService);
});

afterAll(async () => {
    await booted.close();
});

function add(userId: string, recipeId: string): Promise<unknown> {
    currentCollectionOwner = userId;

    return collections.addRecipe(makeCollectionsActor(userId), COLLECTION_ID, recipeId);
}

const NOT_FOUND = { code: 'RECIPE_NOT_FOUND' };
const UNSEEN = ['private', 'publicDraft'] as const;
const OWN = ['private', 'publicDraft', 'held'] as const;

describe('getById', () => {
    const get = (id: string): Promise<Response> =>
        asPrincipal(OTHER, () =>
            fetch(`${booted.baseUrl}/api/v1/recipes/${id}`, { headers: { authorization: bearerFor(OTHER) } }),
        );

    it.each(UNSEEN)('refuses another cook a %s recipe and reads the clean public one', async (state) => {
        expect((await get(STATES[state].id)).status).toBe(404);
        expect((await get(STATES.clean.id)).status).toBe(200);
    });
});

describe('findReadableRecipe', () => {
    it.each(UNSEEN)('refuses another cook a %s recipe and reads the clean public one', async (state) => {
        await expect(recipes.findReadableRecipe(OTHER, STATES[state].id)).rejects.toMatchObject(NOT_FOUND);
        await expect(recipes.findReadableRecipe(OTHER, STATES.clean.id)).resolves.toMatchObject({
            id: STATES.clean.id,
        });
    });
});

describe('clone', () => {
    const clone = (userId: string, id: string): Promise<unknown> => recipes.clone(principal(userId), id, undefined);

    it.each(UNSEEN)('refuses another cook a %s recipe and lets the clean public one through', async (state) => {
        await expect(clone(OTHER, STATES[state].id)).rejects.toMatchObject(NOT_FOUND);
        await expect(clone(OTHER, STATES.clean.id)).rejects.toThrow(PAST_THE_RULE);
    });

    it.each(OWN)('lets the owner through with their own %s recipe', async (state) => {
        await expect(clone(OWNER, STATES[state].id)).rejects.toThrow(PAST_THE_RULE);
    });
});

describe('assertOwner (through findOwnedRecipe)', () => {
    it.each(UNSEEN)(
        'refuses another cook a %s recipe as missing, and a clean public one as not theirs',
        async (state) => {
            await expect(recipes.findOwnedRecipe(OTHER, STATES[state].id)).rejects.toMatchObject(NOT_FOUND);
            await expect(recipes.findOwnedRecipe(OTHER, STATES.clean.id)).rejects.toMatchObject({ code: 'NOT_OWNER' });
        },
    );

    it.each(OWN)('gives the owner their own %s recipe', async (state) => {
        await expect(recipes.findOwnedRecipe(OWNER, STATES[state].id)).resolves.toMatchObject({ id: STATES[state].id });
    });
});

describe('addRecipe', () => {
    it.each([...UNSEEN, 'held'] as const)(
        'refuses another cook a %s recipe and adds the clean public one',
        async (state) => {
            await expect(add(OTHER, STATES[state].id)).rejects.toMatchObject(NOT_FOUND);
            await expect(add(OTHER, STATES.clean.id)).resolves.toMatchObject({ recipeId: STATES.clean.id });
        },
    );

    it.each(OWN)('adds the owner’s own %s recipe', async (state) => {
        await expect(add(OWNER, STATES[state].id)).resolves.toMatchObject({ recipeId: STATES[state].id });
    });
});
