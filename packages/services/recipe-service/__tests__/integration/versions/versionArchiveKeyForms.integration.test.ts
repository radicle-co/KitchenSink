/**
 * Archived versions under both key forms over the REAL HTTP pipeline with its dependencies MOCKED
 * (`docs/CODING_STANDARDS.md` §7.1a): the real `AppModule` and versions module, `RecipeMediaKeysDal` included, with the
 * Drizzle client, the other DALs and the archive reader replaced by doubles.
 *
 * It pins what the unit tier cannot: the module provides the media-keys reader, and GET and restore try the media-key
 * form before the owner-id form. The join itself against real rows is the LOCAL e2e tier's.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { makeRecipeRow, makeRecipeStepRow } from '../../../src/__fixtures__/index.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import type { RecipeRow } from '../../../src/database/schema/index.js';
import type { RecipeAggregate } from '../../../src/recipes/dal/recipes.dal.js';
import { RecipeSourceEvidenceDal } from '../../../src/recipes/dal/recipeSourceEvidence.dal.js';
import { FAKE_TX, readableAggregateOf } from '../../../src/recipes/__fixtures__/recipesDal.fixture.js';
import { lockedFactsOf } from '../../../src/recipes/__fixtures__/lockedRecipeFacts.fixture.js';
import { VERSION_ARCHIVE_READER } from '../../../src/versions/versionArchive.storage.js';
import { VERSIONS_DAL } from '../../../src/versions/versions.service.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';
import { noOwnerHiddenFacts } from '../../../tests/support/ownerHiddenFacts.js';
import { recipesDalDouble } from '../../../tests/support/recipesDalDouble.js';

const COOK = '01JVERSIONKEYFORMSCOOK00001';
const RECIPE_ID = '00000000-0000-4000-8000-0000000000e1';
const OWNER_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const RECIPE_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';
const NEW_FORM = `recipes/${OWNER_KEY}/${RECIPE_KEY}/versions/1.json`;
const OLD_FORM = `recipes/${COOK}/${RECIPE_ID}/versions/1.json`;
const ARCHIVED = {
    id: '00000000-0000-4000-8000-0000000000e2',
    recipeId: RECIPE_ID,
    versionNumber: 1,
    snapshot: {
        version: 1,
        title: 'Archived title',
        description: '',
        steps: [{ stepNumber: 1, instruction: 'Mix.' }],
        ingredients: [],
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 10,
    },
    createdBy: COOK,
    createdAt: '2026-07-19T00:00:00.000Z',
};

const stored: RecipeRow = makeRecipeRow({ id: RECIPE_ID, ownerId: COOK, status: 'draft', currentVersion: 2 });
const aggregate: RecipeAggregate = {
    recipe: stored,
    steps: [makeRecipeStepRow({ recipeId: RECIPE_ID })],
    ingredients: [],
};

/** What the media-keys join answers. */
const keyRows = vi.fn<() => Promise<{ ownerKey: string; recipeKey: string }[]>>();
const read = vi.fn<(key: string) => Promise<typeof ARCHIVED | undefined>>();
const update = vi.fn(() => Promise.resolve(aggregate));

/** The Drizzle client, answering only the one query no DAL double covers. */
const database = { select: () => ({ from: () => ({ innerJoin: () => ({ where: () => keyRows() }) }) }) };

let booted: BootedServiceApp;

const call = (method: string, path: string): Promise<Response> =>
    asPrincipal(COOK, () => fetch(`${booted.baseUrl}${path}`, { method }));

const get = () => call('GET', `/api/v1/recipes/${RECIPE_ID}/versions/1`);
const restore = () => call('POST', `/api/v1/recipes/${RECIPE_ID}/versions/1/restore`);
const keysRead = () => read.mock.calls.map(([key]) => key);

beforeAll(async () => {
    booted = await bootMockedRecipeApp({
        doubles: [
            recipesDalDouble({
                findOwnerHiddenFacts: noOwnerHiddenFacts,
                findById: () => Promise.resolve(readableAggregateOf(aggregate)),
                findRowById: () => Promise.resolve(readableAggregateOf(aggregate).recipe),
                update,
                lockSlotFacts: () => Promise.resolve(lockedFactsOf(stored)),
                lockAndCountPrivateSlots: () => Promise.resolve(0),
                privateFoodLines: () => Promise.resolve([]),
                transaction: (work) => work(FAKE_TX),
            }),
            { provide: DrizzleProvider, useValue: database },
            {
                provide: VERSIONS_DAL,
                useValue: {
                    findByRecipeAndVersion: () => Promise.resolve(undefined),
                    createSnapshot: () => Promise.resolve(undefined),
                    findVersionsBeyondRetention: () => Promise.resolve([]),
                },
            },
            {
                provide: RecipeSourceEvidenceDal,
                useValue: { insert: () => Promise.resolve(undefined), list: () => Promise.resolve([]) },
            },
            { provide: VERSION_ARCHIVE_READER, useValue: { read } },
        ],
    });
});

beforeEach(() => {
    vi.clearAllMocks();
    keyRows.mockResolvedValue([{ ownerKey: OWNER_KEY, recipeKey: RECIPE_KEY }]);
});

afterAll(async () => {
    await booted.close();
});

describe.each([
    ['GET', get],
    ['restore', restore],
] as const)('%s of a version that only the archive holds (integration)', (_name, send) => {
    it('reads the media-key form and stops there when it holds the object', async () => {
        read.mockResolvedValue(ARCHIVED);

        expect((await send()).status).toBe(200);
        expect(keysRead()).toEqual([NEW_FORM]);
    });

    it('reads the owner-id form only after the media-key form holds no object', async () => {
        read.mockResolvedValueOnce(undefined).mockResolvedValueOnce(ARCHIVED);

        expect((await send()).status).toBe(200);
        expect(keysRead()).toEqual([NEW_FORM, OLD_FORM]);
    });

    it('fails on a storage error without reading the other form', async () => {
        read.mockRejectedValueOnce(new Error('storage down')).mockResolvedValue(ARCHIVED);

        expect((await send()).status).toBe(500);
        expect(keysRead()).toEqual([NEW_FORM]);
        expect(update).not.toHaveBeenCalled();
    });

    it('fails, reading no object, when the recipe has no media keys', async () => {
        keyRows.mockResolvedValue([]);
        read.mockResolvedValue(ARCHIVED);

        expect((await send()).status).toBe(500);
        expect(read).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });
});
