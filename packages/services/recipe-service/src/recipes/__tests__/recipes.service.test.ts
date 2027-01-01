/**
 * T025-test / T033-test — unit tests for {@link RecipesService} over a fake {@link RecipesDal}.
 *
 * Pins the domain rules the DAL delegates upward: response shaping (persistence row → `Recipe` wire
 * contract), owner-only mutation authorization (`NOT_OWNER`), public-read allowance, tombstone →
 * `RECIPE_NOT_FOUND`, pagination `hasMore`, and the T033 optimistic-concurrency check
 * (`VERSION_CONFLICT` with `details.currentVersion`). No database is involved.
 */
import { HttpException } from '@nestjs/common';
import { afterEach, describe, it, expect, vi } from 'vitest';

import { RecipeErrorCode, recipeIngredientViewSchema, RecipeVisibility } from '@kitchensink/recipe-core';

import { RecipesService } from '../recipes.service.js';
import { FREE_PRIVATE_SLOT_LIMIT } from '../domain/privateSlotPolicy.js';
import { CURATOR_IMPORT_SCOPE } from '../recipes.schema.js';
import type { RecipesDal, RecipeAggregate } from '../dal/recipes.dal.js';
import type { IngredientRow } from '../../database/schema/index.js';
import type { FoodLookupsDal } from '../../ingredients/dal/foodLookups.dal.js';
import {
    fakeFoodLookupsDal,
    makeRootArm,
    makeUnresolvedArm,
} from '../../ingredients/__fixtures__/foodLookups.fixture.js';
import type { RatingsDal } from '../../ratings/dal/ratings.dal.js';
import { isRecipeDomainError } from '../recipe.error.js';
import {
    makeIngredientLineRow,
    makeRecipePhotoRow,
    makeRecipeRow,
    makeRecipeStepRow,
    PUBLIC_CONFIRMATION_AS_SHOWN,
} from '../../__fixtures__/index.js';
import type { PhotosDal } from '../../photos/dal/photos.dal.js';
import { makeFakeVersionsService } from '../__fixtures__/versions.fixture.js';
import { RECIPE_PHOTOS_CDN } from '../__fixtures__/photosDal.fixture.js';
import { fakeRatingsDal } from '../__fixtures__/ratingsDal.fixture.js';
import type { CreateRecipeDto } from '../dto/createRecipe.dto.js';
import type { RecipeIngredientInputDto } from '../dto/createRecipe.dto.js';
import type { UpdateRecipeDto } from '../dto/updateRecipe.dto.js';
import type { Principal } from '../../auth/principal.js';
import { lockedFactsOf } from '../__fixtures__/lockedRecipeFacts.fixture.js';
import { fakeRecipesDal, FAKE_TX } from '../__fixtures__/recipesDal.fixture.js';
import { makeRecipesService } from '../__fixtures__/recipesService.fixture.js';
import { permissiveFoodIdOf } from '../__fixtures__/recipeDetailAssembler.fixture.js';
import { RecipeDetailAssembler } from '../recipeDetail.assembler.js';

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
const OTHER = '01J00000000000000000OTHER0';

/** A verified principal keyed on `userId` (the owner key). `roles: ['premium']` marks premium-tier. */
function principal(overrides: Partial<Principal> = {}): Principal {
    return {
        userId: OWNER,
        sub: 'user_clerk_free',
        scopes: [],
        permissions: [],
        roles: [],
        principalKind: 'real',
        containment: 'enforce',
        ...overrides,
    };
}

/** A signed test principal on an ENFORCING stage (ADR-0040) — premium, so C-004 alone would allow private. */
function containedTestPrincipal(): Principal {
    return principal({ roles: ['premium'], principalKind: 'test', containment: 'enforce' });
}

/** The code a thrown `apiError` carries, or `undefined` for anything else. */
function apiErrorCode(error: unknown): string | undefined {
    if (!(error instanceof HttpException)) {
        return undefined;
    }

    const body = error.getResponse();

    return typeof body === 'object' && body !== null && 'code' in body ? String(body.code) : undefined;
}

/** A premium principal — carries the `premium` role the C-004 policy keys on (`isPremiumPrincipal`). */
function premiumPrincipal(overrides: Partial<Principal> = {}): Principal {
    return principal({ roles: ['premium'], ...overrides });
}

/**
 * A stored recipe with one step and NO lines. A published one is therefore below the publish floor, so an update test
 * that is not about the floor uses {@link publishable} instead.
 */
function aggregate(overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {}): RecipeAggregate {
    const recipe = makeRecipeRow({ id: 'r-1', ownerId: OWNER, ...overrides });

    return {
        recipe,
        steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Mix' })],
        ingredients: [],
    };
}

/** A stored recipe that meets the publish floor: a cuisine (the row default), a line and a step. */
function publishable(overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {}): RecipeAggregate {
    const base = aggregate(overrides);

    return { ...base, ingredients: [makeIngredientLineRow({ recipeId: base.recipe.id })] };
}

/** The line id every {@link CREATE_DTO} line names. */
const LINE_LOOKUP_ID = '00000000-0000-4000-8000-0000000000ff';

/**
 * Construct the service over the fixture's permissive bindings (every binding is a shared root food food names
 * "Onion"). `ratingsDal` defaults to an unrated-viewer stub; pass a `fakeRatingsDal(stars)` to exercise the
 * `viewerRating` path.
 */
function newService(dal: RecipesDal, ratingsDal: RatingsDal = fakeRatingsDal()): RecipesService {
    return makeRecipesService({
        dal: dal,
        ratingsDal: ratingsDal,
        foodNutrition: nutritionGatewayDouble,
    });
}

/** Capture the error a rejected promise throws, or fail if it resolves. */
async function catchError(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }

    throw new Error('Expected the promise to reject, but it resolved.');
}

const CREATE_DTO: CreateRecipeDto = {
    publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
    title: 'Soup',
    // A published create needs a cuisine (the publish policy); the body defaults to published.
    cuisine: 'Thai',
    servings: 2,
    prepTimeMinutes: 5,
    cookTimeMinutes: 10,
    totalTimeMinutes: 15,
    ingredients: [{ ingredientId: LINE_LOOKUP_ID, quantity: { kind: 'exact', value: 1 } }],
    steps: [{ instruction: 'Mix' }],
};

const LIMIT = FREE_PRIVATE_SLOT_LIMIT;

describe('RecipesService.create', () => {
    it('delegates to the DAL with the derived ingredientNamesText and maps the wire response', async () => {
        const created = aggregate();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(created) });
        const service = newService(dal);

        const response = await service.create(principal(), CREATE_DTO, undefined);

        expect(dal.create).toHaveBeenCalledWith(
            expect.objectContaining({
                ownerId: OWNER,
                title: 'Soup',
                ingredientNamesText: 'Onion',
                visibility: 'public',
            }),
            FAKE_TX,
        );
        expect(response).toMatchObject({
            id: 'r-1',
            ownerId: OWNER,
            currentVersion: created.recipe.currentVersion,
            ingredients: [],
            steps: [{ stepNumber: 1, instruction: 'Mix' }],
        });
        expect(typeof response.createdAt).toBe('string');
    });

    it('defaults visibility to public when the DTO omits it (free-tier)', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        // CREATE_DTO carries no `visibility`.
        await newService(dal).create(principal(), CREATE_DTO, undefined);

        expect(dal.create).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'public' }), FAKE_TX);
    });

    it('records a version snapshot of the created recipe (FR-007b history populates)', async () => {
        const created = aggregate({ currentVersion: 1 });
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(created) });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        await service.create(principal(), CREATE_DTO, undefined);

        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({
                recipeId: created.recipe.id,
                versionNumber: created.recipe.currentVersion,
                createdBy: OWNER,
                snapshot: expect.objectContaining({
                    version: created.recipe.currentVersion,
                    title: created.recipe.title,
                }),
            }),
            FAKE_TX,
        );
    });

    it('denormalizes the author handle from the token claims onto the recipe + version (W8-a.2)', async () => {
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ currentVersion: 1 })) });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        // A principal carrying first/last-name claims → deriveDisplayName → "Ada Lovelace".
        await service.create(principal({ firstName: 'Ada', lastName: 'Lovelace' }), CREATE_DTO, undefined);

        expect(dal.create).toHaveBeenCalledWith(
            expect.objectContaining({ authorDisplayName: 'Ada Lovelace' }),
            FAKE_TX,
        );
        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ editorDisplayName: 'Ada Lovelace' }),
            FAKE_TX,
        );
    });

    // Plan 2026-10-15-010 D8: the read model — identity's latest byline, applied by the handle-sync consumer — wins
    // over a token claim up to a minute stale, and it is read INSIDE the write's transaction (FOR SHARE), so a
    // fan-out either waits for this write or sees it.
    it('stores the READ MODEL’s byline, read inside the write’s transaction, over the token claims', async () => {
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ currentVersion: 1 })) });
        const findByline = vi.fn().mockResolvedValue({ displayName: 'Chef Ada', username: 'ada_cooks' });
        const service = makeRecipesService({
            dal,
            versions,
            foodNutrition: nutritionGatewayDouble,
            authorHandles: { findByline },
        });

        await service.create(
            principal({ firstName: 'Ada', lastName: 'Lovelace', username: 'ada' }),
            CREATE_DTO,
            undefined,
        );

        expect(findByline).toHaveBeenCalledWith(OWNER, FAKE_TX);
        expect(dal.create).toHaveBeenCalledWith(
            expect.objectContaining({ authorDisplayName: 'Chef Ada', authorUsername: 'ada_cooks' }),
            FAKE_TX,
        );
        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ editorDisplayName: 'Chef Ada', editorUsername: 'ada_cooks' }),
            FAKE_TX,
        );
    });

    it('falls back to the token’s username when the read model has no row yet', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ currentVersion: 1 })) });
        const service = makeRecipesService({
            dal,
            foodNutrition: nutritionGatewayDouble,
            authorHandles: { findByline: vi.fn().mockResolvedValue(undefined) },
        });

        await service.create(
            principal({ firstName: 'Ada', lastName: 'Lovelace', username: 'ada' }),
            CREATE_DTO,
            undefined,
        );

        expect(dal.create).toHaveBeenCalledWith(
            expect.objectContaining({ authorDisplayName: 'Ada Lovelace', authorUsername: 'ada' }),
            FAKE_TX,
        );
    });

    it('omits the author handle when the claims yield no derivable name (→ column NULL) (W8-a.2)', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        // The default principal carries no first/last name.
        await newService(dal).create(principal(), CREATE_DTO, undefined);

        const createArg = (dal.create as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0];
        expect(createArg).not.toHaveProperty('authorDisplayName');
    });

    it('captures the FULL recipe content in the snapshot (faithful for restore)', async () => {
        const recipe = makeRecipeRow({
            id: 'r-9',
            ownerId: OWNER,
            currentVersion: 3,
            title: 'Full Recipe',
            description: 'A complete one',
            servings: 4,
            prepTimeMinutes: 7,
            cookTimeMinutes: 11,
        });
        const created: RecipeAggregate = {
            recipe,
            steps: [makeRecipeStepRow({ recipeId: 'r-9', stepNumber: 1, instruction: 'Chop', timerSeconds: 30 })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: 'r-9',
                    foodLookupId: LINE_LOOKUP_ID,
                    quantity: '2.5',
                    unit: 'cup',
                    displayText: 'diced',
                    sortOrder: 0,
                    userCalories: '40',
                }),
            ],
        };
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(created) });

        await makeRecipesService({
            dal: dal,
            // The line is a name the cook declared: the snapshot freezes it, and marks it as the cook's own.
            lookups: fakeFoodLookupsDal(makeUnresolvedArm({ lookupId: LINE_LOOKUP_ID, failure: { name: 'Onion' } })),
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        }).create(principal(), CREATE_DTO, undefined);

        // Exact snapshot: every mapped field is pinned (numeric coercion, the `?? ''`/`?? 1` fallbacks,
        // and the conditional inclusion of displayText/timerSeconds/userCalories with null siblings
        // OMITTED). A mutation to any single mapping breaks this equality.
        const snapshot = (versions.createSnapshot as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].snapshot;
        expect(snapshot).toEqual({
            version: 3,
            title: 'Full Recipe',
            description: 'A complete one',
            servings: 4,
            prepTimeMinutes: 7,
            cookTimeMinutes: 11,
            steps: [
                { id: created.steps[0]!.id, recipeId: 'r-9', stepNumber: 1, instruction: 'Chop', timerSeconds: 30 },
            ],
            ingredients: [
                {
                    id: created.ingredients[0]!.id,
                    recipeId: 'r-9',
                    ingredientId: LINE_LOOKUP_ID,
                    quantity: { kind: 'exact', value: 2.5 },
                    unit: 'cup',
                    displayText: 'diced',
                    sortOrder: 0,
                    ingredientName: 'Onion',
                    isUserEntered: true,
                    userCalories: 40,
                },
            ],
        });
    });

    it('takes the same snapshot of a recipe whose cook erased their account (0104)', async () => {
        const snapshotOf = async (authorErased: boolean): Promise<unknown> => {
            const versions = makeFakeVersionsService();
            const createSnapshot = vi.spyOn(versions, 'createSnapshot');
            const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ authorErased })) });

            await makeRecipesService({ dal, versions, foodNutrition: nutritionGatewayDouble }).create(
                principal(),
                CREATE_DTO,
                undefined,
            );

            return createSnapshot.mock.calls[0][0].snapshot;
        };

        expect(await snapshotOf(true)).toStrictEqual(await snapshotOf(false));
    });

    it('takes the same snapshot whatever the media key of the recipe is', async () => {
        const snapshotOf = async (mediaKey: string): Promise<unknown> => {
            const versions = makeFakeVersionsService();
            const createSnapshot = vi.spyOn(versions, 'createSnapshot');
            const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ mediaKey })) });

            await makeRecipesService({ dal, versions, foodNutrition: nutritionGatewayDouble }).create(
                principal(),
                CREATE_DTO,
                undefined,
            );

            return createSnapshot.mock.calls[0][0].snapshot;
        };

        expect(await snapshotOf('3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f')).toStrictEqual(
            await snapshotOf('7b0f6f0e-2a5a-4c1d-9b6e-1f2a3b4c5d6e'),
        );
    });

    it('⛔ FAILS the create when the version row cannot be written', async () => {
        // ⚠️ REWRITTEN (owner ruling 2026-09-06). This asserted the opposite — that a snapshot failure was
        // swallowed so the create still returned 201 — on the reasoning that "the recipe has already
        // committed, so a snapshot failure must NOT fail the user's save". That reasoning was accurate and
        // was the defect: a recipe saved with a silent hole in its history, reported to the client as
        // success. The stated safety net ("the reconciliation/worker path backstops a missed row") did not
        // exist — `archiveSweeper` reads FROM the outbox and nothing reconstructs a missing version row.
        //
        // The old coverage did not move elsewhere; the behaviour it protected is gone deliberately. What
        // replaces it is `__tests__/integration/versions/snapshotAtomicity.integration.test.ts`, which
        // proves against a real database that the recipe row does not survive either — the half a mocked
        // test cannot see, and the half that makes the reported failure honest.
        const versions = makeFakeVersionsService();

        versions.createSnapshot = vi.fn().mockRejectedValue(new Error('version row refused'));

        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        await expect(service.create(principal(), CREATE_DTO, undefined)).rejects.toThrow('version row refused');
    });

    // C-004 / FR-003 (ADV-3), REWRITTEN for ADR-0073. This used to prove a free-tier caller can never persist `private`
    // (rejected with INVALID_VISIBILITY). A free cook may now hold the free limit of private recipes, so what it
    // proves is the SAME
    // mutation guard at the new boundary: remove the gate and a free cook with no slot left persists a private row over the limit.
    // The full slot truth table lives in `recipes.service.privateSlots.test.ts`.
    it('rejects a free-tier caller with NO slot left with PRIVATE_SLOTS_FULL and never writes the row', async () => {
        const dal = fakeRecipesDal({ create: vi.fn(), lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT) });

        const error = await catchError(
            newService(dal).create(principal(), { ...CREATE_DTO, visibility: 'private' }, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        // The gate runs BEFORE the row is written - no over-limit private row is ever persisted.
        expect(dal.create).not.toHaveBeenCalled();
    });

    it('lets a free-tier caller WITH a free slot create a private recipe (ADR-0073 reverses FR-003 "always public")', async () => {
        const dal = fakeRecipesDal({
            create: vi.fn().mockResolvedValue(aggregate({ visibility: 'private' })),
            lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT - 1),
        });

        const response = await newService(dal).create(principal(), { ...CREATE_DTO, visibility: 'private' }, undefined);

        expect(response.visibility).toBe('private');
    });

    it('lets a premium caller create a private recipe', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ visibility: 'private' })) });

        const response = await newService(dal).create(
            premiumPrincipal(),
            {
                ...CREATE_DTO,
                visibility: 'private',
            },
            undefined,
        );

        expect(dal.create).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }), FAKE_TX);
        expect(response.visibility).toBe('private');
    });

    // REWRITTEN for ADR-0073: a premium SCOPE or PERMISSION still must not unlock anything. It used to be proven by an
    // INVALID_VISIBILITY refusal; Premium now means "no count at all", so it is proven by a full cook still being counted.
    it('marks premium off the roles claim alone (a premium scope or permission is still counted against the limit)', async () => {
        const dal = fakeRecipesDal({ create: vi.fn(), lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT) });

        // `premium` sits in scopes and permissions, not roles - the policy keys on roles, so this is free-tier.
        const error = await catchError(
            newService(dal).create(
                principal({ scopes: ['premium'], permissions: ['premium'] }),
                {
                    ...CREATE_DTO,
                    visibility: 'private',
                },
                undefined,
            ),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(dal.create).not.toHaveBeenCalled();
    });
});

