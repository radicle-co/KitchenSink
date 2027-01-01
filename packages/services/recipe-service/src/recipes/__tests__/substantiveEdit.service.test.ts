/**
 * T049-test — unit tests for substantive-edit detection on {@link RecipesService.update}.
 *
 * C-004 / FR-005: a change to INGREDIENTS or STEPS is a *substantive* edit and flips
 * `hasSubstantiveEdit` to `true` (and, once true, it stays true). Changes to ONLY metadata
 * (title/description/tags/cuisine/times/servings/dietaryFlags) are NOT substantive and must never flip
 * the flag. Detection compares the incoming patch against the existing aggregate; no database is
 * involved (a fake DAL captures what the service asks the DAL to persist).
 */
import { describe, it, expect, vi } from 'vitest';

import { RecipesService } from '../recipes.service.js';
import type { RecipesDal, RecipeAggregate } from '../dal/recipes.dal.js';
import { makeRecipeRow, makeRecipeStepRow, makeIngredientLineRow } from '../../__fixtures__/index.js';
import type { UpdateRecipeDto } from '../dto/updateRecipe.dto.js';
import type { Principal } from '../../auth/principal.js';
import { FAKE_TX } from '../__fixtures__/recipesDal.fixture.js';
import type { RecipeTx } from '../../database/unitOfWork.js';
import { fakeRecipesDal as sharedFakeRecipesDal } from '../__fixtures__/recipesDal.fixture.js';
import { makeRecipesService } from '../__fixtures__/recipesService.fixture.js';
import {
    fakeFoodLookupsDal,
    makeRootArm,
    makeUnresolvedArm,
} from '../../ingredients/__fixtures__/foodLookups.fixture.js';

/**
 * A `FoodNutritionGateway` double for suites that are NOT about nutrition (U10).
 *
 * It answers `absent` — the honest degrade shape — rather than fabricating numbers, so a suite that starts
 * depending on nutrition fails loudly here instead of quietly asserting invented values.
 */
const nutritionGatewayDouble = {
    lookup: async (_caller: unknown, ids: readonly string[]) => ({ byFoodId: new Map(), unansweredIds: new Set(ids) }),
} as never;

const OWNER = '01J000000000000000000FREE0';
const OWNER_PRINCIPAL: Principal = {
    userId: OWNER,
    sub: 'user_clerk',
    scopes: [],
    permissions: [],
    roles: [],
    principalKind: 'real',
    containment: 'enforce',
};
const INGREDIENT_ID = '00000000-0000-4000-8000-0000000000ff';

/** An existing aggregate: one step ("Mix") and one ingredient line (qty 1, unit "unit"). */
function existingAggregate(overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {}): RecipeAggregate {
    const recipe = makeRecipeRow({ id: 'r-1', ownerId: OWNER, currentVersion: 1, ...overrides });

    return {
        recipe,
        steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Mix', timerSeconds: null })],
        ingredients: [
            makeIngredientLineRow({
                recipeId: recipe.id,
                foodLookupId: INGREDIENT_ID,
                quantity: '1',
                unit: 'unit',
                displayText: null,
                sortOrder: 0,
            }),
        ],
    };
}

function fakeDal(
    existing: RecipeAggregate,
    updateResult: RecipeAggregate,
): { dal: RecipesDal; update: ReturnType<typeof vi.fn> } {
    const update = vi.fn().mockResolvedValue(updateResult);
    const shared = sharedFakeRecipesDal({ findById: vi.fn().mockResolvedValue(existing) });
    const dal = {
        create: vi.fn(),
        findById: vi.fn().mockResolvedValue(existing),
        findAll: vi.fn(),
        update,
        softDelete: vi.fn(),
        setVisibility: vi.fn(),
        // ADR-0029 section 4: no private foods in the database by default.
        privateFoodLines: vi.fn(async () => []),
        // An edit of a PUBLISHED recipe reads its facts under the row lock (the statement rule): the shared double reads the same row.
        lockSlotFacts: shared.lockSlotFacts.bind(shared),
        findOwnerHiddenFacts: () => Promise.resolve({ ownerHeldFromReaders: false, hasCookSourceEvidence: false }),
        transaction: vi.fn(async (fn: (tx: RecipeTx) => Promise<unknown>) => fn(FAKE_TX)),
    } as unknown as RecipesDal;

    return { dal, update };
}

function service(dal: RecipesDal): RecipesService {
    return makeRecipesService({
        dal: dal,
        foodNutrition: nutritionGatewayDouble,
    });
}

