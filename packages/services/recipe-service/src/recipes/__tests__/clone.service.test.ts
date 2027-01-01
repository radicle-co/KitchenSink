/**
 * T047-test — unit tests for {@link RecipesService.clone} (FR-011 recipe clone).
 *
 * A clone creates a NEW recipe owned by the caller with `clonedFromId = source.id`, RETAINS the source's
 * attribution (`sourceType`/`sourceUrl`/`sourceAttribution`), copies content, resets
 * `hasSubstantiveEdit` to false, and sets `visibility` to the C-004 clone default for the source type.
 * Authorization: only a `public` recipe is cloneable by a non-owner; an owner may clone their own
 * (even private). The ORIGINAL is never mutated. No database is involved — a fake DAL captures the
 * create input.
 */
import { HttpException } from '@nestjs/common';
import { describe, it, expect, vi } from 'vitest';

import { RecipeErrorCode } from '@kitchensink/recipe-core';

import { RecipesService } from '../recipes.service.js';
import { makeFakeVersionsService } from '../__fixtures__/versions.fixture.js';
import type { RecipesDal, RecipeAggregate } from '../dal/recipes.dal.js';
import type { FoodLookupArm, FoodRef } from '../../database/schema/foodLookupArm.js';
import type { FoodLookupsDal } from '../../ingredients/dal/foodLookups.dal.js';
import type { FoodRefAnswer } from '../../ingredients/domain/foodRefAnswer.js';
import { canonicalIngredientName } from '../../ingredients/domain/ingredientName.js';
import type { FoodRefsGateway } from '../../ingredients/foodRefs.gateway.js';
import { isRecipeDomainError } from '../recipe.error.js';
import { makeRecipeRow, makeRecipeStepRow, makeIngredientLineRow } from '../../__fixtures__/index.js';
import type { Principal } from '../../auth/principal.js';
import { FAKE_TX } from '../__fixtures__/recipesDal.fixture.js';
import type { RecipeTx } from '../../database/unitOfWork.js';
import { makeRecipesService } from '../__fixtures__/recipesService.fixture.js';
import type { RecipeVisibility } from '@kitchensink/recipe-core';

/**
 * A `FoodNutritionGateway` double for suites that are NOT about nutrition (U10).
 *
 * It answers `absent` — the honest degrade shape — rather than fabricating numbers, so a suite that starts
 * depending on nutrition fails loudly here instead of quietly asserting invented values.
 */
const nutritionGatewayDouble = {
    lookup: async (_caller: unknown, ids: readonly string[]) => ({ byFoodId: new Map(), unansweredIds: new Set(ids) }),
} as never;

const SOURCE_OWNER = '01J0000000000000000000PRO0';
const CLONER = '01J000000000000000000FREE0';
const SOURCE_OWNER_PRINCIPAL: Principal = {
    userId: SOURCE_OWNER,
    sub: 'clerk_pro',
    scopes: [],
    permissions: [],
    roles: [],
    principalKind: 'real',
    containment: 'enforce',
};
const CLONER_PRINCIPAL: Principal = {
    userId: CLONER,
    sub: 'clerk_free',
    scopes: [],
    permissions: [],
    roles: [],
    principalKind: 'real',
    containment: 'enforce',
};
const INGREDIENT_ID = '00000000-0000-4000-8000-0000000000ff';

function sourceAggregate(overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {}): RecipeAggregate {
    const recipe = makeRecipeRow({
        id: 'src-1',
        ownerId: SOURCE_OWNER,
        title: 'Original Dish',
        visibility: 'public',
        sourceType: 'user_created',
        sourceUrl: null,
        sourceAttribution: null,
        clonedFromId: null,
        hasSubstantiveEdit: true,
        ingredientNamesText: 'onion',
        ...overrides,
    });

    return {
        recipe,
        steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Chop', timerSeconds: 30 })],
        ingredients: [
            makeIngredientLineRow({
                recipeId: recipe.id,
                foodLookupId: INGREDIENT_ID,
                quantity: '2',
                unit: 'cup',
                displayText: 'diced',
                sortOrder: 0,
            }),
        ],
    };
}