describe('RecipesService.create — test-principal containment (ADR-0040)', () => {
    it('⛔ refuses a contained test principal’s PUBLIC create with 403 TEST_PRINCIPAL_CONTAINED, before any write', async () => {
        const dal = fakeRecipesDal({ create: vi.fn() });

        const error = await catchError(
            newService(dal).create(containedTestPrincipal(), { ...CREATE_DTO, visibility: 'public' }, undefined),
        );

        expect(apiErrorCode(error)).toBe('TEST_PRINCIPAL_CONTAINED');
        expect(error instanceof HttpException && error.getStatus()).toBe(403);
        expect(dal.create).not.toHaveBeenCalled();
    });

    it('⛔ treats an OMITTED visibility as the public request it defaults to — no side door', async () => {
        const dal = fakeRecipesDal({ create: vi.fn() });

        const error = await catchError(newService(dal).create(containedTestPrincipal(), CREATE_DTO, undefined));

        expect(apiErrorCode(error)).toBe('TEST_PRINCIPAL_CONTAINED');
        expect(dal.create).not.toHaveBeenCalled();
    });

    it('lets a contained test principal create a PRIVATE recipe — the owner-scoped path stays open', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ visibility: 'private' })) });

        const response = await newService(dal).create(
            containedTestPrincipal(),
            { ...CREATE_DTO, visibility: 'private' },
            undefined,
        );

        expect(response.visibility).toBe('private');
    });

    it('lets a test principal create a PUBLIC recipe where containment is off (sandbox and pr-{N})', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ visibility: 'public' })) });

        const response = await newService(dal).create(
            principal({ principalKind: 'test', containment: 'off' }),
            { ...CREATE_DTO, visibility: 'public' },
            undefined,
        );

        expect(response.visibility).toBe('public');
    });
});

describe('RecipesService.getById', () => {
    it('throws RECIPE_NOT_FOUND when the recipe does not exist', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(undefined) });
        const error = await catchError(
            newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' }),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('throws RECIPE_NOT_FOUND (404, not 403) when a non-owner reads a private recipe (W8-a.4 IDOR)', async () => {
        // A private recipe the caller can't see is indistinguishable from a missing id — a 403 here would
        // confirm the id exists (an existence oracle). getById is the hottest such path.
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'private' })) });
        const error = await catchError(
            newService(dal).getById({ viewerId: OTHER, id: 'r-1', caller: undefined, budget: 'read' }),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it.each([
        ['is not there', undefined],
        ['is closed to the viewer', publishable({ visibility: 'private' })],
    ])('names only the address asked with when the recipe %s', async (_name, found) => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(found) });
        const read = newService(dal).getById({
            viewerId: OTHER,
            id: 'row-1',
            askedAs: 'asked-1',
            caller: undefined,
            budget: 'read',
        });

        await expect(read).rejects.toMatchObject({ message: 'Recipe asked-1 not found.' });
    });

    // A re-read after a write gives no `askedAs`.
    it.each([
        ['is not there', undefined],
        ['is closed to the viewer', publishable({ visibility: 'private' })],
    ])('names the id read when no address was given and the recipe %s', async (_name, found) => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(found) });
        const read = newService(dal).getById({ viewerId: OTHER, id: 'row-1', caller: undefined, budget: 'read' });

        await expect(read).rejects.toMatchObject({ message: 'Recipe row-1 not found.' });
    });

    it('allows a non-owner to read a public recipe', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'public' })) });

        const response = await newService(dal).getById({
            viewerId: OTHER,
            id: 'r-1',
            caller: undefined,
            budget: 'read',
        });

        expect(response.id).toBe('r-1');
    });

    it("includes the VIEWER's own rating as viewerRating, scoped to (recipe, viewer)", async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'public' })) });
        // The viewer (OTHER) has rated this recipe 4 stars.
        const ratingsDal = fakeRatingsDal(4);

        const response = await newService(dal, ratingsDal).getById({
            viewerId: OTHER,
            id: 'r-1',
            caller: undefined,
            budget: 'read',
        });

        expect(response.viewerRating).toBe(4);
        // Viewer-scoping pin: the lookup MUST use the VIEWER's id (OTHER), never the recipe's owner. If the
        // code passed the owner (or any other id), this argument assertion fails — the leak this guards.
        expect(ratingsDal.findStars).toHaveBeenCalledWith('r-1', OTHER);
    });

    it('OMITS viewerRating when the viewer has not rated the recipe (never a fabricated 0)', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'public' })) });
        // Default stub: findStars resolves undefined (viewer has no rating).
        const response = await newService(dal).getById({
            viewerId: OTHER,
            id: 'r-1',
            caller: undefined,
            budget: 'read',
        });

        expect(response.viewerRating).toBeUndefined();
        expect('viewerRating' in response).toBe(false);
    });

    describe('sourceLine is OWNER-ONLY (ADR-0082 §2, transcriptionDisclosure.ts)', () => {
        const PASTED = '2 cups flour, sifted (grandmother’s card)';

        const transcribed = (overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {}): RecipeAggregate => {
            const base = aggregate(overrides);

            return {
                ...base,
                ingredients: [
                    makeIngredientLineRow({
                        recipeId: base.recipe.id,
                        sourceLine: PASTED,
                        sourceLineTranscribedByOwner: true,
                    }),
                    makeIngredientLineRow({ recipeId: base.recipe.id, sourceLine: null, sortOrder: 1 }),
                ],
            };
        };

        it('gives the owner the verbatim line, and only on the line that has one', async () => {
            const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(transcribed({ visibility: 'public' })) });

            const response = await newService(dal).getById({
                viewerId: OWNER,
                id: 'r-1',
                caller: undefined,
                budget: 'read',
            });

            expect(response.ingredients[0]?.sourceLine).toBe(PASTED);
            expect(response.ingredients[1]).not.toHaveProperty('sourceLine');
        });

        it('NEVER gives another cook reading a public recipe the line: no key, no text', async () => {
            const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(transcribed({ visibility: 'public' })) });

            const response = await newService(dal).getById({
                viewerId: OTHER,
                id: 'r-1',
                caller: undefined,
                budget: 'read',
            });

            expect(response.ingredients.every((line) => !('sourceLine' in line))).toBe(true);
            expect(JSON.stringify(response)).not.toContain('grandmother');
        });

        it('⛔ gives the OWNER nothing for a line whose text another cook wrote — their clone (ADR-0090)', async () => {
            const owned = transcribed({ visibility: 'public' });
            const cloned: RecipeAggregate = {
                ...owned,
                ingredients: owned.ingredients.map((line) => ({ ...line, sourceLineTranscribedByOwner: false })),
            };
            const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(cloned) });

            const response = await newService(dal).getById({
                viewerId: OWNER,
                id: 'r-1',
                caller: undefined,
                budget: 'read',
            });

            expect(response.ingredients.every((line) => !('sourceLine' in line))).toBe(true);
            expect(JSON.stringify(response)).not.toContain('grandmother');
        });
    });
});

/**
 * ⛔ THE AUTHORIZATION-ONLY READS — the cheap doors photos, versions and ratings use instead of `getById`.
 *
 * `getById` builds the whole detail (photos, the viewer's rating, the ingredient catalog, a food lookup,
 * verification verdicts), and five internal callers were paying for all of it to answer "may this viewer act
 * on this recipe?" and discard the body — logging a degraded-credential warning each time, because they had
 * no caller to forward. These two answer that question from ONE row.
 *
 * Both halves are pinned: the IDOR semantics (404 for a recipe the caller cannot see, 403 only for one they
 * can see but do not own), AND the cheapness — a method that merely wrapped `getById` would satisfy the first
 * half, so each case also asserts the aggregate, the photos and the rating were never read.
 */
