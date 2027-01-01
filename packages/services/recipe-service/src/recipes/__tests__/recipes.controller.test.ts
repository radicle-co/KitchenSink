/**
 * T026-test — unit tests for {@link RecipesController} over a fake {@link RecipesService}.
 *
 * Asserts the thin controller's only responsibilities: it receives the owner key / principal already
 * resolved by the `@OwnerId()` / `@CurrentPrincipal()` decorators, delegates to the service with the
 * right arguments, and returns the service's result verbatim. The "missing principal → 401" path now
 * lives on the decorators and is covered by `auth/__tests__/currentPrincipal.decorator.test.ts`. HTTP
 * status codes (`201`/`204`) are declared with framework decorators and verified by the integration/e2e
 * specs.
 */
import { describe, it, expect, vi } from 'vitest';
import { RecipeErrorCode } from '@kitchensink/recipe-core';

import { RecipesController } from '../recipes.controller.js';
import type { RecipesService } from '../recipes.service.js';
import type { RecipeAddressDal } from '../dal/recipeAddress.dal.js';
import type { AnalyticsService } from '../../analytics/analytics.service.js';
import type { Principal } from '../../auth/principal.js';
import type { CreateRecipeDto } from '../dto/createRecipe.dto.js';
import type { UpdateRecipeDto } from '../dto/updateRecipe.dto.js';
import type { ListRecipesQueryDto } from '../dto/listRecipes.query.dto.js';
import type { RecipeResponse } from '../dto/recipeResponse.dto.js';
import type { CloneRecipeDto } from '../dto/cloneRecipe.dto.js';
import type { SetVisibilityDto } from '../dto/setVisibility.dto.js';
import type { RecipeDetailAssembler } from '../recipeDetail.assembler.js';
import type { IngredientRebindService } from '../ingredientRebind.service.js';
import type { RebindIngredientLineDto } from '../dto/rebindIngredientLine.dto.js';

/** The caller's opaque bearer, forwarded to the food service for the nutrition read (U10). */
const CALLER = { kind: 'caller-token' } as never;

const OWNER = '01J000000000000000000FREE0';
const PRINCIPAL: Principal = {
    userId: OWNER,
    sub: 'clerk_sub',
    scopes: [],
    permissions: [],
    roles: ['premium'],
    principalKind: 'real',
    containment: 'enforce',
};

function fakeService(overrides: Partial<RecipesService> = {}): RecipesService {
    return {
        create: vi.fn(),
        getById: vi.fn(),
        list: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        clone: vi.fn(),
        setVisibility: vi.fn(),
        ...overrides,
    } as unknown as RecipesService;
}

const RESPONSE = { id: 'r-1', ownerId: OWNER } as unknown as RecipeResponse;

/**
 * U3/ADR-0030 §8: the analytics collaborator — sync-void `capture` (view events) plus the awaited
 * `readImpactSignals` count read the detail handler composes onto the response.
 */
function fakeAnalytics(impact?: { saveCount: number; viewCount: number }): {
    capture: ReturnType<typeof vi.fn>;
    readImpactSignals: ReturnType<typeof vi.fn>;
} {
    return { capture: vi.fn(), readImpactSignals: vi.fn().mockResolvedValue(impact) };
}

function makeController(
    service: RecipesService,
    analytics: ReturnType<typeof fakeAnalytics> = fakeAnalytics(),
    rebind: Pick<IngredientRebindService, 'rebind'> = { rebind: vi.fn() },
    // Unless a case says otherwise, the address already is the row id.
    addresses: Pick<RecipeAddressDal, 'findRowId'> = {
        findRowId: vi.fn((address: string) => Promise.resolve(address)),
    },
): RecipesController {
    // ⚠️ The assembler is a stub here on purpose: none of these cases drives the nutrition-batch route, which
    // is the only one that reaches it. `recipeNutritionBatch.controller.test.ts` is where that route is pinned.
    return new RecipesController(
        service,
        {} as unknown as RecipeDetailAssembler,
        analytics as unknown as AnalyticsService,
        rebind as IngredientRebindService,
        addresses as RecipeAddressDal,
    );
}