function fakeDal(source: RecipeAggregate | undefined): { dal: RecipesDal; create: ReturnType<typeof vi.fn> } {
    // The DAL echoes back a created aggregate built from the create input so the response maps cleanly.
    const create = vi
        .fn()
        .mockImplementation(
            async (input: {
                ownerId: string;
                visibility: RecipeVisibility;
                clonedFromId?: string | null;
            }): Promise<RecipeAggregate> => ({
                recipe: makeRecipeRow({
                    id: 'clone-1',
                    ownerId: input.ownerId,
                    visibility: input.visibility,
                    clonedFromId: input.clonedFromId ?? null,
                    hasSubstantiveEdit: false,
                }),
                steps: [],
                ingredients: [],
            }),
        );
    const dal = {
        create,
        findById: vi.fn().mockResolvedValue(source),
        findAll: vi.fn(),
        update: vi.fn(),
        softDelete: vi.fn(),
        setVisibility: vi.fn(),
        findOwnerHiddenFacts: vi.fn(() =>
            Promise.resolve({ ownerHeldFromReaders: false, hasCookSourceEvidence: false }),
        ),
        transaction: vi.fn(async (fn: (tx: RecipeTx) => Promise<unknown>) => fn(FAKE_TX)),
    } as unknown as RecipesDal;

    return { dal, create };
}

function service(dal: RecipesDal): RecipesService {
    return makeRecipesService({
        dal: dal,
        foodNutrition: nutritionGatewayDouble,
    });
}

async function catchError(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }

    throw new Error('Expected the promise to reject, but it resolved.');
}

describe('RecipesService.clone — test-principal containment (ADR-0040)', () => {
    it('⛔ refuses a contained test principal’s clone of ANOTHER user’s recipe, before any write', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ visibility: 'public', ownerId: SOURCE_OWNER }));

        const error = await catchError(
            service(dal).clone({ ...CLONER_PRINCIPAL, principalKind: 'test' }, 'src-1', undefined),
        );

        expect(error instanceof HttpException && error.getStatus()).toBe(403);
        expect(error instanceof HttpException && (error.getResponse() as { code: string }).code).toBe(
            'TEST_PRINCIPAL_CONTAINED',
        );
        expect(create).not.toHaveBeenCalled();
    });

    it('⛔ still 404s a PRIVATE foreign source for a test principal — containment never reveals existence', async () => {
        const { dal } = fakeDal(sourceAggregate({ visibility: 'private', ownerId: SOURCE_OWNER }));

        const error = await catchError(
            service(dal).clone({ ...CLONER_PRINCIPAL, principalKind: 'test' }, 'src-1', undefined),
        );

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('⛔ lets a contained test principal clone its OWN recipe, and the clone defaults to PRIVATE', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ visibility: 'public', ownerId: SOURCE_OWNER }));

        await service(dal).clone({ ...SOURCE_OWNER_PRINCIPAL, principalKind: 'test' }, 'src-1', undefined);

        expect(create.mock.calls[0]?.[0]).toMatchObject({ visibility: 'private' });
    });

    it('lets a test principal clone a foreign public recipe where containment is off', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ visibility: 'public', ownerId: SOURCE_OWNER }));

        await service(dal).clone(
            { ...CLONER_PRINCIPAL, principalKind: 'test', containment: 'off' },
            'src-1',
            undefined,
        );

        expect(create.mock.calls[0]?.[0]).toMatchObject({ visibility: 'public' });
    });
});