describe('RecipesService.findReadableRecipe / findOwnedRecipe', () => {
    /** A service whose row read answers `row`, with spies on every read the detail build would make. */
    function serviceOver(row: ReturnType<typeof makeRecipeRow> | undefined): {
        service: RecipesService;
        findById: ReturnType<typeof vi.fn>;
        findStars: ReturnType<typeof vi.fn>;
        findByRecipe: ReturnType<typeof vi.fn>;
    } {
        const findById = vi.fn();
        const findStars = vi.fn();
        const findByRecipe = vi.fn().mockResolvedValue([]);
        const dal = fakeRecipesDal({ findById, findRowById: vi.fn().mockResolvedValue(row) });
        const service = makeRecipesService({
            dal,
            ratingsDal: { findStars } as unknown as RatingsDal,
            photosDal: { findByRecipe } as unknown as PhotosDal,
            foodNutrition: nutritionGatewayDouble,
        });

        return { service, findById, findStars, findByRecipe };
    }

    const cases: ReadonlyArray<{
        readonly name: string;
        readonly row: ReturnType<typeof makeRecipeRow> | undefined;
        readonly viewer: string;
        readonly readable: RecipeErrorCode | 'row';
        readonly owned: RecipeErrorCode | 'row';
    }> = [
        {
            name: 'missing or tombstoned',
            row: undefined,
            viewer: OWNER,
            readable: RecipeErrorCode.RECIPE_NOT_FOUND,
            owned: RecipeErrorCode.RECIPE_NOT_FOUND,
        },
        {
            name: "someone else's PRIVATE recipe",
            row: makeRecipeRow({ id: 'r-1', ownerId: OWNER, visibility: 'private' }),
            viewer: OTHER,
            readable: RecipeErrorCode.RECIPE_NOT_FOUND,
            owned: RecipeErrorCode.RECIPE_NOT_FOUND,
        },
        {
            name: "someone else's public DRAFT",
            row: makeRecipeRow({ id: 'r-1', ownerId: OWNER, visibility: 'public', status: 'draft' }),
            viewer: OTHER,
            readable: RecipeErrorCode.RECIPE_NOT_FOUND,
            owned: RecipeErrorCode.RECIPE_NOT_FOUND,
        },
        {
            name: "someone else's public published recipe",
            row: makeRecipeRow({ id: 'r-1', ownerId: OWNER, visibility: 'public', status: 'published' }),
            viewer: OTHER,
            readable: 'row',
            owned: RecipeErrorCode.NOT_OWNER,
        },
        {
            name: 'the viewer’s own private recipe',
            row: makeRecipeRow({ id: 'r-1', ownerId: OWNER, visibility: 'private' }),
            viewer: OWNER,
            readable: 'row',
            owned: 'row',
        },
    ];

    for (const { name, row, viewer, readable, owned } of cases) {
        it(`findReadableRecipe — ${name} → ${readable === 'row' ? 'the row' : readable}`, async () => {
            const { service, findById, findStars, findByRecipe } = serviceOver(row);
            const outcome = service.findReadableRecipe(viewer, 'r-1');

            if (readable === 'row') {
                await expect(outcome).resolves.toBe(row);
            } else {
                const error = await catchError(outcome);
                expect(isRecipeDomainError(error) && error.code).toBe(readable);
            }

            expect(findById).not.toHaveBeenCalled();
            expect(findStars).not.toHaveBeenCalled();
            expect(findByRecipe).not.toHaveBeenCalled();
        });

        it(`findOwnedRecipe — ${name} → ${owned === 'row' ? 'the row' : owned}`, async () => {
            const { service, findById, findStars, findByRecipe } = serviceOver(row);
            const outcome = service.findOwnedRecipe(viewer, 'r-1');

            if (owned === 'row') {
                await expect(outcome).resolves.toBe(row);
            } else {
                const error = await catchError(outcome);
                expect(isRecipeDomainError(error) && error.code).toBe(owned);
            }

            expect(findById).not.toHaveBeenCalled();
            expect(findStars).not.toHaveBeenCalled();
            expect(findByRecipe).not.toHaveBeenCalled();
        });
    }
});

describe('RecipesService.getById — cover thumbnail (FOLLOW-UP-CR-001-A)', () => {
    /** A service whose embedded PhotosDal returns the given photo rows (cover comes from the first that has a copy). */
    function serviceWithPhotos(dal: RecipesDal, photoRows: Parameters<typeof makeRecipePhotoRow>[0][]): RecipesService {
        const photosDal = {
            findByRecipe: vi.fn().mockResolvedValue(photoRows.map((r) => makeRecipePhotoRow(r))),
        } as unknown as PhotosDal;

        return makeRecipesService({
            dal: dal,
            photosDal: photosDal,
            foodNutrition: nutritionGatewayDouble,
        });
    }

    it("serves the cover from the first photo's small copy, and the gallery its large copy", async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'public' })) });
        const s3Key = 'recipes/01JOWNER/r-1/photos/p1';
        const thumbnailKey = `${s3Key}.thumb.jpg`;
        const largeKey = `${s3Key}.large.jpg`;
        const service = serviceWithPhotos(dal, [{ s3Key, thumbnailKey, largeKey, sortOrder: 0 }]);

        const response = await service.getById({ viewerId: OTHER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(response.coverPhotoUrl).toBe(`${RECIPE_PHOTOS_CDN}/${thumbnailKey}`);
        expect(response.photos?.map((photo) => photo.url)).toEqual([`${RECIPE_PHOTOS_CDN}/${largeKey}`]);
    });

    it('leaves out a photo with no copy, from the gallery and from the cover', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'public' })) });
        const shownKey = 'recipes/01JOWNER/r-1/photos/p2';
        const service = serviceWithPhotos(dal, [
            { s3Key: 'recipes/01JOWNER/r-1/photos/p1', thumbnailKey: null, largeKey: null, sortOrder: 0 },
            { s3Key: shownKey, thumbnailKey: `${shownKey}.thumb.jpg`, sortOrder: 1 },
        ]);

        const response = await service.getById({ viewerId: OTHER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(response.coverPhotoUrl).toBe(`${RECIPE_PHOTOS_CDN}/${shownKey}.thumb.jpg`);
        expect(response.photos?.map((photo) => photo.url)).toEqual([`${RECIPE_PHOTOS_CDN}/${shownKey}.large.jpg`]);
    });
});

describe('RecipesService.list', () => {
    it('maps rows and computes hasMore from page/pageSize/total', async () => {
        const dal = fakeRecipesDal({ findAll: vi.fn().mockResolvedValue({ rows: [aggregate()], total: 5 }) });

        const response = await newService(dal).list(OWNER, { page: 1, pageSize: 2, sortBy: 'updatedAt' });

        expect(response.total).toBe(5);
        expect(response.hasMore).toBe(true); // 1*2 < 5
        expect(response.data).toHaveLength(1);
    });

    it('answers the whole cover address of a row that has a cover key', async () => {
        const coverPhotoKey = 'recipes/01JOWNER/r-1/photos/p1.thumb.jpg';
        const dal = fakeRecipesDal({
            findAll: vi.fn().mockResolvedValue({ rows: [{ ...aggregate(), coverPhotoKey }], total: 1 }),
        });

        const response = await newService(dal).list(OWNER, { page: 1, pageSize: 2, sortBy: 'updatedAt' });

        expect(response.data[0]?.coverPhotoUrl).toBe(`${RECIPE_PHOTOS_CDN}/${coverPhotoKey}`);
    });

    it('carries holdsPrivateFood from the DAL on every list item (revision 4, F7), true or false', async () => {
        const dal = fakeRecipesDal({
            findAll: vi.fn().mockResolvedValue({
                rows: [
                    { recipe: aggregate().recipe, holdsPrivateFood: true },
                    { recipe: aggregate().recipe, holdsPrivateFood: false },
                ],
                total: 2,
            }),
        });

        const response = await newService(dal).list(OWNER, { page: 1, pageSize: 2, sortBy: 'updatedAt' });

        expect(response.data.map((item) => item.holdsPrivateFood)).toEqual([true, false]);
    });

    it('carries the reason from the DAL on the list item that has one, and on no other (ERASELIST 2A)', async () => {
        const dal = fakeRecipesDal({
            findAll: vi.fn().mockResolvedValue({
                rows: [
                    { recipe: aggregate().recipe, notKeepableReason: 'statementMissing' },
                    { recipe: aggregate().recipe },
                ],
                total: 2,
            }),
        });

        const response = await newService(dal).list(OWNER, { page: 1, pageSize: 2, sortBy: 'updatedAt' });

        expect(response.data.map((item) => item.notKeepableReason)).toStrictEqual(['statementMissing', undefined]);
        expect(response.data[1]).not.toHaveProperty('notKeepableReason');
    });

    it('reports hasMore=false on a SHORT final page (fewer rows than pageSize, nothing left)', async () => {
        // S-R8 correctness fix: `total: 2` here was internally inconsistent with `rows: [aggregate()]`
        // (1 row) under the OLD `page * pageSize < total` formula, which ignored the actual row count —
        // it happened to pass regardless of whether the DAL truly returned every remaining row. The
        // shared `toPageEnvelope` formula trusts the ACTUAL row count, so the fixture must be realistic:
        // pageSize=2 but only 1 row exists in total, so the DAL genuinely returns a short (1-row) page.
        const dal = fakeRecipesDal({ findAll: vi.fn().mockResolvedValue({ rows: [aggregate()], total: 1 }) });

        const response = await newService(dal).list(OWNER, { page: 1, pageSize: 2, sortBy: 'updatedAt' });

        expect(response.hasMore).toBe(false);
    });
});

describe('RecipesService — difficulty passthrough (FR-001b)', () => {
    /** Read the object a DAL spy was called with, for a given call index. */
    function dalCallArg(fn: unknown, index: number): Record<string, unknown> {
        return (fn as { mock: { calls: unknown[][] } }).mock.calls[0]![index] as Record<string, unknown>;
    }

    /** The recorded arg the service handed the DAL for a create/update call. */

    it('forwards a stated difficulty to the DAL on create', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ difficulty: 'medium' })) });

        await newService(dal).create(principal(), { ...CREATE_DTO, difficulty: 'medium' }, undefined);

        expect(dal.create).toHaveBeenCalledWith(expect.objectContaining({ difficulty: 'medium' }), FAKE_TX);
    });

    it('does NOT forward a difficulty key to the DAL create when the author stated none', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        // CREATE_DTO carries no difficulty → the DAL create arg must omit the key (row stays NULL).
        await newService(dal).create(principal(), CREATE_DTO, undefined);

        expect(dalCallArg(dal.create, 0)).not.toHaveProperty('difficulty');
    });

    it('maps a persisted difficulty into the wire response (round-trips what was written)', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ difficulty: 'hard' })) });

        const response = await newService(dal).create(principal(), { ...CREATE_DTO, difficulty: 'hard' }, undefined);

        expect(response.difficulty).toBe('hard');
    });

    it.each([
        ['a value', { expectedVersion: 1, difficulty: 'hard' } as UpdateRecipeDto, 'hard'],
        ['null (clear)', { expectedVersion: 1, difficulty: null } as UpdateRecipeDto, null],
        ['absent (unchanged)', { expectedVersion: 1, title: 'Renamed' } as UpdateRecipeDto, undefined],
    ])('forwards difficulty=%s straight through to the DAL update', async (_label, patch, expected) => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });

        await newService(dal).update(principal(), 'r-1', patch, undefined);

        // The three states must reach the DAL as three DISTINCT values (value / null / undefined) — the DAL
        // is what turns them into set / clear / leave-unchanged. Asserting the exact value (incl. the
        // undefined vs null difference) proves the service does not collapse "clear" into "leave unchanged".
        expect(dalCallArg(dal.update, 1)['difficulty']).toBe(expected);
    });
});

/*
 * ⛔ The "lead calories denormalization (W8-a.1)" suite was REMOVED by plan U10. It asserted that create and
 * update recomputed a DENORMALIZED column and forwarded it to the DAL — behaviour that no longer exists,
 * because the column is dropped and the figure is derived on every detail read from food's live data.
 * Keeping the tests would have pinned the design the unit deleted. The derivation is covered by
 * `recipeRowToDomain.test.ts` and by the characterization suite in `@kitchensink/recipe-core`.
 *
 * What REPLACES it is the suite below — the other half of the same removal, which U10 left standing and
 * ADR-0021 recorded as a "Follow-up owed".
 */

