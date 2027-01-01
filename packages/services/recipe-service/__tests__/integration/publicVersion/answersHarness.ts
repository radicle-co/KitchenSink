/**
 * The boot behind `answersOfToday.integration.test.ts`: the real app, with stores that keep what a write hands them, and a
 * database that records every statement and then refuses it.
 */
import { vi } from 'vitest';

import type { RecipeVisibility } from '@kitchensink/recipe-core';

import {
    makeIngredientLineRow,
    makeRecipeRow,
    makeRecipeStepRow,
    makeVersionRow,
} from '../../../src/__fixtures__/index.js';
import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import type { RecipeDrizzle } from '../../../src/database/client.js';
import { DrizzleProvider, PgPoolProvider } from '../../../src/database/database.module.js';
import type { FoodLookupArm } from '../../../src/database/schema/foodLookupArm.js';
import { recipeSourceRecords, type RecipeRow } from '../../../src/database/schema/index.js';
import type { RecipeTx } from '../../../src/database/unitOfWork.js';
import {
    RECIPE_IMPORT_ITEMS_DAL,
    RECIPE_IMPORT_LINES_DAL,
    RECIPE_IMPORTS_DAL,
} from '../../../src/import/import.tokens.js';
import { PRIVATE_SLOTS } from '../../../src/import/privateSlots.port.js';
import { UNLIMITED_PRIVATE_SLOTS } from '../../../src/import/__fixtures__/importFixtures.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import { IngredientsService } from '../../../src/ingredients/ingredients.service.js';
import { lockedFactsOf } from '../../../src/recipes/__fixtures__/lockedRecipeFacts.fixture.js';
import { readableAggregateOf } from '../../../src/recipes/__fixtures__/recipesDal.fixture.js';
import type { CreateRecipeInput, RecipeAggregate, UpdateRecipeInput } from '../../../src/recipes/dal/recipes.dal.js';
import { RecipeSourceEvidenceDal } from '../../../src/recipes/dal/recipeSourceEvidence.dal.js';
import { PARSE_JOB_QUEUE } from '../../../src/recipes/parseJob.queue.js';
import { PARSE_JOBS_DAL, type ParseJobsDalPort } from '../../../src/recipes/parseJobs.service.js';
import { RECIPE_LINE_VERIFICATIONS_DAL } from '../../../src/recipes/recipes.tokens.js';
import { VERSIONS_DAL } from '../../../src/versions/versions.service.js';
import { asPrincipal } from '../../../tests/support/asPrincipal.js';
import { bearerFor, startFoodFake } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';
import { noOwnerHiddenFacts } from '../../../tests/support/ownerHiddenFacts.js';
import { recipesDalDouble } from '../../../tests/support/recipesDalDouble.js';

export const COOK = '01JANSWERSOFTODAYCOOK0001';
export const STRANGER = '01JANSWERSOFTODAYSTRANGE1';
export const RECIPE_ID = '00000000-0000-4000-8000-0000000000a7';
export const BASIL: FoodLookupArm = {
    kind: 'root',
    lookupId: '00000000-0000-4000-8000-00000000a701',
    foodId: 'R-basil',
    foodOwnerId: null,
    createdAt: new Date('2026-11-10T00:00:00.000Z'),
};

/** A read of the source record table, in the SQL the app sends. An insert or an update is not a read. */
const SOURCE_RECORD_READ = /\b(?:from|join)\s+(?:"public"\.)?"?recipe_source_records\b/i;

const statements: string[] = [];

/** How many statements sent to the database so far read a source record. */
export function sourceRecordReads(): number {
    return statements.filter((text) => SOURCE_RECORD_READ.test(text)).length;
}

/** @sideEffect Records the statement. */
function refuse(query: string | { readonly text: string }): Promise<never> {
    statements.push(typeof query === 'string' ? query : query.text);

    return Promise.reject(new Error('the mocked tier has no database'));
}

function noConnection(): Promise<never> {
    return Promise.reject(new Error('the mocked tier has no database'));
}

/** The one recipe the stores hold. */
let stored: RecipeAggregate;

function aggregateOf(recipe: RecipeRow, instructions: readonly string[]): RecipeAggregate {
    return {
        recipe,
        steps: instructions.map((instruction, index) =>
            makeRecipeStepRow({ recipeId: recipe.id, stepNumber: index + 1, instruction }),
        ),
        ingredients: [makeIngredientLineRow({ recipeId: recipe.id, foodLookupId: BASIL.lookupId })],
    };
}