describe('RecipesController', () => {
    it('rebind delegates the principal, recipe, position, body and caller to the rebind command (plan 002 U5)', async () => {
        const rebind = vi.fn().mockResolvedValue(RESPONSE);
        const controller = makeController(fakeService(), fakeAnalytics(), { rebind });
        const body = {
            expectedVersion: 3,
            target: { kind: 'catalogFood', foodId: 'food-b' },
        } as RebindIngredientLineDto;

        await expect(controller.rebindIngredientLine(PRINCIPAL, CALLER, 'r-1', 2, body)).resolves.toBe(RESPONSE);
        expect(rebind).toHaveBeenCalledWith(PRINCIPAL, 'r-1', 2, body, CALLER);
    });

    it('create delegates the full principal + body and returns the service result', async () => {
        const create = vi.fn().mockResolvedValue(RESPONSE);
        const controller = makeController(fakeService({ create }));
        const body = { title: 'Soup' } as CreateRecipeDto;

        // Create needs the whole principal (not just the owner key) so the service can derive premium
        // for the C-004 visibility gate — assert the verified principal is forwarded verbatim.
        const result = await controller.create(PRINCIPAL, CALLER, body);

        // The caller's bearer is forwarded too (U10): the food service authorizes the nutrition read AS
        // this user, and a dropped credential degrades every recipe to nutrition-absent.
        expect(create).toHaveBeenCalledWith(PRINCIPAL, body, CALLER);
        expect(result).toBe(RESPONSE);
    });

    it('list delegates the owner key + query', async () => {
        const list = vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 20, hasMore: false });
        const controller = makeController(fakeService({ list }));
        const query = { page: 1, pageSize: 20, sortBy: 'updatedAt' } as ListRecipesQueryDto;

        await controller.list(OWNER, query);

        expect(list).toHaveBeenCalledWith(OWNER, query);
    });

    // The address is turned into the row id once; the read, the counts and the recorded view all take the row id.
    it('getById delegates the owner key + the row id its address names', async () => {
        const getById = vi.fn().mockResolvedValue(RESPONSE);
        const analytics = fakeAnalytics();
        const findRowId = vi.fn().mockResolvedValue('row-1');
        const controller = makeController(fakeService({ getById }), analytics, { rebind: vi.fn() }, { findRowId });

        const result = await controller.getById(PRINCIPAL, 'r-1', CALLER);

        expect(findRowId).toHaveBeenCalledWith('r-1');
        // A READ, so the full food-latency budget: a slightly slower right answer beats a degraded one.
        expect(getById).toHaveBeenCalledWith({
            viewerId: OWNER,
            id: 'row-1',
            askedAs: 'r-1',
            caller: CALLER,
            budget: 'read',
        });
        expect(analytics.readImpactSignals).toHaveBeenCalledWith('row-1');
        expect(analytics.capture).toHaveBeenCalledWith(expect.objectContaining({ recipeId: 'row-1' }));
        expect(result).toBe(RESPONSE);
    });

    it('getById reads, counts and records nothing for an address that names no recipe', async () => {
        const getById = vi.fn();
        const analytics = fakeAnalytics();
        const findRowId = vi.fn().mockResolvedValue(undefined);
        const controller = makeController(fakeService({ getById }), analytics, { rebind: vi.fn() }, { findRowId });

        await expect(controller.getById(PRINCIPAL, 'r-1', CALLER)).rejects.toMatchObject({
            code: RecipeErrorCode.RECIPE_NOT_FOUND,
            message: 'Recipe r-1 not found.',
        });
        expect(getById).not.toHaveBeenCalled();
        expect(analytics.readImpactSignals).not.toHaveBeenCalled();
        expect(analytics.capture).not.toHaveBeenCalled();
    });

    // ⛔ REWRITTEN (not relaxed) for the three write routes below: each also asserts the caller's bearer is
    // forwarded. Without it `update`, `setVisibility` and `clone` answer with nutrition from the in-process
    // cache alone — absent on a cold cache, indistinguishable from a food outage.
    // `nutrition.integration.test.ts` proves the outcome.
    it('update delegates the verified principal, caller, id, and body', async () => {
        const update = vi.fn().mockResolvedValue(RESPONSE);
        const controller = makeController(fakeService({ update }));
        const body = { expectedVersion: 1, title: 'Renamed' } as UpdateRecipeDto;

        // Update needs the whole principal (not just the owner key) so the service can derive the editor
        // handle for the version snapshot — assert the verified principal is forwarded verbatim.
        await controller.update(PRINCIPAL, CALLER, 'r-1', body);

        expect(update).toHaveBeenCalledWith(PRINCIPAL, 'r-1', body, CALLER);
    });

    it('remove delegates the owner key + id and resolves void', async () => {
        const deleteFn = vi.fn().mockResolvedValue(undefined);
        const controller = makeController(fakeService({ delete: deleteFn }));

        await expect(controller.remove(OWNER, 'r-1')).resolves.toBeUndefined();
        expect(deleteFn).toHaveBeenCalledWith(OWNER, 'r-1');
    });

    it('clone delegates the verified principal, id and caller, and returns the service result', async () => {
        const clone = vi.fn().mockResolvedValue(RESPONSE);
        const controller = makeController(fakeService({ clone }));

        const result = await controller.clone(PRINCIPAL, CALLER, 'r-1', {} as CloneRecipeDto);

        expect(clone).toHaveBeenCalledWith(PRINCIPAL, 'r-1', CALLER);
        expect(result).toBe(RESPONSE);
    });

    it('setVisibility delegates the principal, id, requested visibility, and caller', async () => {
        const setVisibility = vi.fn().mockResolvedValue(RESPONSE);
        const controller = makeController(fakeService({ setVisibility }));

        const result = await controller.setVisibility(PRINCIPAL, CALLER, 'r-1', {
            visibility: 'private',
        } as SetVisibilityDto);

        expect(setVisibility).toHaveBeenCalledWith(PRINCIPAL, 'r-1', 'private', CALLER, {
            statement: undefined,
            publicConfirmation: undefined,
        });
        expect(result).toBe(RESPONSE);
    });

    // Rewritten for the attestation record: the statement and the confirmation of the SAME request reach the service, so "I wrote
    // this" and Make public are one write. A controller that dropped either would make them two again.
    it('setVisibility forwards the statement and the Public confirmation the request carried', async () => {
        const setVisibility = vi.fn().mockResolvedValue(RESPONSE);
        const controller = makeController(fakeService({ setVisibility }));
        const statement = { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } } as const;
        const publicConfirmation = { version: 'publicConfirm.v1', locale: 'en' } as const;

        await controller.setVisibility(PRINCIPAL, CALLER, 'r-1', {
            visibility: 'public',
            statement,
            publicConfirmation,
        } as SetVisibilityDto);

        expect(setVisibility).toHaveBeenCalledWith(PRINCIPAL, 'r-1', 'public', CALLER, {
            statement,
            publicConfirmation,
        });
    });

    // ── U3: view capture at the DETAIL handler, deliberately not RecipesService.getById ──────────
    // The service method is also reached without a view taking place (a rating write returns the rated
    // recipe's detail through it); capturing there would count those as views, permanently inflating the
    // lifetime counts 015 will consume. The controller handler observes exactly the
    // detail READS — so capture lives here, and the integration suite's zero-view scenarios pin the
    // other routes.

    it('getById captures ONE recipe_viewed event for the verified caller after a successful read (U3)', async () => {
        const getById = vi.fn().mockResolvedValue(RESPONSE);
        const analytics = fakeAnalytics();
        const controller = makeController(fakeService({ getById }), analytics);

        await controller.getById(PRINCIPAL, 'r-1', CALLER);

        expect(analytics.capture).toHaveBeenCalledTimes(1);
        // The ACTING slice of the verified principal — containment is decided at the analytics seam (ADR-0040).
        expect(analytics.capture).toHaveBeenCalledWith({
            type: 'recipe_viewed',
            actor: { userId: OWNER, principalKind: 'real', containment: 'enforce' },
            recipeId: 'r-1',
        });
    });

    it('getById merges the folded counts onto the detail response (ADR-0030 §8)', async () => {
        const getById = vi.fn().mockResolvedValue(RESPONSE);
        const analytics = fakeAnalytics({ saveCount: 3, viewCount: 7 });
        const controller = makeController(fakeService({ getById }), analytics);

        const result = await controller.getById(PRINCIPAL, 'r-1', CALLER);

        expect(analytics.readImpactSignals).toHaveBeenCalledWith('r-1');
        expect(result).toEqual({ ...RESPONSE, impact: { saveCount: 3, viewCount: 7 } });
    });

    it('getById OMITS impact when the analytics read degraded — absent means unknown, never zeros', async () => {
        const getById = vi.fn().mockResolvedValue(RESPONSE);
        const analytics = fakeAnalytics(undefined);
        const controller = makeController(fakeService({ getById }), analytics);

        const result = await controller.getById(PRINCIPAL, 'r-1', CALLER);

        expect(result).toBe(RESPONSE);
        expect('impact' in (result as unknown as Record<string, unknown>)).toBe(false);
    });

    it('getById captures NOTHING when the read fails — a 404/403 is not a view', async () => {
        const getById = vi.fn().mockRejectedValue(new Error('RECIPE_NOT_FOUND'));
        const analytics = fakeAnalytics();
        const controller = makeController(fakeService({ getById }), analytics);

        await expect(controller.getById(PRINCIPAL, 'gone', CALLER)).rejects.toThrow();

        expect(analytics.capture).not.toHaveBeenCalled();
    });

    it('no OTHER handler captures a view — create, list, update, delete, clone are not reads of a detail', async () => {
        const analytics = fakeAnalytics();
        const service = fakeService({
            create: vi.fn().mockResolvedValue(RESPONSE),
            list: vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 20, hasMore: false }),
            update: vi.fn().mockResolvedValue(RESPONSE),
            delete: vi.fn().mockResolvedValue(undefined),
            clone: vi.fn().mockResolvedValue(RESPONSE),
        });
        const controller = makeController(service, analytics);

        await controller.create(PRINCIPAL, CALLER, { title: 'Soup' } as CreateRecipeDto);
        await controller.list(OWNER, { page: 1, pageSize: 20, sortBy: 'updatedAt' } as ListRecipesQueryDto);
        await controller.update(PRINCIPAL, CALLER, 'r-1', { expectedVersion: 1 } as UpdateRecipeDto);
        await controller.remove(OWNER, 'r-1');
        await controller.clone(PRINCIPAL, CALLER, 'r-1', {} as CloneRecipeDto);

        expect(analytics.capture).not.toHaveBeenCalled();
    });
});