describe('RecipesService — ONE calorie representation on the detail read (ADR-0021 follow-up)', () => {
    /**
     * A recipe whose single line carries a USER OVERRIDE, so the per-serving figure is non-zero without any
     * food lookup at all — the degraded gateway double stays honest and the arithmetic is fully determined:
     * 250 kcal over the fixture's servings.
     */
    function overriddenAggregate(): RecipeAggregate {
        const recipe = makeRecipeRow({ id: 'r-1', ownerId: OWNER, servings: 2 });

        return {
            recipe,
            steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Mix' })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: recipe.id,
                    foodLookupId: 'ing-A',
                    quantity: '1',
                    unit: 'g',
                    displayText: null,
                    userCalories: '250',
                    userProteinG: '26',
                    userCarbsG: '0',
                    userFatG: '15',
                }),
            ],
        };
    }

    it('⛔ reports calories ONCE — `nutrition.calories`, with no second `leadCaloriesPerServing` key', async () => {
        // The drift class this closes: the detail read used to emit the SAME number twice, once inside
        // `nutrition` and once as a top-level `leadCaloriesPerServing`. Two representations of one fact have
        // no rule for which wins and no way to stay in step; DRY governs knowledge, and this is one piece of
        // knowledge. A card's figure comes from `POST /api/v1/recipes/nutrition-batch` — never from here.
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(overriddenAggregate()) });

        const detail = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(detail.nutrition?.calories).toBe(125);
        expect(detail).not.toHaveProperty('leadCaloriesPerServing');
    });

    it('emits no calorie key at all when nothing is accounted for (KTD-3b: absent, never a fabricated 0)', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(aggregate()) });

        const detail = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(detail).not.toHaveProperty('leadCaloriesPerServing');
        // `nutrition.calories` is `0` here because the aggregate has no lines at all; the ACCOUNTED-NESS
        // signal a reader acts on is `isComplete`, and for a card the `unaccounted` member of the deferred
        // union. Neither is a second copy of the figure.
        expect(detail.nutrition?.isComplete).toBe(true);
    });
});

describe('RecipesService — draft status boundary (W8-a.3 security + W8-a.4 IDOR)', () => {
    /** A public DRAFT owned by `owner` — the leak class the status term closes (public, but owner-only). */
    function publicDraft(owner = OWNER): RecipeAggregate {
        return aggregate({ ownerId: owner, visibility: 'public', status: 'draft', currentVersion: 1 });
    }

    it('a non-owner CANNOT read a public draft — 404 (indistinguishable from a missing id)', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publicDraft(OWNER)) });
        const error = await catchError(
            newService(dal).getById({ viewerId: OTHER, id: 'r-1', caller: undefined, budget: 'read' }),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('the OWNER sees their own draft, and the projection reports status=draft', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publicDraft(OWNER)) });

        const response = await newService(dal).getById({
            viewerId: OWNER,
            id: 'r-1',
            caller: undefined,
            budget: 'read',
        });

        expect(response.status).toBe('draft');
    });

    it('a non-owner CANNOT clone a public draft — 404, never creating', async () => {
        const create = vi.fn();
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publicDraft(OWNER)), create });

        const error = await catchError(newService(dal).clone(principal({ userId: OTHER }), 'r-1', undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
        expect(create).not.toHaveBeenCalled();
    });

    it.each([
        [
            'update',
            (s: RecipesService) =>
                s.update(principal({ userId: OTHER }), 'r-1', { expectedVersion: 1, title: 'x' }, undefined),
        ],
        ['delete', (s: RecipesService) => s.delete(OTHER, 'r-1')],
        [
            'setVisibility',
            (s: RecipesService) =>
                s.setVisibility(principal({ userId: OTHER }), 'r-1', RecipeVisibility.PRIVATE, undefined),
        ],
    ])('a non-owner mutation (%s) on a public draft returns 404, not 403 (no existence oracle)', async (_l, act) => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publicDraft(OWNER)) });

        const error = await catchError(act(newService(dal)));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('a viewable-but-not-owned recipe (public, published) still returns 403 on a mutation (not an oracle)', async () => {
        // W8-a.4: seeing ≠ owning. You can see a public published recipe you don't own, so a modify attempt
        // is a legitimate 403 — the id is not secret. Only the UNSEEABLE case is masked as 404.
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ ownerId: OWNER })) });

        const error = await catchError(newService(dal).delete(OTHER, 'r-1'));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.NOT_OWNER);
    });

    it('Save-Draft: create forwards status=draft to the DAL', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(publicDraft(OWNER)) });

        await newService(dal).create(principal(), { ...CREATE_DTO, status: 'draft' }, undefined);

        expect(dal.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }), FAKE_TX);
    });

    it('Publish: an owner update forwards status=published to the DAL', async () => {
        // A draft that HAS content. The publish floor below is what makes that distinction load-bearing.
        const draft = publicDraft(OWNER);
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue({
                ...draft,
                ingredients: [makeIngredientLineRow({ recipeId: 'r-1' })],
            }),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });

        await newService(dal).update(
            principal(),
            'r-1',
            { expectedVersion: 1, status: 'published', publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN },
            undefined,
        );

        expect(dal.update).toHaveBeenCalledWith('r-1', expect.objectContaining({ status: 'published' }), FAKE_TX);
    });

    /**
     * The publish policy judges the STORED state when the patch does not resend it: a body that publishes without the
     * arrays is indistinguishable from a legitimate one until you look at what is stored. Rewritten 2026-10-13: it
     * asserted a bare `BadRequestException`; the refusal is now the typed `PUBLISH_REQUIREMENTS_UNMET` naming each gap.
     */
    it('Publish is REFUSED when the stored draft is empty and the patch does not supply content', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue({ ...publicDraft(OWNER), ingredients: [], steps: [] }),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 1, status: 'published' }, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.PUBLISH_REQUIREMENTS_UNMET);
        expect(isRecipeDomainError(error) && error.details).toEqual({ missing: ['ingredients', 'steps'] });
        // Nothing was written: the refusal precedes the DAL, so a rejected publish cannot bump the version.
        expect(dal.update).not.toHaveBeenCalled();
    });

    it('Publish SUCCEEDS when the patch itself supplies the missing content', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue({ ...publicDraft(OWNER), ingredients: [], steps: [] }),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });

        await newService(dal).update(
            principal(),
            'r-1',
            {
                expectedVersion: 1,
                status: 'published',
                publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
                ingredients: [
                    {
                        ingredientId: '00000000-0000-4000-8000-0000000000ff',
                        quantity: { kind: 'exact', value: 1 },
                    },
                ],
                steps: [{ instruction: 'Mix' }],
            },
            undefined,
        );

        expect(dal.update).toHaveBeenCalledWith('r-1', expect.objectContaining({ status: 'published' }), FAKE_TX);
    });
});

describe('RecipesService — the publish policy (owner rulings 2026-10-13: a cuisine is required to publish)', () => {
    /** The code and details a refusal carries, for one comparison. */
    function codeAndMissing(error: unknown): unknown {
        return isRecipeDomainError(error) ? { code: error.code, details: error.details } : error;
    }

    const unmet = (...missing: string[]) => ({
        code: RecipeErrorCode.PUBLISH_REQUIREMENTS_UNMET,
        details: { missing },
    });
    const { cuisine: _cuisine, ...noCuisine } = CREATE_DTO;

    it('refuses a create that publishes (status absent = published) without a cuisine, writing nothing', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        const error = await catchError(newService(dal).create(principal(), noCuisine, undefined));

        expect(codeAndMissing(error)).toEqual(unmet('cuisine'));
        expect(dal.create).not.toHaveBeenCalled();
    });

    it('lists every gap of a create in page order', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        const error = await catchError(
            newService(dal).create(
                principal(),
                { ...noCuisine, status: 'published', ingredients: [], steps: [] },
                undefined,
            ),
        );

        expect(codeAndMissing(error)).toEqual(unmet('cuisine', 'ingredients', 'steps'));
    });

    it('saves a DRAFT create with no cuisine, ingredients or steps', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate({ status: 'draft' })) });

        await newService(dal).create(
            principal(),
            { ...noCuisine, status: 'draft', ingredients: [], steps: [] },
            undefined,
        );

        expect(dal.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }), FAKE_TX);
    });

    it('writes the RESOLVED status explicitly: an absent status is published, not a database default', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        await newService(dal).create(principal(), CREATE_DTO, undefined);

        expect(dal.create).toHaveBeenCalledWith(expect.objectContaining({ status: 'published' }), FAKE_TX);
    });

    it('EXEMPTS a curator’s public-domain import from the cuisine (ADR-0023’s curator path)', async () => {
        const dal = fakeRecipesDal({
            create: vi.fn().mockResolvedValue(aggregate({ origin: 'publicDomain', cuisine: null })),
        });

        await newService(dal).create(
            principal({ scopes: [CURATOR_IMPORT_SCOPE] }),
            {
                ...noCuisine,
                source: {
                    sourceType: 'imported_public',
                    sourceUrl: 'https://www.gutenberg.org/cache/epub/12350/pg12350.txt',
                    sourceAttribution: 'The International Jewish Cook Book',
                },
            },
            undefined,
        );

        expect(dal.create).toHaveBeenCalledWith(
            expect.objectContaining({ sourceType: 'imported_public', status: 'published' }),
            FAKE_TX,
        );
    });

    it('refuses a PATCH that clears the cuisine of a published recipe', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable()), update: vi.fn() });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 1, cuisine: null }, undefined),
        );

        expect(codeAndMissing(error)).toEqual(unmet('cuisine'));
        expect(dal.update).not.toHaveBeenCalled();
    });

    it('⛔ judges a "Save changes" PATCH (no status) on a published recipe: it cannot empty it', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable()), update: vi.fn() });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 1, ingredients: [] }, undefined),
        );

        expect(codeAndMissing(error)).toEqual(unmet('ingredients'));
        expect(dal.update).not.toHaveBeenCalled();
    });

    it('refuses publishing a stored draft that has no cuisine, unless the patch supplies one', async () => {
        const draft = publishable({ status: 'draft', cuisine: null });
        const refused = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(draft), update: vi.fn() });
        const supplied = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(draft),
            update: vi.fn().mockResolvedValue(publishable({ currentVersion: 2 })),
        });

        const error = await catchError(
            newService(refused).update(principal(), 'r-1', { expectedVersion: 1, status: 'published' }, undefined),
        );
        await newService(supplied).update(
            principal(),
            'r-1',
            {
                expectedVersion: 1,
                status: 'published',
                cuisine: 'Thai',
                publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
            },
            undefined,
        );

        expect(codeAndMissing(error)).toEqual(unmet('cuisine'));
        expect(supplied.update).toHaveBeenCalledWith(
            'r-1',
            expect.objectContaining({ status: 'published', cuisine: 'Thai' }),
            FAKE_TX,
        );
    });

    it('lets a DRAFT clear its cuisine, passing the null through to the DAL', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ status: 'draft' })),
            update: vi.fn().mockResolvedValue(publishable({ status: 'draft', cuisine: null, currentVersion: 2 })),
        });

        await newService(dal).update(principal(), 'r-1', { expectedVersion: 1, cuisine: null }, undefined);

        expect(dal.update).toHaveBeenCalledWith('r-1', expect.objectContaining({ cuisine: null }), FAKE_TX);
    });

    it('lets a stored public-domain import be saved published without a cuisine', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ origin: 'publicDomain', cuisine: null })),
            update: vi
                .fn()
                .mockResolvedValue(publishable({ origin: 'publicDomain', cuisine: null, currentVersion: 2 })),
        });

        await newService(dal).update(principal(), 'r-1', { expectedVersion: 1, title: 'Kugel' }, undefined);

        expect(dal.update).toHaveBeenCalled();
    });

    it('judges the source from the stored origin, not the deprecated triple: a stale user_created triple does not ask a public-domain import for a cuisine', async () => {
        const stale = { sourceType: 'user_created', sourceKind: null, statementKind: null } as const;
        const update = vi
            .fn()
            .mockResolvedValue(publishable({ origin: 'publicDomain', cuisine: null, currentVersion: 2, ...stale }));
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ origin: 'publicDomain', cuisine: null, ...stale })),
            update,
        });

        await newService(dal).update(principal(), 'r-1', { expectedVersion: 1, title: 'Kugel' }, undefined);

        expect(update).toHaveBeenCalled();
    });
});