/**
 * Put a recipe in the store, as the row a test starts from.
 *
 * @sideEffect Replaces the stored recipe.
 */
export function store(row: Partial<RecipeRow>, instruction: string): void {
    stored = aggregateOf(makeRecipeRow({ ...row, id: RECIPE_ID, ownerId: COOK }), [instruction]);
}

/** The members of a write that are not columns of the recipe row. */
const NOT_COLUMNS: ReadonlySet<string> = new Set([
    'expectedVersion',
    'steps',
    'ingredients',
    'provenance',
    'contentPasted',
]);

/** What a create or an edit writes to the row itself. An unset member leaves the row as it is. */
function columnsOf(write: object): Partial<RecipeRow> {
    return Object.fromEntries(
        Object.entries(write).filter(([key, value]) => value !== undefined && !NOT_COLUMNS.has(key)),
    );
}

export const createRecipe = vi.fn((input: CreateRecipeInput) => {
    stored = aggregateOf(
        makeRecipeRow({ ...columnsOf(input), id: RECIPE_ID }),
        input.steps.map((step) => step.instruction),
    );

    return Promise.resolve(stored);
});

/** What the database sets on a first publication, as its triggers do. */
const FIRST_PUBLICATION = new Date('2026-01-01T00:00:00.000Z');

export const updateRecipe = vi.fn((_id: string, patch: UpdateRecipeInput) => {
    const { steps, provenance } = patch;
    const publishes = patch.status === 'published' && stored.recipe.firstPublishedAt === null;

    stored = aggregateOf(
        {
            ...stored.recipe,
            ...columnsOf(patch),
            ...provenance,
            ...(publishes ? { firstPublishedAt: FIRST_PUBLICATION, sourceConfirmedAt: FIRST_PUBLICATION } : {}),
            currentVersion: stored.recipe.currentVersion + 1,
        },
        (steps ?? stored.steps).map((step) => step.instruction),
    );

    return Promise.resolve(stored);
});

export const setVisibility = vi.fn((_id: string, visibility: RecipeVisibility) => {
    stored = { ...stored, recipe: { ...stored.recipe, visibility } };

    return Promise.resolve(stored);
});

/** The archived version a restore reads. */
export const findVersion = vi.fn();

/** A version holding the title and the step a restore puts back. */
export function versionOf(title: string, instruction: string): ReturnType<typeof makeVersionRow> {
    return makeVersionRow({
        recipeId: RECIPE_ID,
        snapshot: {
            title,
            description: 'A recipe used in tests.',
            servings: 4,
            prepTimeMinutes: 10,
            cookTimeMinutes: 20,
            totalTimeMinutes: 30,
            ingredients: [{ ingredientId: BASIL.lookupId, quantity: { kind: 'exact', value: 1 }, unit: 'unit' }],
            steps: [{ stepNumber: 1, instruction }],
        },
    });
}

export const imports = {
    findHeader: vi.fn(),
    insertHeader: vi.fn(),
    touch: vi.fn(),
    countsByStage: vi.fn(),
    verdictFingerprint: vi.fn(),
    countUnsavedPrivate: vi.fn(),
};
export const items = {
    upsertItems: vi.fn(),
    payUnpaid: vi.fn(),
    findNeedingJob: vi.fn(),
    findParsing: vi.fn(),
    findSaveCandidates: vi.fn(),
    findPage: vi.fn(),
    deferItem: vi.fn(),
    holdItem: vi.fn(),
    claimSave: vi.fn(),
    countSaveFailure: vi.fn(),
    lockForSave: vi.fn(),
};
export const lines = {
    findForItem: vi.fn(),
    findLinkedForItem: vi.fn(),
    setSavedKeys: vi.fn(),
    claimCurationReport: vi.fn(),
};
export const allowance = { stateOf: vi.fn(), admit: vi.fn() };
export const createJob = vi.fn<ParseJobsDalPort['createJob']>();

interface Answer {
    readonly status: number;
    readonly body: unknown;
}

export interface AnswersApp {
    /**
     * Send one request as a cook and read the whole answer.
     *
     * @sideEffect Calls the app over HTTP.
     */
    readonly send: (method: string, path: string, body?: unknown, as?: string) => Promise<Answer>;
    /**
     * Read the source record table once through the app's own database handle, which the transaction also hands out.
     *
     * @sideEffect Sends a statement to the database double.
     */
    readonly plantSourceRecordRead: () => Promise<unknown>;
    /** @sideEffect Stops the app and the food fake. */
    readonly close: () => Promise<void>;
}

