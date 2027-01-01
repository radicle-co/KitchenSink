/**
 * The order of the locking statements of a create's transaction, over the booted app with its database MOCKED
 * (`docs/CODING_STANDARDS.md` §7.1a): the app's own import advance, `RecipesService` and repositories over a stand-in for
 * the Drizzle client that records each read and lock. The stand-in answers a free cook at the private limit, so a create
 * stops right after its locks with `PRIVATE_SLOTS_FULL`. The advance's earlier reads are stubbed on the app's instances.
 *
 * That PostgreSQL ends no deadlock under this order is the LOCAL e2e tier's (`tests/e2e/import/importSave.e2e.test.ts`).
 */
import 'reflect-metadata';

import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADVISORY_LOCK_CLASSES } from '@kitchensink/db-schema-guard';
import { RecipeErrorCode, RecipeVisibility } from '@kitchensink/recipe-core';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { AuthorHandlesDal } from '../../../src/authors/dal/authorHandles.dal.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import type { FoodLookupArm } from '../../../src/database/schema/foodLookupArm.js';
import { recipeImportItems, recipeImports, recipes } from '../../../src/database/schema/index.js';
import {
    IMPORT_ID,
    makeHeader,
    makeImportView,
    makeIngredient,
    makeItem,
    makeLine,
    makePrincipal,
} from '../../../src/import/__fixtures__/importFixtures.js';
import type { RecipeImportItemsDal } from '../../../src/import/dal/recipeImportItems.dal.js';
import type { RecipeImportLinesDal } from '../../../src/import/dal/recipeImportLines.dal.js';
import type { RecipeImportsDal } from '../../../src/import/dal/recipeImports.dal.js';
import {
    RECIPE_IMPORT_ITEMS_DAL,
    RECIPE_IMPORT_LINES_DAL,
    RECIPE_IMPORTS_DAL,
} from '../../../src/import/import.tokens.js';
import { ImportAdvanceService } from '../../../src/import/importAdvance.service.js';
import { ImportLineView } from '../../../src/import/importLineView.js';
import { ImportViewBuilder } from '../../../src/import/importView.builder.js';
import { PRIVATE_SLOTS, type PrivateSlotsPort } from '../../../src/import/privateSlots.port.js';
import { IngredientsService } from '../../../src/ingredients/ingredients.service.js';
import { CallerToken } from '../../../src/auth/CallerToken.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import { FREE_PRIVATE_SLOT_LIMIT as LIMIT } from '../../../src/recipes/domain/privateSlotPolicy.js';
import type { CreateRecipeDto } from '../../../src/recipes/dto/createRecipe.dto.js';
import { RecipesService } from '../../../src/recipes/recipes.service.js';
import { startFoodFake, type FoodFake } from '../../../tests/support/foodFake.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const BASIL = {
    kind: 'root',
    lookupId: '00000000-0000-4000-8000-00000000f101',
    foodId: 'R-basil',
    foodOwnerId: null,
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
} satisfies FoodLookupArm;

const DTO: CreateRecipeDto = {
    title: 'Pesto',
    cuisine: 'Italian',
    visibility: RecipeVisibility.PRIVATE,
    servings: 2,
    prepTimeMinutes: 5,
    cookTimeMinutes: 0,
    totalTimeMinutes: 5,
    ingredients: [{ ingredientId: BASIL.lookupId, quantity: { kind: 'exact', value: 1 }, unit: 'cup' }],
    steps: [{ instruction: 'Blend.' }],
};

/** What reached the database, in order: each read with the row lock it asked for, each raw statement, and the byline. */
const taken: string[] = [];

const NAMES = new Map<unknown, string>([
    [recipeImports, 'header'],
    [recipeImportItems, 'item'],
    [recipes, 'private count'],
]);