describe('RecipesService.update', () => {
    const patch: UpdateRecipeDto = { expectedVersion: 1, title: 'Renamed' };

    it('throws RECIPE_NOT_FOUND when the recipe is absent', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(undefined) });
        const error = await catchError(newService(dal).update(principal(), 'r-1', patch, undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('throws NOT_OWNER when the caller does not own the recipe', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable()) });
        const error = await catchError(newService(dal).update(principal({ userId: OTHER }), 'r-1', patch, undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.NOT_OWNER);
    });

    it('throws an ENRICHED VERSION_CONFLICT (server + base snapshots) when expectedVersion is stale (T033/W8-a.5)', async () => {
        const current = publishable({ currentVersion: 5, title: 'Server title' });
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(current),
            // The coherent conflict read: current server aggregate + the base version (v3) the client edited from.
            readConflict: vi.fn().mockResolvedValue({
                current,
                baseVersion: {
                    versionNumber: 3,
                    createdAt: new Date('2026-07-19T00:00:00.000Z'),
                    snapshot: {
                        version: 3,
                        title: 'Base title',
                        description: '',
                        steps: [],
                        ingredients: [],
                        servings: 2,
                        prepTimeMinutes: 1,
                        cookTimeMinutes: 1,
                    },
                },
            }),
        });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 3, title: 'x' }, undefined),
        );

        expect(isRecipeDomainError(error)).toBe(true);

        if (isRecipeDomainError(error)) {
            expect(error.code).toBe(RecipeErrorCode.VERSION_CONFLICT);
            const details = error.details as {
                currentVersion: number;
                conflictingVersion: number;
                server: { versionNumber: number; snapshot: { title: string } };
                base?: { versionNumber: number; snapshot: { title: string } };
            };
            expect(details.currentVersion).toBe(5);
            expect(details.conflictingVersion).toBe(3);
            // W8-a.5: the server side carries the current winning snapshot; the base side the version edited from.
            expect(details.server.versionNumber).toBe(5);
            expect(details.server.snapshot.title).toBe('Server title');
            expect(details.base?.versionNumber).toBe(3);
            expect(details.base?.snapshot.title).toBe('Base title');
            // The pre-check reads the conflict material coherently, keyed on the client's expectedVersion.
            expect(dal.readConflict).toHaveBeenCalledWith('r-1', 3);
        }
    });

    it('omits the base side when the edited-from version is evicted past the DB window (W8-a.5)', async () => {
        const current = publishable({ currentVersion: 5 });
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(current),
            readConflict: vi.fn().mockResolvedValue({ current }), // no baseVersion row retained
        });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 3, title: 'x' }, undefined),
        );

        if (isRecipeDomainError(error)) {
            const details = error.details as {
                server: { versionNumber: number; snapshot: { title: string } };
                base?: unknown;
            };
            // `server` is still assembled from the coherent `current` read even with no retained
            // `baseVersion` row — it must reflect the CURRENT winning version (5), not be merely present.
            expect(details.server.versionNumber).toBe(5);
            expect(details.server.snapshot.title).toBe(current.recipe.title);
            expect(details.base).toBeUndefined();
        }
    });

    it('a CAS-miss race (pre-check passes, update matches 0 rows) also raises the enriched conflict (W8-a.5)', async () => {
        const current = publishable({ currentVersion: 4 });
        const dal = fakeRecipesDal({
            // Pre-check passes: findById still shows v3 (the client's expectedVersion) at read time...
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 3 })),
            update: vi.fn().mockResolvedValue(undefined), // ...but the CAS lost the race → 0 rows
            readConflict: vi.fn().mockResolvedValue({ current }),
        });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 3, title: 'x' }, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.VERSION_CONFLICT);
        expect((isRecipeDomainError(error) && (error.details as { currentVersion: number }).currentVersion) || 0).toBe(
            4,
        );
    });

    it('a CAS-miss where the row is genuinely GONE raises 404, not a conflict (W8-a.5)', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 3 })),
            update: vi.fn().mockResolvedValue(undefined),
            readConflict: vi.fn().mockResolvedValue(undefined), // recipe vanished (tombstoned) since the pre-check
        });

        const error = await catchError(
            newService(dal).update(principal(), 'r-1', { expectedVersion: 3, title: 'x' }, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('updates when the version matches and returns the bumped recipe', async () => {
        const updated = aggregate({ currentVersion: 2 });
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(updated),
        });
        const service = newService(dal);

        const response = await service.update(principal(), 'r-1', patch, undefined);

        expect(dal.update).toHaveBeenCalledWith('r-1', expect.objectContaining({ title: 'Renamed' }), FAKE_TX);
        expect(response.currentVersion).toBe(2);
    });

    it('names no source in the write when a commiseWritten recipe is edited, so the stored origin stays', async () => {
        const update = vi.fn().mockResolvedValue(aggregate({ origin: 'commiseWritten', currentVersion: 2 }));
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ origin: 'commiseWritten', currentVersion: 1 })),
            update,
        });

        const edit: UpdateRecipeDto = { expectedVersion: 1, title: 'Renamed', steps: [{ instruction: 'Stir' }] };

        await newService(dal).update(principal(), 'r-1', edit, undefined);

        expect(update).toHaveBeenCalledTimes(1);
        expect(update.mock.calls[0]?.[1]).not.toHaveProperty('provenance');
    });

    it.each([
        ['the current version', 1],
        ['a stale version', 2],
    ])('answers 404 to an edit of an unknown origin at %s, and writes nothing', async (_case, currentVersion) => {
        const stored = publishable({ currentVersion });
        // The column is text: the word is put on after the factory, which decodes what it is given.
        Object.assign(stored.recipe, { origin: 'noSuchOrigin' });
        const update = vi.fn();
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(stored), update });

        const error = await catchError(newService(dal).update(principal(), 'r-1', patch, undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
        expect(update).not.toHaveBeenCalled();
    });

    it('records a version snapshot after a successful update', async () => {
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        await service.update(principal(), 'r-1', patch, undefined);

        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ recipeId: 'r-1', versionNumber: 2, createdBy: OWNER }),
            // ⛔ THE SAME handle the DAL write received — identity, not merely presence. A service
            // that passed the base client instead would still typecheck against a loose mock.
            FAKE_TX,
        );
    });
    // ⚠️ "EVERY update" now means every update of a recipe that has been published: a never-published draft records
    // none (ADR-0058), and that rule is a property of the ROW, tested in the ADR-0058 block below. What this pins is
    // unchanged — no CALLER can ask for a write without a version.
    it('⛔ records a snapshot on EVERY update of a published recipe — no caller can opt out', async () => {
        // ⚠️ REWRITTEN. This asserted that `{ recordSnapshot: false }` suppressed the version write, for
        // the restore path's benefit. That flag was the single path that could commit a recipe write with
        // no version row — an opt-out of a system invariant, and granted to the one caller whose entire
        // purpose is reconstructing history. It is deleted (owner ruling 2026-09-06); restore now states
        // WHAT its version records via a `SnapshotDirective` instead of asking for none.
        //
        // The old coverage — "a restore does not write two versions at the same number" — did not move to
        // another test; it stopped being reachable, because there is now exactly one writer.
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        await service.update(principal(), 'r-1', patch, undefined, {
            snapshot: { changeSummary: 'Restored from version 1', baseVersion: 1 },
        });

        expect(versions.createSnapshot).toHaveBeenCalledTimes(1);
        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ changeSummary: 'Restored from version 1', baseVersion: 1 }),
            FAKE_TX,
        );
    });

    it('records the editor handle (deriveDisplayName) on the update snapshot (W6 by-@handle attribution)', async () => {
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        // An editor whose token claims derive to "Clara Oswald" — the same ONE rule create uses.
        await service.update(principal({ firstName: 'Clara', lastName: 'Oswald' }), 'r-1', patch, undefined);

        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ editorDisplayName: 'Clara Oswald' }),
            FAKE_TX,
        );
    });

    it('records the editor’s byline from the READ MODEL on the update snapshot', async () => {
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });
        const findByline = vi.fn().mockResolvedValue({ displayName: 'Clara O.', username: 'clara' });
        const service = makeRecipesService({
            dal,
            versions,
            foodNutrition: nutritionGatewayDouble,
            authorHandles: { findByline },
        });

        await service.update(principal({ firstName: 'Clara', lastName: 'Oswald' }), 'r-1', patch, undefined);

        expect(findByline).toHaveBeenCalledWith(OWNER, FAKE_TX);
        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ editorDisplayName: 'Clara O.', editorUsername: 'clara' }),
            FAKE_TX,
        );
    });

    /**
     * ⛔ THE BYLINE ROW IS LOCKED BEFORE THE RECIPE ROW, as `create` and `clone` already do. The handle-sync fan-out
     * (recipe-workers `applyHandleRename`) takes `author_handles` first and then the cook's recipes, so an update that
     * locked the recipe first and then read the byline `FOR SHARE` took the two locks in the opposite order, and a
     * save racing a rename could deadlock. A deadlock cannot be seen without a real database; this pins the order.
     */
    it('⛔ reads the editor’s byline before it writes the recipe row', async () => {
        const order: string[] = [];
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn(async () => {
                order.push('update');

                return aggregate({ currentVersion: 2 });
            }),
        });
        const findByline = vi.fn(async () => {
            order.push('byline');

            return { displayName: 'Clara O.', username: 'clara' };
        });
        const service = makeRecipesService({
            dal,
            versions: makeFakeVersionsService(),
            foodNutrition: nutritionGatewayDouble,
            authorHandles: { findByline },
        });

        await service.update(principal({ firstName: 'Clara', lastName: 'Oswald' }), 'r-1', patch, undefined);

        expect(order).toStrictEqual(['byline', 'update']);
    });

    it('omits the editor handle on update when the principal has no derivable name (graceful, matches create)', async () => {
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });
        const service = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        // The default principal carries no first/last name → deriveDisplayName returns '' → the key is omitted
        // (NULL editor_handle), never persisted as an empty string.
        await service.update(principal(), 'r-1', patch, undefined);

        const input = vi.mocked(versions.createSnapshot).mock.calls[0]?.[0];
        expect(input).not.toHaveProperty('editorDisplayName');
    });
});

/**
 * ADR-0058 — a save of a never-published draft overwrites it in place and records NO version; versions start at the
 * first publish. The decision is read from the row the WRITE RETURNED (its `firstPublishedAt`, which the database
 * sets on publish and never clears), never from the pre-read and never from the caller.
 */
describe('RecipesService — a never-published draft records no version (ADR-0058)', () => {
    const NEVER_PUBLISHED = { status: 'draft', firstPublishedAt: null } as const;
    const PUBLISHED_AT = new Date('2026-10-01T12:00:00.000Z');

    function serviceWith(dal: RecipesDal): {
        service: RecipesService;
        versions: ReturnType<typeof makeFakeVersionsService>;
    } {
        const versions = makeFakeVersionsService();

        return {
            service: makeRecipesService({ dal, versions, foodNutrition: nutritionGatewayDouble }),
            versions,
        };
    }

    it('a draft create writes the recipe and no version row', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate(NEVER_PUBLISHED)) });
        const { service, versions } = serviceWith(dal);

        await service.create(principal(), { ...CREATE_DTO, status: 'draft' }, undefined);

        expect(dal.create).toHaveBeenCalledTimes(1);
        expect(versions.createSnapshot).not.toHaveBeenCalled();
    });

    it('a save of a never-published draft writes no version row, and the version number still moves', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ ...NEVER_PUBLISHED, currentVersion: 4 })),
            update: vi.fn().mockResolvedValue(aggregate({ ...NEVER_PUBLISHED, currentVersion: 5 })),
        });
        const { service, versions } = serviceWith(dal);

        const response = await service.update(principal(), 'r-1', { expectedVersion: 4, title: 'Soup' }, undefined);

        expect(response.currentVersion).toBe(5);
        expect(versions.createSnapshot).not.toHaveBeenCalled();
    });

    it('⛔ the first publish records the first version, at the number the write returned', async () => {
        const dal = fakeRecipesDal({
            // The pre-read is still a never-published draft: the decision must come from the RETURNED row. It holds
            // a line and a step, so the publish floor passes.
            findById: vi.fn().mockResolvedValue({
                ...aggregate({ ...NEVER_PUBLISHED, currentVersion: 6 }),
                ingredients: [makeIngredientLineRow({ recipeId: 'r-1', foodLookupId: LINE_LOOKUP_ID })],
            }),
            update: vi
                .fn()
                .mockResolvedValue(
                    aggregate({ status: 'published', firstPublishedAt: PUBLISHED_AT, currentVersion: 7 }),
                ),
        });
        const { service, versions } = serviceWith(dal);

        await service.update(
            principal(),
            'r-1',
            { expectedVersion: 6, status: 'published', publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN },
            undefined,
        );

        expect(versions.createSnapshot).toHaveBeenCalledTimes(1);
        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ recipeId: 'r-1', versionNumber: 7 }),
            FAKE_TX,
        );
    });

    it('⛔ a published recipe set back to draft still records a version on every save', async () => {
        const redrafted = { status: 'draft', firstPublishedAt: PUBLISHED_AT } as const;
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ ...redrafted, currentVersion: 3 })),
            update: vi.fn().mockResolvedValue(aggregate({ ...redrafted, currentVersion: 4 })),
        });
        const { service, versions } = serviceWith(dal);

        await service.update(principal(), 'r-1', { expectedVersion: 3, title: 'Soup' }, undefined);

        expect(versions.createSnapshot).toHaveBeenCalledTimes(1);
    });

    it('a published create records its first version', async () => {
        const dal = fakeRecipesDal({
            create: vi
                .fn()
                .mockResolvedValue(
                    aggregate({ status: 'published', firstPublishedAt: PUBLISHED_AT, currentVersion: 1 }),
                ),
        });
        const { service, versions } = serviceWith(dal);

        await service.create(principal(), CREATE_DTO, undefined);

        expect(versions.createSnapshot).toHaveBeenCalledTimes(1);
    });
});