describe('RecipesService.update — substantive-edit detection', () => {
    it('does NOT flip hasSubstantiveEdit for a metadata-only patch (title)', async () => {
        const existing = existingAggregate();
        const { dal, update } = fakeDal(existing, existing);
        const patch: UpdateRecipeDto = { expectedVersion: 1, title: 'Renamed', cuisine: 'thai', tags: ['x'] };

        await service(dal).update(OWNER_PRINCIPAL, 'r-1', patch, undefined);

        expect(update).toHaveBeenCalledTimes(1);
        expect(update.mock.calls[0]?.[1]).not.toHaveProperty('hasSubstantiveEdit', true);
    });

    it('flips hasSubstantiveEdit to true when STEPS change', async () => {
        const existing = existingAggregate();
        const { dal, update } = fakeDal(existing, existing);
        const patch: UpdateRecipeDto = { expectedVersion: 1, steps: [{ instruction: 'Simmer for a while' }] };

        await service(dal).update(OWNER_PRINCIPAL, 'r-1', patch, undefined);

        expect(update.mock.calls[0]?.[1]).toMatchObject({ hasSubstantiveEdit: true });
    });

    it('flips hasSubstantiveEdit to true when INGREDIENTS change (quantity)', async () => {
        const existing = existingAggregate();
        const { dal, update } = fakeDal(existing, existing);
        const patch: UpdateRecipeDto = {
            expectedVersion: 1,
            ingredients: [{ ingredientId: INGREDIENT_ID, quantity: { kind: 'exact', value: 3 }, unit: 'unit' }],
        };

        await service(dal).update(OWNER_PRINCIPAL, 'r-1', patch, undefined);

        expect(update.mock.calls[0]?.[1]).toMatchObject({ hasSubstantiveEdit: true });
    });

    it('does NOT flip when the submitted steps + ingredients are identical to the existing ones', async () => {
        const existing = existingAggregate();
        const { dal, update } = fakeDal(existing, existing);
        const patch: UpdateRecipeDto = {
            expectedVersion: 1,
            steps: [{ instruction: 'Mix' }],
            ingredients: [{ ingredientId: INGREDIENT_ID, quantity: { kind: 'exact', value: 1 }, unit: 'unit' }],
        };

        await service(dal).update(OWNER_PRINCIPAL, 'r-1', patch, undefined);

        expect(update.mock.calls[0]?.[1]).not.toHaveProperty('hasSubstantiveEdit', true);
    });

    it('leaves an already-substantive recipe substantive on a metadata-only patch (never sets false)', async () => {
        const existing = existingAggregate({ hasSubstantiveEdit: true });
        const { dal, update } = fakeDal(existing, existing);
        const patch: UpdateRecipeDto = { expectedVersion: 1, title: 'Renamed again' };

        await service(dal).update(OWNER_PRINCIPAL, 'r-1', patch, undefined);

        expect(update.mock.calls[0]?.[1]).not.toHaveProperty('hasSubstantiveEdit', false);
    });
});

/**
 * A settle moves a shared failure's lines to the bound food and mints no version (plan 002 R13). A save built from a
 * read taken before it still names the failure. Stored as sent, it would move the line back AND flip
 * `hasSubstantiveEdit` — the C-004 gate that lets a premium cook make an imported public recipe private.
 */
describe('RecipesService.update — a stale save after a settle', () => {
    const SETTLED_ID = '00000000-0000-4000-8000-0000000000aa';

    it('⛔ stores the line on the settle target and is NOT a substantive edit', async () => {
        const existing = existingAggregate();
        const { dal, update } = fakeDal(existing, existing);
        const lookups = fakeFoodLookupsDal(
            makeRootArm({ lookupId: INGREDIENT_ID }),
            makeUnresolvedArm({
                lookupId: SETTLED_ID,
                failure: {
                    reasonCode: 'awaiting_source',
                    status: 'PENDING',
                    foodHandleId: 'handle-1',
                    settledLookupId: INGREDIENT_ID,
                },
            }),
        );
        const patch: UpdateRecipeDto = {
            expectedVersion: 1,
            title: 'Renamed',
            steps: [{ instruction: 'Mix' }],
            ingredients: [{ ingredientId: SETTLED_ID, quantity: { kind: 'exact', value: 1 }, unit: 'unit' }],
        };

        await makeRecipesService({ dal, foodNutrition: nutritionGatewayDouble, lookups }).update(
            OWNER_PRINCIPAL,
            'r-1',
            patch,
            undefined,
        );

        const written = update.mock.calls[0]?.[1] as { ingredients?: readonly { foodLookupId: string }[] };

        expect(written).not.toHaveProperty('hasSubstantiveEdit', true);
        expect(written.ingredients?.map((line) => line.foodLookupId)).toStrictEqual([INGREDIENT_ID]);
    });
});
