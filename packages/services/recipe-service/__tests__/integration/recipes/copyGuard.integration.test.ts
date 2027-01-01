/**
 * T190 (003B-FR-015, FR-062a): a cook's copy of a public version keeps the record and stays private, on every door there is
 * today. Over the REAL HTTP pipeline with its dependencies MOCKED (`docs/CODING_STANDARDS.md` section 7.1a): the real policy,
 * service and gate, with the DALs as doubles. That the columns are written to a real row is the LOCAL tier's.
 */
import 'reflect-metadata';

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Origin } from '@kitchensink/recipe-core/recipe-state';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { recipeApiErrorSchema } from '../../../src/common/apiError.schema.js';
import {
    makeIngredientLineRow,
    makeRecipeRow,
    makeRecipeStepRow,
    PUBLIC_CONFIRMATION_AS_SHOWN,
} from '../../../src/__fixtures__/index.js';
import type { RecipeRow } from '../../../src/database/schema/index.js';
import type { FoodLookupArm } from '../../../src/database/schema/foodLookupArm.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import type { RecipeAggregate, RecipesDal } from '../../../src/recipes/dal/recipes.dal.js';
import { RecipeSourceEvidenceDal } from '../../../src/recipes/dal/recipeSourceEvidence.dal.js';
import { RecipeStatementAttestationsDal } from '../../../src/recipes/dal/recipeStatementAttestations.dal.js';
import { VERSIONS_DAL } from '../../../src/versions/versions.service.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor, startFoodFake, type FoodFake } from '../../../tests/support/foodFake.js';
import { FAKE_TX, readableAggregateOf } from '../../../src/recipes/__fixtures__/recipesDal.fixture.js';
import { lockedFactsOf } from '../../../src/recipes/__fixtures__/lockedRecipeFacts.fixture.js';
import { recipesDalDouble } from '../../../tests/support/recipesDalDouble.js';
import { noOwnerHiddenFacts } from '../../../tests/support/ownerHiddenFacts.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01JCOPYGUARDCOOK000000001';
const OTHER = '01JCOPYGUARDCOOK000000002';
const RECIPE_ID = '00000000-0000-4000-8000-0000000000c7';
const RECORD_ID = '00000000-0000-4000-8000-0000000000c8';
const AT = new Date('2026-11-20T00:00:00.000Z');
const BASIL: FoodLookupArm = {
    kind: 'root',
    lookupId: '00000000-0000-4000-8000-00000000c701',
    foodId: 'R-basil',
    foodOwnerId: null,
    createdAt: AT,
};

/** A cook's copy of a public version: the record and credit, no stated source, private, a draft. */
const COPY = {
    origin: Origin.ORIGIN_UNSTATED,
    sourceRecordId: RECORD_ID,
    publicCredit: 'free',
    visibility: 'private',
    status: 'draft',
} as const;
/** The public version itself, owned by another cook. */
const PUBLIC_VERSION = {
    origin: Origin.ORIGIN_COMMISE_WRITTEN,
    sourceRecordId: RECORD_ID,
    sourcePageKey: 'page-key',
    publicCredit: 'free',
    engineVersion: 'engine-1',
    visibility: 'public',
    status: 'published',
} as const;

let stored: RecipeRow;

function storeRow(over: Partial<RecipeRow>): void {
    stored = makeRecipeRow({ id: RECIPE_ID, ownerId: COOK, cuisine: 'italian', ...over });
}

function aggregateOf(recipe: RecipeRow): RecipeAggregate {
    return {
        recipe,
        steps: [makeRecipeStepRow({ recipeId: recipe.id })],
        ingredients: [makeIngredientLineRow({ recipeId: recipe.id, foodLookupId: BASIL.lookupId, quantity: '1' })],
    };
}

const create = vi.fn<RecipesDal['create']>((input) =>
    Promise.resolve(
        aggregateOf(makeRecipeRow({ id: RECIPE_ID, ownerId: input.ownerId, status: 'draft', visibility: 'private' })),
    ),
);
const update = vi.fn<RecipesDal['update']>(() => Promise.resolve(aggregateOf(stored)));
const setVisibility = vi.fn((_id: string, visibility: RecipeRow['visibility']) =>
    Promise.resolve(aggregateOf({ ...stored, visibility })),
);

let food: FoodFake;
let booted: BootedServiceApp;