describe('RecipesService.delete', () => {
    it('throws RECIPE_NOT_FOUND when the recipe is absent', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(undefined) });
        const error = await catchError(newService(dal).delete(OWNER, 'r-1'));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('throws NOT_OWNER for a non-owner', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable()) });
        const error = await catchError(newService(dal).delete(OTHER, 'r-1'));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.NOT_OWNER);
    });

    it('soft-deletes when the caller owns the recipe', async () => {
        const softDelete = vi.fn().mockResolvedValue(true);
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable()), softDelete });

        await newService(dal).delete(OWNER, 'r-1');

        expect(softDelete).toHaveBeenCalledWith('r-1');
    });
});

// ── Tier-2 hardening: pure mapping + change-detection fidelity ────────────────────────────────────
// These pin the conditional field-mapping and the C-004 substantive-edit branches that the happy-path
// tests left mutable (optional-field inclusion/omission, per-field diff detection, snapshot fallbacks).

/** An aggregate whose single ingredient + step carry every optional field populated. */
function richAggregate(recipeOverrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {}): RecipeAggregate {
    const recipe = makeRecipeRow({ id: 'r-1', ownerId: OWNER, ...recipeOverrides });

    return {
        recipe,
        steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Mix', timerSeconds: 45 })],
        ingredients: [
            makeIngredientLineRow({
                recipeId: recipe.id,
                foodLookupId: 'ing-A',
                quantity: '2',
                unit: 'cup',
                displayText: 'diced',
                note: '9 inch',
                sortOrder: 0,
            }),
        ],
    };
}

describe('RecipesService — response mapping fidelity (Tier-2)', () => {
    it('getById INCLUDES optional fields (description, cuisine, unit, notes, timerSeconds) when present', async () => {
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(richAggregate({ description: 'D', cuisine: 'Thai', deletedAt: null })),
        });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(res.description).toBe('D');
        expect(res.cuisine).toBe('Thai');
        // An active recipe OMITS deletedAt (absent, not null) to match the optional Recipe.deletedAt contract.
        expect(res.deletedAt).toBeUndefined();
        expect(res.steps[0]).toEqual({ stepNumber: 1, instruction: 'Mix', timerSeconds: 45 });
        // The name, the food id and the status are DERIVED by following the binding (plan 002 R9) — here the
        // fixture's shared root food, which food names "Onion". A root line also says whether its root has a variant
        // to pick (curated U9); the fixture's nutrition read answers nothing, so `false`.
        expect(res.ingredients[0]).toEqual({
            ingredientId: 'ing-A',
            name: 'Onion',
            foodId: permissiveFoodIdOf('ing-A'),
            hasVariants: false,
            foodVisibility: 'public',
            quantity: { kind: 'exact', value: 2 },
            unit: 'cup',
            displayText: 'diced',
            note: '9 inch',
            isUserEntered: false,
            resolutionStatus: 'RESOLVED',
        });
    });

    it('getById OMITS optional fields when their columns are null/empty', async () => {
        const bare: RecipeAggregate = {
            recipe: makeRecipeRow({ id: 'r-2', ownerId: OWNER, description: null, cuisine: null, deletedAt: null }),
            steps: [makeRecipeStepRow({ recipeId: 'r-2', stepNumber: 1, instruction: 'Mix', timerSeconds: null })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: 'r-2',
                    foodLookupId: 'ing-A',
                    quantity: '1',
                    unit: '',
                    displayText: null,
                }),
            ],
        };
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(bare) });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-2', caller: undefined, budget: 'read' });

        expect(res).not.toHaveProperty('description');
        expect(res).not.toHaveProperty('cuisine');
        expect(res.steps[0]).not.toHaveProperty('timerSeconds'); // null timer → omitted
        expect(res.ingredients[0]).not.toHaveProperty('unit'); // empty unit → omitted
        expect(res.ingredients[0]).not.toHaveProperty('displayText'); // null displayText → omitted
        expect(res.ingredients[0]).not.toHaveProperty('note'); // null note → omitted
    });

    it('reflects a tombstone deletedAt as an ISO string (not null) when set', async () => {
        const tombstoned = richAggregate({ deletedAt: new Date('2026-05-01T00:00:00.000Z') });
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(tombstoned) });

        // getById allows the owner to read their own (even tombstoned) recipe.
        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(res.deletedAt).toBe('2026-05-01T00:00:00.000Z');
    });
});

describe('RecipesService — snapshot mapping fidelity (Tier-2)', () => {
    it('⛔ a version snapshot never carries sourceLine, even when the stored rows do (ADR-0082 §2)', async () => {
        const created: RecipeAggregate = {
            recipe: makeRecipeRow({ id: 'r-1', ownerId: OWNER, currentVersion: 1 }),
            steps: [makeRecipeStepRow({ recipeId: 'r-1', stepNumber: 1, instruction: 'Mix', timerSeconds: null })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: 'r-1',
                    foodLookupId: LINE_LOOKUP_ID,
                    sourceLine: 'two cups of flour (verbatim secret)',
                }),
            ],
        };
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(created) });

        await makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        }).create(principal(), CREATE_DTO, undefined);

        const snapshot = (versions.createSnapshot as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].snapshot;

        expect(snapshot.ingredients[0]).not.toHaveProperty('sourceLine');
        expect(JSON.stringify(snapshot)).not.toContain('verbatim secret');
    });

    it('captures ALL user-nutrition overrides and coerces numeric strings', async () => {
        const created: RecipeAggregate = {
            recipe: makeRecipeRow({ id: 'r-1', ownerId: OWNER, currentVersion: 1 }),
            steps: [makeRecipeStepRow({ recipeId: 'r-1', stepNumber: 1, instruction: 'Mix', timerSeconds: null })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: 'r-1',
                    foodLookupId: LINE_LOOKUP_ID,
                    quantity: '3',
                    unit: 'g',
                    displayText: null,
                    userCalories: '250',
                    userProteinG: '26',
                    userCarbsG: '0',
                    userFatG: '15',
                }),
            ],
        };
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(created) });

        await makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        }).create(principal(), CREATE_DTO, undefined);

        const snapshot = (versions.createSnapshot as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].snapshot;
        // Every user-nutrition field is present and coerced to a number; the null displayText is omitted.
        expect(snapshot.ingredients[0]).toEqual({
            id: created.ingredients[0]!.id,
            recipeId: 'r-1',
            ingredientId: LINE_LOOKUP_ID,
            quantity: { kind: 'exact', value: 3 },
            unit: 'g',
            sortOrder: 0,
            // The name the plan read from food for this binding — the fixture's shared "Onion".
            ingredientName: 'Onion',
            isUserEntered: false,
            userCalories: 250,
            userProteinG: 26,
            userCarbsG: 0,
            userFatG: 15,
        });
        // A null step timer is omitted from the snapshot.
        expect(snapshot.steps[0]).not.toHaveProperty('timerSeconds');
    });

    it('carries servings + times through to the snapshot faithfully (never fabricated)', async () => {
        // servings + all three times are NON-NULL by schema (contracts #4/#6): the snapshot must copy the
        // persisted values exactly, with no `?? 0` fabrication (which the NOT NULL columns made dead).
        const created: RecipeAggregate = {
            recipe: makeRecipeRow({
                id: 'r-1',
                ownerId: OWNER,
                currentVersion: 1,
                servings: 2,
                prepTimeMinutes: 7,
                cookTimeMinutes: 23,
                totalTimeMinutes: 45,
            }),
            steps: [],
            ingredients: [],
        };
        const versions = makeFakeVersionsService();
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(created) });

        await makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        }).create(principal(), CREATE_DTO, undefined);

        const snapshot = (versions.createSnapshot as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].snapshot;
        expect(snapshot.servings).toBe(2);
        expect(snapshot.prepTimeMinutes).toBe(7);
        expect(snapshot.cookTimeMinutes).toBe(23);
    });
});

describe('RecipesService — C-004 substantive-edit detection, per field (Tier-2)', () => {
    /**
     * Run an update against a rich existing aggregate and report whether it was flagged substantive.
     *
     * `storedQuantity` overrides the persisted line's two quantity COLUMNS (strings, as `pg` surfaces
     * `numeric`), so a case can state what the recipe already said before the patch — needed for the
     * upper-bound cases, where the interesting comparison is range-against-range.
     */
    async function isSubstantive(
        patch: Partial<UpdateRecipeDto>,
        // ⚠️ WIDENED for U26/U27 from a quantity-only pair to any column override. The narrower type could
        // not express "the STORED line already carries a preparation", which is the half of the comparison
        // that proves CLEARING a field is an edit — an accept-only suite would pass against a
        // `ingredientsChanged` that never looks at the stored side at all.
        storedColumns: Partial<IngredientRow> = { quantity: '2', quantityHigh: null },
    ): Promise<boolean> {
        const base = richAggregate({ hasSubstantiveEdit: false, currentVersion: 1 });
        const existing: RecipeAggregate = {
            ...base,
            ingredients: base.ingredients.map((line) => ({ ...line, ...storedColumns })),
        };
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(existing),
            update: vi.fn().mockResolvedValue(existing),
        });

        await newService(dal).update(principal(), 'r-1', { expectedVersion: 1, ...patch }, undefined);

        const updateArgs = (dal.update as unknown as ReturnType<typeof vi.fn>).mock.calls[0][1];

        return updateArgs.hasSubstantiveEdit === true;
    }

    // The existing rich aggregate: 1 step (instruction 'Mix', timer 45) + 1 ingredient
    // (ing-A, qty 2, unit 'cup', displayText 'diced', note '9 inch').
    const SAME_INGREDIENT = {
        ingredientId: 'ing-A',
        quantity: { kind: 'exact', value: 2 },
        unit: 'cup',
        displayText: 'diced',
        note: '9 inch',
    } as const satisfies RecipeIngredientInputDto;
    const SAME_STEP = { instruction: 'Mix', timerSeconds: 45 };

    it('metadata-only change (title) is NOT substantive', async () => {
        expect(await isSubstantive({ title: 'Renamed' })).toBe(false);
    });

    it('an identical ingredients+steps patch is NOT substantive', async () => {
        expect(await isSubstantive({ ingredients: [SAME_INGREDIENT], steps: [SAME_STEP] })).toBe(false);
    });

    it('an ingredient QUANTITY-only change is substantive', async () => {
        expect(
            await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, quantity: { kind: 'exact', value: 3 } }] }),
        ).toBe(true);
    });

    /**
     * ⚠️ U8 — THE EDIT MOST LIKELY TO GO UNNOTICED, on the server side of the same trap the plan names for
     * the client diff. `ingredientsChanged` is a positive field-by-field enumeration, so a new bound is
     * invisible to it BY CONSTRUCTION and no compile error catches the omission. Widening `2 cups` to
     * `2 to 3 cups` changes what a cook makes; it must mint a version and, under C-004, re-judge visibility.
     */
    it('widening an exact quantity into a RANGE is substantive', async () => {
        expect(
            await isSubstantive({
                ingredients: [{ ...SAME_INGREDIENT, quantity: { kind: 'range', low: 2, high: 3 } }],
            }),
        ).toBe(true);
    });

    it('changing ONLY a range’s upper bound is substantive', async () => {
        expect(
            await isSubstantive(
                { ingredients: [{ ...SAME_INGREDIENT, quantity: { kind: 'range', low: 2, high: 4 } }] },
                {
                    quantity: '2',
                    quantityHigh: '3',
                },
            ),
        ).toBe(true);
    });

    // ⛔ THE OTHER HALF, and the one a reference comparison would have broken silently: an identical range
    // must NOT read as an edit. `!==` against a value object is `true` for every pair of distinct objects,
    // so without `quantitiesEqual` every metadata-only PATCH would mint a version.
    it('an identical RANGE patch is NOT substantive — the comparison is by value, not by reference', async () => {
        expect(
            await isSubstantive(
                {
                    ingredients: [{ ...SAME_INGREDIENT, quantity: { kind: 'range', low: 2, high: 3 } }],
                    steps: [SAME_STEP],
                },
                { quantity: '2', quantityHigh: '3' },
            ),
        ).toBe(false);
    });

    it('narrowing a RANGE back to an exact quantity is substantive', async () => {
        expect(
            await isSubstantive(
                { ingredients: [{ ...SAME_INGREDIENT, quantity: { kind: 'exact', value: 2 } }] },
                {
                    quantity: '2',
                    quantityHigh: '3',
                },
            ),
        ).toBe(true);
    });

    it('dropping a stated quantity to ABSENT is substantive', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, quantity: { kind: 'absent' } }] })).toBe(true);
    });

    it('an ingredient UNIT-only change is substantive', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, unit: 'tbsp' }] })).toBe(true);
    });

    it('an ingredient displayText-only change is substantive', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, displayText: 'minced' }] })).toBe(true);
    });

    it('an ingredient note-only change is substantive', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, note: '10 inch' }] })).toBe(true);
    });

    /**
     * U26/U27 — the same trap as the range case above, one field further on. `ingredientsChanged` is a
     * POSITIVE enumeration, so a line field it does not name is invisible to it and nothing fails to
     * compile. Left out, an edit that changes ONLY how a cook chops the onion — or which section the line
     * sits in — is saved with `hasSubstantiveEdit: false`: no version is minted, so the previous value is
     * unrecoverable, and C-004 never re-judges visibility for a recipe whose content moved.
     */
    it('an ingredient PREPARATION-only change is substantive', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, preparation: 'roughly torn' }] })).toBe(true);
    });

    it('an ingredient GROUP-LABEL-only change is substantive — moving a line changes what the recipe says', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, groupLabel: 'For the topping' }] })).toBe(
            true,
        );
    });

    // ⛔ The other half, and the one a careless `!== undefined` comparison breaks: a patch that carries
    // NEITHER field against a row that stores NEITHER must read as unchanged. Without the `?? null`
    // normalization on both sides, `undefined !== null` makes every metadata-only PATCH mint a version.
    it('a patch stating neither preparation nor group, against a line storing neither, is NOT substantive', async () => {
        expect(await isSubstantive({ ingredients: [SAME_INGREDIENT], steps: [SAME_STEP] })).toBe(false);
    });

    // CLEARING is an edit too: removing "finely chopped" changes what a cook makes.
    it('CLEARING a stored preparation is substantive', async () => {
        expect(await isSubstantive({ ingredients: [SAME_INGREDIENT] }, { preparation: 'finely chopped' })).toBe(true);
    });

    it('CLEARING a stored group label (ungrouping a line) is substantive', async () => {
        expect(await isSubstantive({ ingredients: [SAME_INGREDIENT] }, { groupLabel: 'For the marinade' })).toBe(true);
    });

    it('an ingredientId SWAP is substantive', async () => {
        expect(await isSubstantive({ ingredients: [{ ...SAME_INGREDIENT, ingredientId: 'ing-B' }] })).toBe(true);
    });

    it('adding an ingredient (length change) is substantive', async () => {
        expect(
            await isSubstantive({ ingredients: [SAME_INGREDIENT, { ...SAME_INGREDIENT, ingredientId: 'ing-B' }] }),
        ).toBe(true);
    });

    it('a step INSTRUCTION-only change is substantive', async () => {
        expect(await isSubstantive({ steps: [{ instruction: 'Chop', timerSeconds: 45 }] })).toBe(true);
    });

    it('a step TIMER-only change is substantive', async () => {
        expect(await isSubstantive({ steps: [{ instruction: 'Mix', timerSeconds: 99 }] })).toBe(true);
    });

    it('adding a step (length change) is substantive', async () => {
        expect(await isSubstantive({ steps: [SAME_STEP, { instruction: 'Rest' }] })).toBe(true);
    });
});