const database = {
    select: () => ({
        from: (table: unknown) => ({
            where: () => {
                const name = NAMES.get(table) ?? 'another table';
                const rows = table === recipes ? [{ used: LIMIT }] : [];

                return {
                    for: (strength: string) => {
                        taken.push(`${name} for ${strength}`);

                        return Promise.resolve(rows);
                    },
                    then: (resolve: (value: unknown[]) => void) => {
                        taken.push(name);
                        resolve(rows);
                    },
                };
            },
        }),
    }),
    execute: (statement: SQL) => {
        const { sql: text, params } = new PgDialect().sqlToQuery(statement);
        const isSlotLock =
            text.includes('pg_advisory_xact_lock') && params.includes(ADVISORY_LOCK_CLASSES.recipePrivateSlots);

        taken.push(isSlotLock ? 'slot lock' : text);

        return Promise.resolve({ rows: [] });
    },
    transaction: (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => work(database),
};

let food: FoodFake;
let booted: BootedServiceApp;

beforeAll(async () => {
    food = await startFoodFake();
    food.foods.set('R-basil', { name: 'Basil', status: 'RESOLVED', caloriesPer100g: 23 });
    booted = await bootMockedRecipeApp({
        foodServiceUrl: food.origin,
        doubles: [
            { provide: DrizzleProvider, useValue: database },
            {
                provide: AuthorHandlesDal,
                useValue: {
                    findByline: () => {
                        taken.push('byline');

                        return Promise.resolve(undefined);
                    },
                },
            },
            {
                provide: FoodLookupsDal,
                useValue: { findByIds: () => Promise.resolve(new Map([[BASIL.lookupId, BASIL]])) },
            },
        ],
    });
});

beforeEach(() => {
    taken.length = 0;
});

afterEach(() => {
    vi.restoreAllMocks();
});

afterAll(async () => {
    await booted.close();
    await food.close();
});

/** One advance of an import whose single item is ready to save. */
async function advanceOneReadyItem(): Promise<void> {
    const imports = booted.app.get<RecipeImportsDal>(RECIPE_IMPORTS_DAL);
    const items = booted.app.get<RecipeImportItemsDal>(RECIPE_IMPORT_ITEMS_DAL);
    const lines = booted.app.get<RecipeImportLinesDal>(RECIPE_IMPORT_LINES_DAL);
    const line = makeLine({ review: null, verificationKey: null });

    vi.spyOn(imports, 'findHeader').mockResolvedValue(makeHeader({ visibility: 'private' }));
    vi.spyOn(imports, 'touch').mockResolvedValue(undefined);
    vi.spyOn(items, 'payUnpaid').mockResolvedValue({ kind: 'nothing' });
    vi.spyOn(items, 'findNeedingJob').mockResolvedValue([]);
    vi.spyOn(items, 'findParsing').mockResolvedValue([]);
    // The fake counts the cook's private slots as full, so the save stops there and the item is put off.
    vi.spyOn(items, 'deferItem').mockResolvedValue(undefined);
    vi.spyOn(items, 'findSaveCandidates').mockResolvedValue([
        makeItem({
            stage: 'matched',
            matchedAt: new Date(Date.now() - 60_000),
            allowanceSpentAt: new Date(),
            statementKind: 'authored',
            payload: {
                title: 'Soup',
                cuisine: 'French',
                servings: 4,
                prepTimeMinutes: 5,
                cookTimeMinutes: 20,
                totalTimeMinutes: 25,
                ingredientLines: ['2 cups whole milk'],
                steps: [{ instruction: 'Heat.' }],
            },
        }),
    ]);
    vi.spyOn(lines, 'findForItem').mockResolvedValue([line]);
    vi.spyOn(booted.app.get(ImportLineView), 'matchesOf').mockResolvedValue(
        new Map([
            [
                line.id,
                {
                    state: 'confident',
                    reason: 'exactName',
                    proposed: { kind: 'root', id: BASIL.foodId, name: 'Basil' },
                    candidates: [],
                },
            ],
        ]),
    );
    vi.spyOn(booted.app.get(IngredientsService), 'addByRef').mockResolvedValue(
        makeIngredient({ id: BASIL.lookupId, foodId: BASIL.foodId }),
    );
    vi.spyOn(booted.app.get<PrivateSlotsPort>(PRIVATE_SLOTS), 'hasAvailable').mockResolvedValue(true);
    vi.spyOn(booted.app.get(ImportViewBuilder), 'build').mockResolvedValue(makeImportView());

    await booted.app
        .get(ImportAdvanceService)
        .advance(makePrincipal(), CallerToken.fromAuthorizationHeader('Bearer cook-token'), IMPORT_ID);
}

describe('the locks of a create’s transaction, as statements', () => {
    it('⛔ an import’s save takes the byline, then its header, then its item, then the slot lock', async () => {
        await advanceOneReadyItem();

        expect(taken).toStrictEqual([
            'byline',
            'header for no key update',
            'item for update',
            'slot lock',
            'private count',
        ]);
    });

    it('⛔ a create that is no import asks for neither import lock', async () => {
        await expect(booted.app.get(RecipesService).create(makePrincipal(), DTO, undefined)).rejects.toMatchObject({
            code: RecipeErrorCode.PRIVATE_SLOTS_FULL,
        });

        expect(taken).toStrictEqual(['byline', 'slot lock', 'private count']);
    });
});