/** @sideEffect Starts the app and the food fake. */
export async function bootAnswersApp(): Promise<AnswersApp> {
    const food = await startFoodFake();
    food.foods.set('R-basil', { name: 'Basil', status: 'RESOLVED', caloriesPer100g: 23 });
    food.foods.set('F-whole', { name: 'Whole milk', status: 'RESOLVED', caloriesPer100g: 61 });

    const booted = await bootMockedRecipeApp({
        foodServiceUrl: food.origin,
        doubles: [
            {
                provide: PgPoolProvider,
                useValue: { query: refuse, connect: noConnection, end: () => Promise.resolve() },
            },
            recipesDalDouble({
                findOwnerHiddenFacts: noOwnerHiddenFacts,
                create: createRecipe,
                update: updateRecipe,
                setVisibility,
                findById: (id: string) => Promise.resolve(id === RECIPE_ID ? readableAggregateOf(stored) : undefined),
                findRowById: () => Promise.resolve(readableAggregateOf(stored).recipe),
                lockSlotFacts: () => Promise.resolve(lockedFactsOf(stored.recipe)),
                lockAndCountPrivateSlots: () => Promise.resolve(0),
                privateFoodLines: () => Promise.resolve([]),
                clearPublicFoodOwners: () => Promise.resolve(undefined),
                findNutritionInputs: () => Promise.resolve([]),
                // Read at call time, after the boot: a write gets the app's own database handle as its transaction.
                transaction: (work) => work(booted.app.get<RecipeTx>(DrizzleProvider)),
            }),
            {
                provide: RecipeSourceEvidenceDal,
                useValue: { insert: () => Promise.resolve(), list: () => Promise.resolve([]) },
            },
            {
                provide: VERSIONS_DAL,
                useValue: {
                    createSnapshot: () => Promise.resolve(makeVersionRow({ recipeId: RECIPE_ID })),
                    findVersionsBeyondRetention: () => Promise.resolve([]),
                    findByRecipeAndVersion: findVersion,
                },
            },
            {
                provide: FoodLookupsDal,
                useValue: { findByIds: () => Promise.resolve(new Map([[BASIL.lookupId, BASIL]])) },
            },
            {
                provide: IngredientsService,
                useValue: { createFreeformOnce: () => Promise.resolve({ id: BASIL.lookupId }) },
            },
            { provide: RECIPE_IMPORTS_DAL, useValue: imports },
            { provide: RECIPE_IMPORT_ITEMS_DAL, useValue: items },
            { provide: RECIPE_IMPORT_LINES_DAL, useValue: lines },
            { provide: ImportAllowanceDal, useValue: allowance },
            { provide: PRIVATE_SLOTS, useValue: UNLIMITED_PRIVATE_SLOTS },
            {
                provide: RECIPE_LINE_VERIFICATIONS_DAL,
                useValue: {
                    findBandsByKeys: () => Promise.resolve(new Map()),
                    findExistingKeys: () => Promise.resolve(new Set()),
                    findExhaustedKeys: () => Promise.resolve(new Set()),
                    findBudgetSpentKeys: () => Promise.resolve(new Set()),
                },
            },
            {
                provide: PARSE_JOBS_DAL,
                useValue: {
                    createJob,
                    findCopyForwardCandidates: () => Promise.resolve([]),
                    correctionsChangedAt: () => Promise.resolve(null),
                },
            },
            { provide: PARSE_JOB_QUEUE, useValue: { enqueue: () => Promise.resolve() } },
        ],
    });
    const database = booted.app.get<RecipeDrizzle>(DrizzleProvider);

    return {
        send: (method, path, body, as = COOK) =>
            asPrincipal(as, async () => {
                const response = await fetch(`${booted.baseUrl}/api/v1${path}`, {
                    method,
                    headers: { 'content-type': 'application/json', authorization: bearerFor(as) },
                    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                });
                const received: unknown = await response.json();

                return { status: response.status, body: received };
            }),
        plantSourceRecordRead: () => database.select().from(recipeSourceRecords),
        close: async () => {
            await booted.close();
            await food.close();
        },
    };
}