describe('RecipesService.setVisibility — C-004 policy gate (Tier-2)', () => {
    it('⛔ refuses a contained test principal’s flip to PUBLIC with 403 TEST_PRINCIPAL_CONTAINED (ADR-0040)', async () => {
        const setVisibility = vi.fn();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ sourceType: 'user_created', visibility: 'private' })),
            setVisibility,
        });

        const error = await catchError(
            newService(dal).setVisibility(containedTestPrincipal(), 'r-1', RecipeVisibility.PUBLIC, undefined),
        );

        expect(apiErrorCode(error)).toBe('TEST_PRINCIPAL_CONTAINED');
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('throws RECIPE_NOT_FOUND when the recipe is absent', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(undefined) });
        const error = await catchError(
            newService(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('throws NOT_OWNER when the caller does not own the recipe', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable()) });
        const error = await catchError(
            newService(dal).setVisibility(principal({ userId: OTHER }), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.NOT_OWNER);
    });

    // REWRITTEN for ADR-0073 (was: free-tier user_created -> private is INVALID_VISIBILITY). The refusal is now for want of
    // a slot and carries used/limit; the full truth table is in `recipes.service.privateSlots.test.ts`.
    it('DENIES a free-tier user_created -> private with NO slot left (PRIVATE_SLOTS_FULL) and never writes', async () => {
        const setVisibility = vi.fn();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ sourceType: 'user_created' })),
            lockSlotFacts: vi.fn<RecipesDal['lockSlotFacts']>().mockResolvedValue(
                lockedFactsOf(
                    makeRecipeRow({
                        visibility: 'public',
                        status: 'published',
                        sourceType: 'user_created',
                        sourceKind: null,
                    }),
                ),
            ),
            lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT),
            setVisibility,
        });

        const error = await catchError(
            newService(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('ALLOWS premium user_created → private and persists it, in the write transaction', async () => {
        const updated = aggregate({ sourceType: 'user_created', visibility: 'private' });
        const setVisibility = vi.fn().mockResolvedValue(updated);
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ sourceType: 'user_created' })),
            setVisibility,
        });

        const res = await newService(dal).setVisibility(premiumPrincipal(), 'r-1', RecipeVisibility.PRIVATE, undefined);

        expect(setVisibility).toHaveBeenCalledWith('r-1', 'private', FAKE_TX, undefined, false);
        expect(res.visibility).toBe('private');
    });

    // REWRITTEN for ADR-0073: a premium SCOPE must not unlock anything. Proven now by a full cook still being counted.
    it('derives premium from permissions, not scopes (a premium SCOPE is still counted against the limit)', async () => {
        const setVisibility = vi.fn();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ sourceType: 'user_created' })),
            lockSlotFacts: vi.fn<RecipesDal['lockSlotFacts']>().mockResolvedValue(
                lockedFactsOf(
                    makeRecipeRow({
                        visibility: 'public',
                        status: 'published',
                        sourceType: 'user_created',
                        sourceKind: null,
                    }),
                ),
            ),
            lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT),
            setVisibility,
        });

        // `premium` in scopes and permissions, not roles → still free-tier → counted → refused for want of a slot.
        const error = await catchError(
            newService(dal).setVisibility(
                principal({ scopes: ['premium'], permissions: ['premium'] }),
                'r-1',
                RecipeVisibility.PRIVATE,
                undefined,
            ),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('re-throws RECIPE_NOT_FOUND when the row vanished before the write (concurrent tombstone)', async () => {
        const setVisibility = vi.fn().mockResolvedValue(undefined);
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ sourceType: 'user_created' })),
            setVisibility,
        });

        const error = await catchError(
            newService(dal).setVisibility(premiumPrincipal(), 'r-1', RecipeVisibility.PUBLIC, undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });
});

describe('RecipesService.clone — content fidelity + provenance (Tier-2)', () => {
    it('copies content (ingredient displayText, step timer) + retains provenance, and never mutates the source', async () => {
        const source: RecipeAggregate = {
            recipe: makeRecipeRow({
                id: 'src',
                ownerId: OTHER,
                visibility: 'public',
                origin: 'publicDomain',
                sourceUrl: 'https://example.com/r',
                sourceAttribution: 'Chef Ada',
                title: 'Original',
            }),
            steps: [makeRecipeStepRow({ recipeId: 'src', stepNumber: 1, instruction: 'Bake', timerSeconds: 600 })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: 'src',
                    foodLookupId: 'ing-A',
                    quantity: '2',
                    unit: 'cup',
                    displayText: 'sifted',
                    sortOrder: 0,
                }),
            ],
        };
        const create = vi.fn().mockResolvedValue({ ...source, recipe: makeRecipeRow({ id: 'clone', ownerId: OWNER }) });
        const update = vi.fn();
        const setVisibility = vi.fn();
        const softDelete = vi.fn();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(source),
            create,
            update,
            setVisibility,
            softDelete,
        });

        await newService(dal).clone(principal(), 'src', undefined);

        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                ownerId: OWNER,
                title: 'Original',
                sourceType: 'imported_public',
                sourceUrl: 'https://example.com/r',
                sourceAttribution: 'Chef Ada', // retained verbatim for an imported source
                clonedFromId: 'src',
                hasSubstantiveEdit: false,
                visibility: 'public', // defaultCloneVisibility(imported_public)
                // The clone keeps the BINDING and every fact about the line; it stores no name (plan 002 R9).
                ingredients: [
                    {
                        foodLookupId: 'ing-A',
                        quantity: { kind: 'exact', value: 2 },
                        unit: 'cup',
                        displayText: 'sifted',
                        // The source line carried no text, so there is nothing for the owner to have written (ADR-0090).
                        sourceLineTranscribedByOwner: false,
                        sortOrder: 0,
                    },
                ],
                // The search text the CLONER's read gives the lines — the fixture names every food "Onion", then the line's own words.
                ingredientNamesText: 'Onion sifted',
                steps: [{ instruction: 'Bake', timerSeconds: 600 }],
            }),
            FAKE_TX,
        );
        // The ORIGINAL is never touched.
        expect(update).not.toHaveBeenCalled();
        expect(setVisibility).not.toHaveBeenCalled();
        expect(softDelete).not.toHaveBeenCalled();
    });

    it('clones an imported_paid source (owner clones own) to the PRIVATE default', async () => {
        const source: RecipeAggregate = {
            recipe: makeRecipeRow({
                id: 'src',
                ownerId: OWNER,
                visibility: 'private',
                origin: 'paidSite',
                sourceAttribution: 'Book',
            }),
            steps: [],
            ingredients: [],
        };
        const create = vi.fn().mockResolvedValue({
            ...source,
            recipe: makeRecipeRow({ id: 'c', ownerId: OWNER, visibility: 'private' }),
        });
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(source), create });

        await newService(dal).clone(principal(), 'src', undefined);

        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ visibility: 'private', sourceType: 'imported_paid' }),
            FAKE_TX,
        );
    });

    it('W-03: records NO attribution (never the original owner id) when a user_created source carries none', async () => {
        const source: RecipeAggregate = {
            recipe: makeRecipeRow({
                id: 'src',
                ownerId: OTHER,
                visibility: 'public',
                sourceType: 'user_created',
                sourceAttribution: null,
            }),
            steps: [],
            ingredients: [],
        };
        const create = vi.fn().mockResolvedValue({ ...source, recipe: makeRecipeRow({ id: 'c', ownerId: OWNER }) });
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(source), create });

        await newService(dal).clone(principal(), 'src', undefined);

        // Rewritten for W-03: this test used to pin `sourceAttribution` containing the source owner's id, which put a
        // raw user id into a display string on Discover. Provenance is `clonedFromId` alone.
        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({ clonedFromId: 'src', sourceAttribution: undefined }),
            FAKE_TX,
        );
    });

    it('rejects a non-owner cloning a PRIVATE recipe with 404 (W8-a.4 IDOR), never creating', async () => {
        // An unreadable source is 404 — indistinguishable from a missing id, not a 403 that confirms it exists.
        const source: RecipeAggregate = {
            recipe: makeRecipeRow({ id: 'src', ownerId: OTHER, visibility: 'private', sourceType: 'user_created' }),
            steps: [],
            ingredients: [],
        };
        const create = vi.fn();
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(source), create });

        const error = await catchError(newService(dal).clone(principal(), 'src', undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
        expect(create).not.toHaveBeenCalled();
    });

    it('throws RECIPE_NOT_FOUND when the clone source does not exist', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(undefined) });
        const error = await catchError(newService(dal).clone(principal(), 'missing', undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });
});

// ── S-R6: a write's bindings are read in ONE batch, never a serial per-line loop ────
describe('RecipesService — a write reads its bindings in one batch (S-R6)', () => {
    const ID_A = '00000000-0000-4000-8000-0000000000a1';
    const ID_B = '00000000-0000-4000-8000-0000000000b2';
    const ID_C = '00000000-0000-4000-8000-0000000000c3';

    /** A 3-line create DTO: A, B, then A again (a repeated binding across two lines). */
    const MULTI_LINE_DTO: CreateRecipeDto = {
        publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        title: 'Stew',
        cuisine: 'Irish',
        servings: 2,
        prepTimeMinutes: 5,
        cookTimeMinutes: 10,
        totalTimeMinutes: 15,
        ingredients: [
            { ingredientId: ID_A, quantity: { kind: 'exact', value: 1 } },
            { ingredientId: ID_B, quantity: { kind: 'exact', value: 2 } },
            { ingredientId: ID_A, quantity: { kind: 'exact', value: 3 } },
        ],
        steps: [{ instruction: 'Simmer' }],
    };

    /** Shared root bindings for the given ids. */
    function bindings(...ids: readonly string[]): FoodLookupsDal {
        return fakeFoodLookupsDal(...ids.map((id) => makeRootArm({ lookupId: id, foodId: `food-${id}` })));
    }

    function serviceWith(
        lookups: FoodLookupsDal,
        dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) }),
    ) {
        return makeRecipesService({ dal, lookups, foodNutrition: nutritionGatewayDouble });
    }

    it('reads every line’s binding in ONE call — never one call per line', async () => {
        const lookups = bindings(ID_A, ID_B);

        await serviceWith(lookups).create(principal(), MULTI_LINE_DTO, undefined);

        // The plan's read is the FIRST; the detail read's later one covers the (empty) persisted aggregate.
        const calls = vi.mocked(lookups.findByIds).mock.calls;
        expect(calls[0]?.[0]).toStrictEqual([ID_A, ID_B, ID_A]);
        expect(calls.every((call) => call[0].length !== 1)).toBe(true);
    });

    it('a line naming a binding that does not exist throws UNKNOWN_INGREDIENT before anything is written', async () => {
        const dal = fakeRecipesDal({ create: vi.fn() });

        const error = await catchError(serviceWith(bindings(ID_B), dal).create(principal(), MULTI_LINE_DTO, undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.UNKNOWN_INGREDIENT);
        expect(dal.create).not.toHaveBeenCalled();
    });

    it('persists lines in INPUT order, and a repeated binding keeps BOTH of its lines', async () => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        await serviceWith(bindings(ID_A, ID_B, ID_C), dal).create(
            principal(),
            {
                ...MULTI_LINE_DTO,
                ingredients: [
                    { ingredientId: ID_C, quantity: { kind: 'exact', value: 1 } },
                    { ingredientId: ID_A, quantity: { kind: 'exact', value: 2 } },
                    { ingredientId: ID_B, quantity: { kind: 'exact', value: 3 } },
                    { ingredientId: ID_A, quantity: { kind: 'exact', value: 4 } },
                ],
            },
            undefined,
        );

        const createArg = vi.mocked(dal.create).mock.calls[0]![0];
        // Input order preserved (C, A, B, A) with sortOrder matching position — NOT the read's order.
        expect(createArg.ingredients.map((line) => [line.foodLookupId, line.sortOrder])).toEqual([
            [ID_C, 0],
            [ID_A, 1],
            [ID_B, 2],
            [ID_A, 3],
        ]);
    });
});