async function call(method: string, path: string, body?: unknown): Promise<Response> {
    return asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}${path}`, {
            method,
            headers: { 'content-type': 'application/json', authorization: bearerFor(COOK) },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
    );
}

async function refusalOf(response: Response): Promise<{ status: number; reason: unknown }> {
    const parsed = recipeApiErrorSchema.parse(await response.json());

    return { status: response.status, reason: 'details' in parsed ? parsed.details : undefined };
}

const REFUSED = { status: 400, reason: { reason: 'REFUSAL_PUBLIC_VERSION_COPY' } } as const;

const makePublic = () =>
    call('PATCH', `/api/v1/recipes/${RECIPE_ID}/visibility`, {
        visibility: 'public',
        publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
    });

const patch = (body: Record<string, unknown>) =>
    call('PATCH', `/api/v1/recipes/${RECIPE_ID}`, {
        expectedVersion: 1,
        publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        ...body,
    });

beforeAll(async () => {
    food = await startFoodFake();
    food.foods.set('R-basil', { name: 'Basil', status: 'RESOLVED', caloriesPer100g: 23 });

    booted = await bootMockedRecipeApp({
        foodServiceUrl: food.origin,
        doubles: [
            recipesDalDouble({
                findOwnerHiddenFacts: noOwnerHiddenFacts,
                create,
                update,
                findById: (id: string) =>
                    Promise.resolve(id === RECIPE_ID ? readableAggregateOf(aggregateOf(stored)) : undefined),
                findRowById: (id: string) =>
                    Promise.resolve(id === RECIPE_ID ? { ...stored, heldFromReaders: false } : undefined),
                privateFoodLines: () => Promise.resolve([]),
                lockAndCountPrivateSlots: () => Promise.resolve(0),
                lockSlotFacts: () => Promise.resolve(lockedFactsOf(stored)),
                setVisibility,
                clearPublicFoodOwners: () => Promise.resolve(undefined),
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
            {
                provide: VERSIONS_DAL,
                useValue: {
                    createSnapshot: vi.fn(() => Promise.resolve({ id: 'v', snapshot: {}, createdAt: AT })),
                    findVersionsBeyondRetention: () => Promise.resolve([]),
                    findByRecipeAndVersion: () =>
                        Promise.resolve({
                            snapshot: {
                                title: 'Earlier title',
                                description: 'Earlier.',
                                servings: 4,
                                prepTimeMinutes: 1,
                                cookTimeMinutes: 2,
                                totalTimeMinutes: 3,
                                ingredients: [],
                                steps: [{ instruction: 'Stir.' }],
                            },
                        }),
                },
            },
            {
                provide: FoodLookupsDal,
                useValue: {
                    findByIds: (ids: readonly string[]) =>
                        Promise.resolve(new Map(ids.includes(BASIL.lookupId) ? [[BASIL.lookupId, BASIL]] : [])),
                },
            },
        ],
    });
});

afterEach(() => {
    vi.clearAllMocks();
});

afterAll(async () => {
    await booted.close();
    await food.close();
});

describe('clone of a recipe with a source record', () => {
    it.each([
        ['another cook’s public version', { ...PUBLIC_VERSION, ownerId: OTHER }],
        ['a copy of a copy', COPY],
    ])('%s: the copy keeps the record and credit, and is a private draft', async (_name, row) => {
        storeRow(row);

        expect((await call('POST', `/api/v1/recipes/${RECIPE_ID}/clone`, {})).status).toBe(201);

        const input = create.mock.calls[0]?.[0];
        expect(input).toMatchObject({
            record: { sourceRecordId: RECORD_ID, publicCredit: 'free' },
            visibility: 'private',
            status: 'draft',
        });
        expect(input).not.toHaveProperty('sourcePageKey');
        expect(input).not.toHaveProperty('engineVersion');
        expect(input).not.toHaveProperty('wordingHold');
    });

    it('an ordinary recipe is copied with no record', async () => {
        storeRow({ visibility: 'public', status: 'published' });

        expect((await call('POST', `/api/v1/recipes/${RECIPE_ID}/clone`, {})).status).toBe(201);
        expect(create.mock.calls[0]?.[0].record).toBeUndefined();
    });
});

describe('a clone of a third-party private copy', () => {
    it('keeps the source’s label and cannot be made public', async () => {
        const webCopy = { sourceType: 'imported_public', sourceKind: 'public_web' } as const;
        storeRow({ ...webCopy, visibility: 'private', status: 'published' });

        expect((await call('POST', `/api/v1/recipes/${RECIPE_ID}/clone`, {})).status).toBe(201);
        const input = create.mock.calls[0]?.[0];
        expect(input).toMatchObject({ ...webCopy, visibility: 'private' });

        storeRow({ ...webCopy, visibility: 'private', status: 'draft', clonedFromId: RECIPE_ID });
        const response = await makePublic();

        expect(response.status).toBe(400);
        expect(recipeApiErrorSchema.parse(await response.json()).code).toBe('INVALID_VISIBILITY');
        expect(setVisibility).not.toHaveBeenCalled();
    });
});

describe('the doors to Public of a copy', () => {
    it.each([
        ['a draft copy', COPY],
        ['a copy that was published private', { ...COPY, status: 'published' }],
        ['a copy whose clone link is empty', { ...COPY, clonedFromId: null }],
    ] as const)('Make public (set-visibility), %s: refused, nothing written', async (_name, row) => {
        storeRow(row);

        expect(await refusalOf(await makePublic())).toMatchObject(REFUSED);
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('Publish of a published, public copy (an update that leaves it so): refused, nothing written', async () => {
        storeRow({ ...COPY, status: 'published', visibility: 'public' });

        expect(await refusalOf(await patch({ title: 'Mine now' }))).toMatchObject(REFUSED);
        expect(update).not.toHaveBeenCalled();
    });

    it('Publish of a public draft copy: refused, nothing written', async () => {
        storeRow({ ...COPY, visibility: 'public' });

        expect(await refusalOf(await patch({ status: 'published' }))).toMatchObject(REFUSED);
        expect(update).not.toHaveBeenCalled();
    });

    it('a pasted copy is refused for being a copy, not asked for a statement it cannot give', async () => {
        storeRow({ ...COPY, visibility: 'public', contentPastedAt: AT });

        expect(await refusalOf(await patch({ status: 'published' }))).toMatchObject(REFUSED);
    });

    it('Publish of a private draft copy passes, and nothing public is written', async () => {
        storeRow(COPY);

        expect((await patch({ status: 'published' })).status).toBe(200);
        expect(update.mock.calls[0]?.[1]).not.toMatchObject({ visibility: 'public' });
    });

    it('a move to private passes', async () => {
        storeRow({ ...COPY, status: 'published', visibility: 'public' });

        const response = await call('PATCH', `/api/v1/recipes/${RECIPE_ID}/visibility`, { visibility: 'private' });

        expect(response.status).toBe(200);
        expect(setVisibility).toHaveBeenCalled();
    });

    it('a version restore goes through update and changes neither visibility, record nor source', async () => {
        storeRow(COPY);

        const response = await call('POST', `/api/v1/recipes/${RECIPE_ID}/versions/1/restore`, {});

        expect(response.status).toBe(200);
        const written = update.mock.calls[0]?.[1];
        expect(written).not.toHaveProperty('visibility');
        expect(written).not.toHaveProperty('provenance');
    });
});

describe('"I wrote this" sent with Make public', () => {
    it.each([
        ['a copy', COPY],
        ['a public version its cook made private', { ...PUBLIC_VERSION, visibility: 'private' }],
    ] as const)('%s: the source lock answers, nothing written', async (_name, row) => {
        storeRow(row);

        const response = await call('PATCH', `/api/v1/recipes/${RECIPE_ID}/visibility`, {
            visibility: 'public',
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
            statement: { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } },
        });

        expect(await refusalOf(response)).toMatchObject({ status: 403, reason: { reason: 'SOURCE_LOCKED' } });
        expect(setVisibility).not.toHaveBeenCalled();
    });
});

describe('a public version owes no statement', () => {
    it('saving pasted text into it is not refused', async () => {
        storeRow({ ...PUBLIC_VERSION, contentPastedAt: AT });

        expect((await patch({ title: 'A better title' })).status).toBe(200);
        expect(update).toHaveBeenCalled();
    });

    it('its owner is told no statement is needed', async () => {
        storeRow({ ...PUBLIC_VERSION, contentPastedAt: AT });

        const response = await call('GET', `/api/v1/recipes/${RECIPE_ID}`);

        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({ publicNeedsStatement: false });
    });

    it('a pasted copy’s owner is told none is needed either, as its source cannot be stated', async () => {
        storeRow({ ...COPY, contentPastedAt: AT });

        const response = await call('GET', `/api/v1/recipes/${RECIPE_ID}`);

        expect(await response.json()).toMatchObject({ publicNeedsStatement: false });
    });
});