describe('RecipesService.clone', () => {
    it('answers 404 for a source with an unknown origin, and writes nothing', async () => {
        const source = sourceAggregate({ visibility: 'public', ownerId: SOURCE_OWNER });
        // The column is text: the word is put on after the factory, which decodes what it is given.
        Object.assign(source.recipe, { origin: 'noSuchOrigin' });
        const { dal, create } = fakeDal(source);

        const error = await catchError(service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
        expect(create).not.toHaveBeenCalled();
    });

    it('copies a source stored as commiseWritten as a recipe with no stated source', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ origin: 'commiseWritten' }));

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as { sourceKind?: unknown; statementKind?: unknown };
        expect(input).toMatchObject({ sourceType: 'user_created' });
        expect(input.sourceKind ?? null).toBeNull();
        expect(input.statementKind ?? null).toBeNull();
    });

    it('throws RECIPE_NOT_FOUND when the source does not exist', async () => {
        const { dal } = fakeDal(undefined);
        const error = await catchError(service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('throws RECIPE_NOT_FOUND (404, not 403) when a non-owner clones a PRIVATE recipe (W8-a.4 IDOR)', async () => {
        const { dal } = fakeDal(sourceAggregate({ visibility: 'private', ownerId: SOURCE_OWNER }));
        const error = await catchError(service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined));

        expect(isRecipeDomainError(error) && error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it('lets the OWNER clone their own private recipe', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ visibility: 'private', ownerId: SOURCE_OWNER }));

        await service(dal).clone(SOURCE_OWNER_PRINCIPAL, 'src-1', undefined);

        expect(create).toHaveBeenCalledTimes(1);
    });

    it('creates a new recipe owned by the caller, linked via clonedFromId, with hasSubstantiveEdit reset', async () => {
        const { dal, create } = fakeDal(sourceAggregate());

        const response = await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                ownerId: CLONER,
                clonedFromId: 'src-1',
                hasSubstantiveEdit: false,
                title: 'Original Dish',
            }),
            FAKE_TX,
        );
        // Owner 2026-10-13: a copy is a DRAFT until the cook edits it and publishes; it is never born published.
        expect(create.mock.calls[0]?.[0]).toMatchObject({ status: 'draft' });
        // Content is carried over: the source's single step + ingredient line.
        const input = create.mock.calls[0]?.[0] as { steps: unknown[]; ingredients: { foodLookupId: string }[] };
        expect(input.steps).toHaveLength(1);
        expect(input.ingredients[0]?.foodLookupId).toBe(INGREDIENT_ID);
        expect(response.ownerId).toBe(CLONER);
    });

    it('⛔ creates a DRAFT even when the source is a published, public recipe (owner 2026-10-13)', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ visibility: 'public', status: 'published' }));

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        expect(create.mock.calls[0]?.[0]).toMatchObject({ status: 'draft' });
    });

    it('retains the source attribution (sourceType/sourceUrl/sourceAttribution) for an imported source', async () => {
        const { dal, create } = fakeDal(
            sourceAggregate({
                origin: 'publicDomain',
                sourceUrl: 'https://example.com/x',
                sourceAttribution: 'Chef A',
            }),
        );

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        expect(create).toHaveBeenCalledWith(
            expect.objectContaining({
                sourceType: 'imported_public',
                sourceUrl: 'https://example.com/x',
                sourceAttribution: 'Chef A',
            }),
            FAKE_TX,
        );
    });

    it('W-03: never synthesizes an attribution from the source owner id for a user_created original', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ sourceType: 'user_created', sourceAttribution: null }));

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as { sourceAttribution?: string };
        // Provenance is `clonedFromId`; a stored "Cloned from <user id>" leaked a raw id onto Discover and survived
        // the original author's erasure.
        expect(input.sourceAttribution).toBeUndefined();
        expect(JSON.stringify(create.mock.calls[0]?.[0])).not.toContain('Cloned from');
    });

    it('clones the source the stored origin names, whatever the deprecated triple says (0103)', async () => {
        const { dal, create } = fakeDal(
            sourceAggregate({
                origin: 'webPage',
                sourceType: 'user_created',
                sourceKind: null,
                statementKind: null,
                sourceUrl: 'https://example.com/x',
            }),
        );

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        expect(create.mock.calls[0]?.[0]).toMatchObject({ sourceType: 'imported_public', sourceKind: 'public_web' });
    });

    it('defaults a user_created / imported_public clone to public visibility', async () => {
        const { dal, create } = fakeDal(sourceAggregate({ origin: 'publicDomain' }));

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        expect(create.mock.calls[0]?.[0]).toMatchObject({ visibility: 'public' });
    });

    it('defaults an imported_paid clone to private visibility (may never be public)', async () => {
        // A paid source is private-only, so the owner clones their own copy.
        const { dal, create } = fakeDal(
            sourceAggregate({ origin: 'paidSite', visibility: 'private', ownerId: SOURCE_OWNER }),
        );

        await service(dal).clone(SOURCE_OWNER_PRINCIPAL, 'src-1', undefined);

        expect(create.mock.calls[0]?.[0]).toMatchObject({ visibility: 'private' });
    });

    it('stores the CLONER’s byline on the clone — they are its author now', async () => {
        const { dal, create } = fakeDal(sourceAggregate());
        const svc = makeRecipesService({
            dal,
            foodNutrition: nutritionGatewayDouble,
            authorHandles: { findByline: vi.fn().mockResolvedValue({ displayName: 'Rose T.', username: 'rose' }) },
        });

        await svc.clone({ ...CLONER_PRINCIPAL, firstName: 'Rose', lastName: 'Tyler' }, 'src-1', undefined);

        expect(create.mock.calls[0]?.[0]).toMatchObject({ authorDisplayName: 'Rose T.', authorUsername: 'rose' });
    });

    it("does not carry the source's erasure mark onto the clone (0104)", async () => {
        const { dal, create } = fakeDal(sourceAggregate({ authorErased: true }));
        const svc = makeRecipesService({ dal, foodNutrition: nutritionGatewayDouble });

        await svc.clone(CLONER_PRINCIPAL, 'src-1', undefined);

        expect(create).toHaveBeenCalledTimes(1);
        expect(create.mock.calls[0]?.[0]).not.toHaveProperty('authorErased');
    });

    it("makes the same clone whatever the source's media key is, and names none in the insert", async () => {
        const insertFor = async (mediaKey: string): Promise<unknown> => {
            const { dal, create } = fakeDal(sourceAggregate({ mediaKey }));
            const svc = makeRecipesService({ dal, foodNutrition: nutritionGatewayDouble });

            await svc.clone(CLONER_PRINCIPAL, 'src-1', undefined);

            return create.mock.calls[0]?.[0];
        };

        const first = await insertFor('3c2b1a0f-9e8d-4c7b-a6f5-4e3d2c1b0a9f');

        expect(first).not.toHaveProperty('mediaKey');
        expect(first).toStrictEqual(await insertFor('7b0f6f0e-2a5a-4c1d-9b6e-1f2a3b4c5d6e'));
    });

    it("records the cloner's editor handle (deriveDisplayName) on the clone snapshot (W6 attribution)", async () => {
        const { dal } = fakeDal(sourceAggregate());
        const versions = makeFakeVersionsService();
        const svc = makeRecipesService({
            dal: dal,
            versions: versions,
            foodNutrition: nutritionGatewayDouble,
        });

        // The CLONER (not the source author) is the editor of the clone's first version.
        await svc.clone({ ...CLONER_PRINCIPAL, firstName: 'Rose', lastName: 'Tyler' }, 'src-1', undefined);

        expect(versions.createSnapshot).toHaveBeenCalledWith(
            expect.objectContaining({ editorDisplayName: 'Rose Tyler' }),
            FAKE_TX,
        );
    });
});