/*
 * ⛔ The write-time lead-calorie suite was U10 REMOVED. It asserted that create/update recomputed a
 * DENORMALIZED column and forwarded it to the DAL — behaviour that no longer exists, because the column is
 * gone and the figure is derived on every detail read from food's live data instead. Keeping the tests
 * would have pinned a design the unit deleted.
 */

/**
 * U26/U27 — THE FIVE PLACES A NEW LINE FIELD HAS TO BE ADDED, and the ONE reason they need a suite of
 * their own: **not one of them is enforced by the compiler.**
 *
 * `toIngredientResponse`, the planner's `toLineInput`, `toClonedLineInput` (clone), the version-snapshot
 * builder and `ingredientsChanged` are each a POSITIVE field-by-field enumeration built from conditional
 * spreads — the idiom TypeScript's excess-property check cannot see through. `ingredientsChanged`'s own
 * docstring says so outright: _"a newly-modelled part of a quantity is invisible to it by construction and
 * nothing would fail to compile."_ The clone mapper already shipped this exact defect once, for `sourceLine`,
 * and `clone.service.test.ts` carries the pin that was added when it was noticed.
 *
 * So every case below is written to KILL a specific deletion. Removing the two fields from any one of the
 * five sites must red exactly one of these and leave the rest green.
 */
describe('RecipesService — preparation + groupLabel travel with the line (U26/U27)', () => {
    /** A one-line aggregate carrying both new columns populated. */
    const groupedAggregate = (): RecipeAggregate => {
        const recipe = makeRecipeRow({ id: 'r-1', ownerId: OWNER, deletedAt: null });

        return {
            recipe,
            steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Mix' })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: recipe.id,
                    foodLookupId: 'ing-A',
                    quantity: '2',
                    unit: 'cup',
                    displayText: '2 cups onion, finely chopped',
                    preparation: 'finely chopped',
                    groupLabel: 'For the marinade',
                    sortOrder: 0,
                }),
            ],
        };
    };

    it('the DETAIL read emits both fields when the columns carry them', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(groupedAggregate()) });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(res.ingredients[0]).toMatchObject({
            name: 'Onion',
            preparation: 'finely chopped',
            groupLabel: 'For the marinade',
        });
    });

    // ⛔ U26's headline assertion. The name is what a `food_id` resolves to in the catalog; the preparation
    // is what THIS recipe does to it. A projection that concatenated them would produce a name matching no
    // catalog row — and it is the shape `versions/model.ts`'s preview uses for `displayText`, so it is one
    // copy-paste away at all times.
    it('⛔ NEVER folds the preparation into the food NAME, on read', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(groupedAggregate()) });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(res.ingredients[0]?.name).toBe('Onion');
        expect(res.ingredients[0]?.name).not.toContain('finely chopped');
    });

    // ⛔ `displayText` (the wire name for `display_text`), `note` and `preparation` are DIFFERENT FACTS with different
    // producers — U26 resolved that rather than renaming one into the other. This pins that both reach the
    // wire independently, so a later "these look redundant, drop one" edit reds here.
    it('emits `displayText` and `preparation` as SEPARATE keys — U26 did not merge them', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(groupedAggregate()) });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });

        expect(res.ingredients[0]?.displayText).toBe('2 cups onion, finely chopped');
        expect(res.ingredients[0]?.preparation).toBe('finely chopped');
    });

    // ⛔ `null` → the key is OMITTED, never emitted as `''`. `recipeIngredientViewSchema` rejects `''`
    // (`min(1)`), so emitting a blank is a body this server can write and no client can read — the exact
    // break `displayText` had before its `min(1)` landed.
    it('OMITS both keys for an ungrouped, unprepared line rather than emitting `""`', async () => {
        const bare: RecipeAggregate = {
            recipe: makeRecipeRow({ id: 'r-2', ownerId: OWNER, deletedAt: null }),
            steps: [makeRecipeStepRow({ recipeId: 'r-2', stepNumber: 1, instruction: 'Mix' })],
            ingredients: [
                makeIngredientLineRow({
                    recipeId: 'r-2',
                    foodLookupId: 'ing-A',
                    preparation: null,
                    groupLabel: null,
                }),
            ],
        };
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(bare) });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-2', caller: undefined, budget: 'read' });

        expect(res.ingredients[0]).not.toHaveProperty('preparation');
        expect(res.ingredients[0]).not.toHaveProperty('groupLabel');
    });

    // ⛔ A whole recipe's read must parse under the PUBLISHED read schema, not merely look right in a
    // `toMatchObject`. `recipeIngredientViewSchema` is a NON-STRICT `z.object`, which silently STRIPS an
    // unlisted key — so a field added to the service and forgotten on the schema would vanish client-side
    // with every server test green. Parsing through the schema is what detects that.
    it('round-trips through the PUBLISHED read schema, which would otherwise strip an unlisted key', async () => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(groupedAggregate()) });

        const res = await newService(dal).getById({ viewerId: OWNER, id: 'r-1', caller: undefined, budget: 'read' });
        const parsed = recipeIngredientViewSchema.parse(res.ingredients[0]);

        expect(parsed.preparation).toBe('finely chopped');
        expect(parsed.groupLabel).toBe('For the marinade');
    });

    /** The lines `RecipesService.create` handed the DAL for the given body. */
    const persistedLines = async (over: Partial<CreateRecipeDto>): Promise<Record<string, unknown>[]> => {
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        await newService(dal).create(principal(), { ...CREATE_DTO, ...over }, undefined);

        return (dal.create as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0].ingredients;
    };

    it('carries both from the CREATE body through to the persisted line', async () => {
        const lines = await persistedLines({
            ingredients: [
                {
                    ingredientId: '00000000-0000-4000-8000-0000000000ff',
                    quantity: { kind: 'exact', value: 2 },
                    unit: 'cup',
                    preparation: 'finely chopped',
                    groupLabel: 'For the marinade',
                },
            ],
        });

        expect(lines[0]).toMatchObject({ preparation: 'finely chopped', groupLabel: 'For the marinade' });
    });

    it('OMITS both on the persisted line when the body states neither', async () => {
        const lines = await persistedLines({});

        expect(lines[0]).not.toHaveProperty('preparation');
        expect(lines[0]).not.toHaveProperty('groupLabel');
    });
});

/**
 * ⛔ EVERY ROUTE STATES ITS FOOD-LATENCY BUDGET — required, so a new detail path is a compile error until it does.
 *
 * A response to a COMMITTED write (create, update, clone, visibility) is `'postCommit'`: its nutrition is extra
 * information on a result that already succeeded, and a slow food service must not hold that success past the
 * recipe client's own deadline. The GET detail is a READ and keeps `'read'`. Observed at the assembler seam,
 * which is where the budget becomes a client choice.
 */
describe('RecipesService — the nutrition latency budget each route states', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    const budgetOf = (spy: ReturnType<typeof vi.spyOn>): unknown =>
        (spy.mock.calls.at(-1)?.[2] as { budget?: unknown } | undefined)?.budget;

    it("create answers on the 'postCommit' budget", async () => {
        const spy = vi.spyOn(RecipeDetailAssembler.prototype, 'toDetailResponse');
        const dal = fakeRecipesDal({ create: vi.fn().mockResolvedValue(aggregate()) });

        await newService(dal).create(principal(), CREATE_DTO, undefined);

        expect(budgetOf(spy)).toBe('postCommit');
    });

    it("update answers on the 'postCommit' budget", async () => {
        const spy = vi.spyOn(RecipeDetailAssembler.prototype, 'toDetailResponse');
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ currentVersion: 1 })),
            update: vi.fn().mockResolvedValue(aggregate({ currentVersion: 2 })),
        });

        await newService(dal).update(
            principal(),
            'r-1',
            { expectedVersion: 1, title: 'Renamed' } as UpdateRecipeDto,
            undefined,
        );

        expect(budgetOf(spy)).toBe('postCommit');
    });

    it("setVisibility answers on the 'postCommit' budget", async () => {
        const spy = vi.spyOn(RecipeDetailAssembler.prototype, 'toDetailResponse');
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(publishable({ sourceType: 'user_created' })),
            setVisibility: vi.fn().mockResolvedValue(aggregate({ sourceType: 'user_created' })),
        });

        await newService(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PUBLIC, undefined);

        expect(budgetOf(spy)).toBe('postCommit');
    });

    it("clone answers on the 'postCommit' budget", async () => {
        const spy = vi.spyOn(RecipeDetailAssembler.prototype, 'toDetailResponse');
        const source = aggregate({ ownerId: OTHER, visibility: 'public', status: 'published' });
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(source),
            create: vi.fn().mockResolvedValue({ ...source, recipe: makeRecipeRow({ id: 'c', ownerId: OWNER }) }),
        });

        await newService(dal).clone(principal(), 'r-1', undefined);

        expect(budgetOf(spy)).toBe('postCommit');
    });

    it('getById answers on the budget its caller states', async () => {
        const spy = vi.spyOn(RecipeDetailAssembler.prototype, 'toDetailResponse');
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(publishable({ visibility: 'public' })) });
        const service = newService(dal);

        await service.getById({ viewerId: OTHER, id: 'r-1', caller: undefined, budget: 'read' });
        expect(budgetOf(spy)).toBe('read');

        await service.getById({ viewerId: OTHER, id: 'r-1', caller: undefined, budget: 'postCommit' });
        expect(budgetOf(spy)).toBe('postCommit');
    });
});

/**
 * `findEditableAggregate` — the one check a line-level command runs BEFORE it writes anything (plan 002 U5): the
 * caller owns the recipe, and the version they edited is still the current one. The rebind resolves a food and
 * records a correction before it re-saves the recipe, so both checks must come first.
 */
describe('RecipesService.findEditableAggregate', () => {
    it('returns the aggregate to its owner at the current version', async () => {
        const current = publishable({ currentVersion: 4 });
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(current) });

        await expect(newService(dal).findEditableAggregate(OWNER, 'r-1', 4, undefined)).resolves.toBe(current);
    });

    it.each([
        ['a missing recipe', undefined, OWNER, RecipeErrorCode.RECIPE_NOT_FOUND],
        [
            'another cook’s PRIVATE recipe — 404, never confirming it exists',
            aggregate({ visibility: 'private' }),
            OTHER,
            RecipeErrorCode.RECIPE_NOT_FOUND,
        ],
        ['another cook’s public recipe — 403', aggregate({ visibility: 'public' }), OTHER, RecipeErrorCode.NOT_OWNER],
    ] as const)('refuses %s', async (_case, found, viewer, code) => {
        const dal = fakeRecipesDal({ findById: vi.fn().mockResolvedValue(found) });

        const error = await catchError(newService(dal).findEditableAggregate(viewer, 'r-1', 1, undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(code);
    });

    it('⛔ raises the SAME enriched VERSION_CONFLICT the update path raises when the version is stale', async () => {
        const current = publishable({ currentVersion: 5, title: 'Server title' });
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(current),
            readConflict: vi.fn().mockResolvedValue({ current }),
        });

        const error = await catchError(newService(dal).findEditableAggregate(OWNER, 'r-1', 3, undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.VERSION_CONFLICT);
        expect(isRecipeDomainError(error) && error.details).toMatchObject({
            currentVersion: 5,
            conflictingVersion: 3,
            server: { versionNumber: 5, snapshot: { title: 'Server title' } },
        });
    });
});