/**
 * The source line on a clone (U11, ADR-0090).
 *
 * ⛔ REWRITTEN for ADR-0090, not weakened. The text still travels: it is what the verification gate judges, and
 * `verificationKey` hashes it, so a clone without it could never be verified and its verdict would stop matching
 * the source's. What changed is WHO it belongs to. The cloner owns the copy, and the owner is the one cook shown a
 * line's source text, so the copy now records whether its owner supplied that text: never for another cook's
 * recipe, and unchanged for the cook's own.
 */
describe('RecipesService.clone — the source line survives, and says who wrote it (U11, ADR-0090)', () => {
    const SOURCE_LINE = '2 heaping cups of well-sifted pastry flour';

    /**
     * The source with one transcribed line.
     *
     * @param transcribedByOwner - The line's flag.
     * @param overrides - Recipe-row overrides.
     * @returns The aggregate.
     */
    function transcribedSource(
        transcribedByOwner: boolean,
        overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {},
    ): RecipeAggregate {
        const source = sourceAggregate(overrides);

        return {
            ...source,
            ingredients: source.ingredients.map((row) => ({
                ...row,
                sourceLine: SOURCE_LINE,
                sourceLineTranscribedByOwner: transcribedByOwner,
            })),
        };
    }

    type ClonedLines = { ingredients: { sourceLine?: string; sourceLineTranscribedByOwner?: boolean }[] } | undefined;

    it('⛔ carries the raw SOURCE LINE onto a clone of another cook’s recipe, marked NOT written by the cloner', async () => {
        // ⛔ THE DATA LOSS THIS STILL PINS. The clone mapper once preserved `displayText` and all four per-line
        // nutrition overrides and silently dropped `source_line`, which `0024_ingredient_source_line.sql` added
        // later. A clone therefore lost the one fact the verification gate needs, permanently.
        //
        // ⛔ AND THE DISCLOSURE THIS PINS. The verdict text travels, but the source cook typed it, not the cloner.
        // Were the flag copied, "owner only" would show the cloner another cook's verbatim words.
        const { dal, create } = fakeDal(transcribedSource(true));

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as ClonedLines;

        expect(input?.ingredients[0]?.sourceLine).toBe(SOURCE_LINE);
        expect(input?.ingredients[0]?.sourceLineTranscribedByOwner).toBe(false);
    });

    it('KEEPS the flag on a clone of the cook’s OWN recipe — they wrote that text', async () => {
        const { dal, create } = fakeDal(transcribedSource(true, { visibility: 'private', ownerId: SOURCE_OWNER }));

        await service(dal).clone(SOURCE_OWNER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as ClonedLines;

        expect(input?.ingredients[0]?.sourceLine).toBe(SOURCE_LINE);
        expect(input?.ingredients[0]?.sourceLineTranscribedByOwner).toBe(true);
    });

    it('never RAISES the flag on a self-clone: a copy of a copy is still not the cook’s text', async () => {
        const { dal, create } = fakeDal(transcribedSource(false, { visibility: 'private', ownerId: SOURCE_OWNER }));

        await service(dal).clone(SOURCE_OWNER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as ClonedLines;

        expect(input?.ingredients[0]?.sourceLineTranscribedByOwner).toBe(false);
    });
});

describe('RecipesService.clone — the preparation and the section survive (U26/U27)', () => {
    /**
     * ⛔ THE SAME DATA LOSS THE SUITE ABOVE PINS, one migration later. The clone mapper is a POSITIVE
     * field-by-field enumeration built from conditional spreads, so a column added to the line is invisible to
     * it and NOTHING FAILS TO COMPILE. That is exactly how `source_line`
     * was dropped from every clone for as long as it existed.
     *
     * Both are facts about THIS LINE that the cloner is copying wholesale — how the onion is chopped, and
     * which section of the list it sits in — so they travel with the line exactly as `display_text` does.
     */
    it('⛔ carries the PREPARATION and the GROUP LABEL onto the clone', async () => {
        const source = sourceAggregate();
        const withBoth: typeof source = {
            ...source,
            ingredients: source.ingredients.map((row) => ({
                ...row,
                preparation: 'finely chopped',
                groupLabel: 'For the marinade',
            })),
        };
        const { dal, create } = fakeDal(withBoth);

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as
            { ingredients: { preparation?: string; groupLabel?: string }[] } | undefined;

        expect(input?.ingredients[0]?.preparation).toBe('finely chopped');
        expect(input?.ingredients[0]?.groupLabel).toBe('For the marinade');
        // ⛔ And the line carries no name to fold them into: its name is derived from the binding.
        expect(input?.ingredients[0]).not.toHaveProperty('ingredientName');
    });

    it('OMITS both on the clone when the source line carried neither, rather than sending `""`', async () => {
        const { dal, create } = fakeDal(sourceAggregate());

        await service(dal).clone(CLONER_PRINCIPAL, 'src-1', undefined);

        const input = create.mock.calls[0]?.[0] as { ingredients: Record<string, unknown>[] } | undefined;

        expect(input?.ingredients[0]).not.toHaveProperty('preparation');
        expect(input?.ingredients[0]).not.toHaveProperty('groupLabel');
    });
});

describe('RecipesService.clone — a line on another author’s PRIVATE food (plan 002 R9, AE10)', () => {
    const PRIVATE_ARM: FoodLookupArm = {
        kind: 'root',
        lookupId: INGREDIENT_ID,
        foodId: 'food-private',
        foodOwnerId: SOURCE_OWNER,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    const CLONER_TOKEN = { kind: 'cloner-token' } as never;

    /** Clone the source as `principal`, with food answering `answer` about the private food. */
    async function cloneWith(principal: Principal, answer: FoodRefAnswer) {
        const { dal } = fakeDal(sourceAggregate({ ingredientNamesText: 'grandma’s rub' }));
        // The DAL persists the clone's lines, so the version snapshot has a line to freeze a name for.
        vi.mocked(dal.create).mockImplementation((clone) =>
            Promise.resolve({
                recipe: makeRecipeRow({ id: 'clone-1', ownerId: clone.ownerId }),
                steps: [],
                ingredients: clone.ingredients.map((line) =>
                    makeIngredientLineRow({ foodLookupId: line.foodLookupId }),
                ),
            }),
        );
        const versions = makeFakeVersionsService();
        const resolve = vi.fn((_caller: unknown, refs: readonly FoodRef[]) =>
            Promise.resolve({
                answers: new Map(refs.map((ref) => [`${ref.kind}:${ref.id}`, answer])),
                degraded: false,
            }),
        );
        const lookups = {
            findByIds: vi.fn((ids: readonly string[]) =>
                Promise.resolve(new Map(ids.filter((id) => id === INGREDIENT_ID).map((id) => [id, PRIVATE_ARM]))),
            ),
        } as unknown as FoodLookupsDal;

        const response = await makeRecipesService({
            dal,
            lookups,
            refs: { resolve } as unknown as FoodRefsGateway,
            versions,
            foodNutrition: nutritionGatewayDouble,
        }).clone(principal, 'src-1', CLONER_TOKEN);

        return {
            response,
            input: vi.mocked(dal).create.mock.calls[0]?.[0],
            snapshot: vi.mocked(versions).createSnapshot.mock.calls[0]?.[0].snapshot,
            resolve,
        };
    }

    it('⛔ keeps the binding, publishes NO name, and counts the line for the banner, when a stranger clones', async () => {
        // Food shows a private food to its author only, so for the cloner its answer is `absent`.
        const { response, input, snapshot, resolve } = await cloneWith(CLONER_PRINCIPAL, { outcome: 'absent' });

        expect(input.ingredients[0]?.foodLookupId).toBe(INGREDIENT_ID);
        // Only the line's own words (`diced`): the private food's name never enters.
        expect(input.ingredientNamesText).toBe('diced');
        expect(snapshot?.ingredients[0]).not.toHaveProperty('ingredientName');
        expect(response.clonePrivateFoodLineCount).toBe(1);
        // The names are read with the CLONER's credential — never the author's view.
        expect(resolve.mock.calls[0]?.[0]).toBe(CLONER_TOKEN);
    });

    it('⛔ publishes no private name even when the AUTHOR clones their own recipe, and counts nothing', async () => {
        const { response, input, snapshot } = await cloneWith(SOURCE_OWNER_PRINCIPAL, {
            outcome: 'found',
            name: canonicalIngredientName('grandma’s rub'),
            status: 'RESOLVED',
            isPrivate: true,
            rootId: 'food-private',
        });

        // Only the line's own words (`diced`): the private food's name never enters.
        expect(input.ingredientNamesText).toBe('diced');
        expect(snapshot?.ingredients[0]).not.toHaveProperty('ingredientName');
        expect(response).not.toHaveProperty('clonePrivateFoodLineCount');
    });
});
