/**
 * ADR-0073 - the free-tier private slots, as `RecipesService` enforces them on create, update (publish), set-visibility
 * and clone.
 *
 * REWRITTEN for the owner ruling of 2026-10-26 (ADR-0073 section 12, spec 001 FR-003b): a draft holds NO slot. A slot
 * is a private recipe that is PUBLISHED and not deleted, so the check runs when a recipe comes to hold one - a private
 * recipe created published, a published recipe made private, a private draft published - and saving a private DRAFT
 * never checks. The old suite refused a private draft at the limit, counted a clone, and had no update (publish) path
 * at all; each of those assertions is replaced below, not edited to pass.
 *
 * Written BEFORE the service change (test-first). It pins what a fake DAL CAN pin: that the per-user lock + count comes
 * before the write, in the write's transaction, that the decision is made from the number it returns, that the refusal is
 * the distinct 403 carrying `used` and `limit`, and which requests skip the count. That the lock really excludes a second
 * connection is `tests/e2e/recipes/privateSlots.e2e.test.ts`, against a real database.
 */
import { describe, expect, it, vi } from 'vitest';

import { RecipeErrorCode, type RecipeSourceType, RecipeVisibility } from '@kitchensink/recipe-core';

import type { Principal } from '../../auth/principal.js';
import {
    makeIngredientLineRow,
    makeRecipeRow,
    makeRecipeStepRow,
    PUBLIC_CONFIRMATION_AS_SHOWN,
} from '../../__fixtures__/index.js';
import { FREE_PRIVATE_SLOT_LIMIT } from '../domain/privateSlotPolicy.js';
import { resolveStatementProvenance } from '../domain/provenancePolicy.js';
import { CURATOR_IMPORT_SCOPE } from '../recipes.schema.js';
import type { ReadableRecipeAggregate, RecipeAggregate, RecipesDal } from '../dal/recipes.dal.js';
import type { CreateRecipeDto } from '../dto/createRecipe.dto.js';
import { lockedFactsOf } from '../__fixtures__/lockedRecipeFacts.fixture.js';
import { fakeRecipesDal, FAKE_TX } from '../__fixtures__/recipesDal.fixture.js';
import { makeRecipesService } from '../__fixtures__/recipesService.fixture.js';
import { isRecipeDomainError, type RecipeDomainError } from '../recipe.error.js';

const LIMIT = FREE_PRIVATE_SLOT_LIMIT;
const WITH_A_FREE_SLOT = [0, LIMIT - 2, LIMIT - 1];
const OWNER = '01J000000000000000000FREE0';
const LINE_LOOKUP_ID = '00000000-0000-4000-8000-0000000000ff';

const nutritionGatewayDouble = {
    lookup: async (_caller: unknown, ids: readonly string[]) => ({ byFoodId: new Map(), unansweredIds: new Set(ids) }),
} as never;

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

const premium = (): Principal => principal({ roles: ['premium'] });

const CREATE_DTO: CreateRecipeDto = {
    publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
    title: 'Soup',
    cuisine: 'Thai',
    servings: 2,
    prepTimeMinutes: 5,
    cookTimeMinutes: 10,
    totalTimeMinutes: 15,
    ingredients: [{ ingredientId: LINE_LOOKUP_ID, quantity: { kind: 'exact', value: 1 } }],
    steps: [{ instruction: 'Mix' }],
};

function aggregate(
    overrides: Partial<Parameters<typeof makeRecipeRow>[0]> = {},
    heldFromReaders = false,
): ReadableRecipeAggregate {
    const recipe = makeRecipeRow({ id: 'r-1', ownerId: OWNER, cuisine: 'Thai', ...overrides });

    return {
        // The read rule's hold, explicit: a held recipe is hidden from every reader but its owner (#536).
        recipe: { ...recipe, heldFromReaders },
        steps: [makeRecipeStepRow({ recipeId: recipe.id, stepNumber: 1, instruction: 'Mix' })],
        // One line and a cuisine, so a patch that only says `status: 'published'` meets the publish requirements and the
        // refusal under test is the SLOT refusal, not PUBLISH_REQUIREMENTS_UNMET.
        ingredients: [makeIngredientLineRow({ recipeId: recipe.id })],
    };
}

function serviceOver(dal: RecipesDal) {
    return makeRecipesService({ dal, foodNutrition: nutritionGatewayDouble });
}

async function refusalOf(promise: Promise<unknown>): Promise<RecipeDomainError> {
    try {
        await promise;
    } catch (error) {
        if (isRecipeDomainError(error)) {
            return error;
        }

        throw error;
    }

    throw new Error('Expected a refusal, but the call resolved.');
}

/** A DAL whose live private count is `used`. */
function dalHolding(used: number, overrides: Partial<RecipesDal> = {}) {
    const lockAndCountPrivateSlots = vi.fn(async () => used);
    const create = vi.fn().mockResolvedValue(aggregate({ visibility: 'private' }));
    const dal = fakeRecipesDal({ lockAndCountPrivateSlots, create, ...overrides });

    return { dal, lockAndCountPrivateSlots, create };
}

describe('RecipesService.create - the order of what its transaction takes', () => {
    /** The byline read, the caller's locks and the slot lock, each recorded as it happens. */
    async function orderOf(imported: boolean): Promise<string[]> {
        const taken: string[] = [];
        const dal = fakeRecipesDal({
            lockAndCountPrivateSlots: vi.fn(() => {
                taken.push('slot lock');

                return Promise.resolve(0);
            }),
            create: vi.fn().mockResolvedValue(aggregate({ visibility: 'private' })),
        });
        const service = makeRecipesService({
            dal,
            foodNutrition: nutritionGatewayDouble,
            authorHandles: {
                findByline: () => {
                    taken.push('byline');

                    return Promise.resolve(undefined);
                },
            },
        });

        const provenance = resolveStatementProvenance({ kind: 'authored' });

        if (provenance === undefined) {
            throw new Error('an authored statement resolves');
        }

        const dto = structuredClone(CREATE_DTO);
        dto.visibility = 'private';

        await service.create(
            principal(),
            dto,
            undefined,
            imported
                ? {
                      provenance,
                      lineOrigins: [{ kind: 'cook' }],
                      beforeLocks: (tx) => {
                          expect(tx).toBe(FAKE_TX);
                          taken.push('import locks');

                          return Promise.resolve();
                      },
                  }
                : undefined,
        );

        return taken;
    }

    it('⛔ reads the byline first, then takes the caller’s locks, then the slot lock', async () => {
        expect(await orderOf(true)).toStrictEqual(['byline', 'import locks', 'slot lock']);
    });

    it('⛔ a create that is no import reads its byline before the slot lock too', async () => {
        expect(await orderOf(false)).toStrictEqual(['byline', 'slot lock']);
    });
});

describe('RecipesService.create - private slots (ADR-0073)', () => {
    it.each(WITH_A_FREE_SLOT)('lets a free cook holding %i private recipes create one more private', async (used) => {
        const { dal, create } = dalHolding(used);

        const response = await serviceOver(dal).create(
            principal(),
            { ...CREATE_DTO, visibility: 'private' },
            undefined,
        );

        expect(create).toHaveBeenCalledWith(expect.objectContaining({ visibility: 'private' }), FAKE_TX);
        expect(response.visibility).toBe('private');
    });

    it.each([LIMIT, LIMIT + 1, LIMIT + 10])(
        'refuses a free cook holding %i with 403 PRIVATE_SLOTS_FULL carrying used and limit, writing nothing',
        async (used) => {
            const { dal, create } = dalHolding(used);

            const error = await refusalOf(
                serviceOver(dal).create(principal(), { ...CREATE_DTO, visibility: 'private' }, undefined),
            );

            expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
            expect(error.details).toEqual({ used, limit: LIMIT });
            expect(create).not.toHaveBeenCalled();
        },
    );

    it.each([LIMIT, LIMIT + 1, LIMIT + 10])(
        'a private DRAFT is saved at %i: a draft holds no slot, so there is no lock, no count and no refusal',
        async (used) => {
            const { dal, lockAndCountPrivateSlots, create } = dalHolding(used);
            create.mockResolvedValue(aggregate({ visibility: 'private', status: 'draft' }));

            const response = await serviceOver(dal).create(
                principal(),
                { ...CREATE_DTO, visibility: 'private', status: 'draft' },
                undefined,
            );

            expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
            expect(create).toHaveBeenCalledWith(
                expect.objectContaining({ visibility: 'private', status: 'draft' }),
                FAKE_TX,
            );
            expect(response.status).toBe('draft');
        },
    );

    it('a private recipe created with an EXPLICIT published status is counted like an omitted one', async () => {
        const { dal, create } = dalHolding(LIMIT);

        const error = await refusalOf(
            serviceOver(dal).create(
                principal(),
                { ...CREATE_DTO, visibility: 'private', status: 'published' },
                undefined,
            ),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(create).not.toHaveBeenCalled();
    });

    it('takes the lock and counts for THIS cook, in the write transaction, BEFORE the row is written', async () => {
        const { dal, lockAndCountPrivateSlots, create } = dalHolding(0);

        await serviceOver(dal).create(principal(), { ...CREATE_DTO, visibility: 'private' }, undefined);

        expect(lockAndCountPrivateSlots).toHaveBeenCalledWith(FAKE_TX, OWNER);
        expect(lockAndCountPrivateSlots.mock.invocationCallOrder[0]).toBeLessThan(
            create.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
        );
    });

    it('decides from the count read UNDER the lock: an answer that changes between two creates changes the verdict', async () => {
        const lockAndCountPrivateSlots = vi
            .fn()
            .mockResolvedValueOnce(LIMIT - 1)
            .mockResolvedValueOnce(LIMIT);
        const create = vi.fn().mockResolvedValue(aggregate({ visibility: 'private' }));
        const service = serviceOver(fakeRecipesDal({ lockAndCountPrivateSlots, create }));
        const dto = { ...CREATE_DTO, visibility: 'private' } as const;

        await expect(service.create(principal(), dto, undefined)).resolves.toBeDefined();
        const second = await refusalOf(service.create(principal(), dto, undefined));

        expect(second.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it('never counts for Premium: no lock, no count, however many they hold', async () => {
        const { dal, lockAndCountPrivateSlots, create } = dalHolding(5_000);

        await serviceOver(dal).create(premium(), { ...CREATE_DTO, visibility: 'private' }, undefined);

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledOnce();
    });

    it('never counts for a PUBLIC create: making a recipe public takes no slot', async () => {
        const { dal, lockAndCountPrivateSlots, create } = dalHolding(LIMIT + 10);
        create.mockResolvedValue(aggregate({ visibility: 'public' }));

        await serviceOver(dal).create(principal(), { ...CREATE_DTO, visibility: 'public' }, undefined);

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });

    it('treats an OMITTED visibility as the public request it defaults to: no count', async () => {
        const { dal, lockAndCountPrivateSlots, create } = dalHolding(LIMIT + 10);
        create.mockResolvedValue(aggregate({ visibility: 'public' }));

        await serviceOver(dal).create(principal(), CREATE_DTO, undefined);

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });

    it('does not mistake a premium SCOPE or PERMISSION for Premium: a full cook is still refused', async () => {
        const { dal, create } = dalHolding(LIMIT);

        const error = await refusalOf(
            serviceOver(dal).create(
                principal({ scopes: ['premium'], permissions: ['premium'] }),
                { ...CREATE_DTO, visibility: 'private' },
                undefined,
            ),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(create).not.toHaveBeenCalled();
    });

    // REWRITTEN for ADR-0077 section 6 (owner ruling 2026-10-29, "Any cook, using a slot"). It used to say an imported_public
    // recipe chosen private by a free cook is refused for want of Premium and a substantive edit, whatever the count.
    const IMPORTED_PUBLIC_DTO = {
        ...CREATE_DTO,
        visibility: 'private',
        source: { sourceType: 'imported_public', sourceUrl: 'https://example.com/r' },
    } as CreateRecipeDto;

    it('imported_public chosen private by a free cook with a slot free is allowed, and counted like any private recipe', async () => {
        const { dal, lockAndCountPrivateSlots, create } = dalHolding(0);

        await serviceOver(dal).create(principal({ scopes: [CURATOR_IMPORT_SCOPE] }), IMPORTED_PUBLIC_DTO, undefined);

        expect(lockAndCountPrivateSlots).toHaveBeenCalledWith(FAKE_TX, OWNER);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it('imported_public chosen private by a free cook at the limit is PRIVATE_SLOTS_FULL, not INVALID_VISIBILITY', async () => {
        const { dal, create } = dalHolding(LIMIT);

        const error = await refusalOf(
            serviceOver(dal).create(principal({ scopes: [CURATOR_IMPORT_SCOPE] }), IMPORTED_PUBLIC_DTO, undefined),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(create).not.toHaveBeenCalled();
    });

    it('a contained test principal on a free plan is held to the same count for a private create', async () => {
        const { dal } = dalHolding(LIMIT);

        const error = await refusalOf(
            serviceOver(dal).create(
                principal({ principalKind: 'test', containment: 'enforce' }),
                { ...CREATE_DTO, visibility: 'private' },
                undefined,
            ),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
    });
});

describe('RecipesService.setVisibility - private slots (ADR-0073)', () => {
    function holding(
        used: number,
        currentVisibility: 'public' | 'private',
        sourceType: RecipeSourceType = 'user_created',
        status: 'draft' | 'published' = 'published',
    ) {
        const found = aggregate({ visibility: currentVisibility, sourceType, status });
        const setVisibility = vi.fn().mockResolvedValue(aggregate({ visibility: 'private', sourceType }));
        const lockAndCountPrivateSlots = vi.fn(async () => used);
        const lockSlotFacts = vi.fn<RecipesDal['lockSlotFacts']>(() =>
            Promise.resolve(
                lockedFactsOf(
                    makeRecipeRow({
                        visibility: currentVisibility,
                        status,
                        sourceType,
                        sourceConfirmedAt: status === 'published' ? new Date('2026-11-10T00:00:00.000Z') : null,
                    }),
                ),
            ),
        );
        const dal = fakeRecipesDal({
            findById: vi.fn<RecipesDal['findById']>().mockResolvedValue(found),
            setVisibility,
            lockAndCountPrivateSlots,
            lockSlotFacts,
        });

        return { dal, setVisibility, lockAndCountPrivateSlots, lockSlotFacts };
    }

    it('lets a free cook holding one under the limit make a public recipe private, writing in the SAME transaction', async () => {
        const { dal, setVisibility } = holding(LIMIT - 1, 'public');

        const response = await serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined);

        expect(setVisibility).toHaveBeenCalledWith('r-1', 'private', FAKE_TX, undefined, false);
        expect(response.visibility).toBe('private');
    });

    it('refuses a free cook holding the limit with PRIVATE_SLOTS_FULL (used and limit at the limit), writing nothing', async () => {
        const { dal, setVisibility } = holding(LIMIT, 'public');

        const error = await refusalOf(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(error.details).toEqual({ used: LIMIT, limit: LIMIT });
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('DOWNGRADE: a cook holding more than the limit is refused a new private recipe, and the refusal says the count', async () => {
        const { dal } = holding(LIMIT + 10, 'public');

        const error = await refusalOf(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(error.details).toEqual({ used: LIMIT + 10, limit: LIMIT });
    });

    it('DOWNGRADE: asking for private on a recipe that is ALREADY private is a no-op, not a refusal, over the limit', async () => {
        const { dal, setVisibility } = holding(LIMIT + 10, 'private');

        const response = await serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined);

        expect(response.visibility).toBe('private');
        expect(setVisibility).toHaveBeenCalledOnce();
    });

    it('decides "already private" from the row read UNDER the lock, not the read before the transaction', async () => {
        // The pre-transaction read says public; by the time the lock is held another request has made it private.
        const { dal, lockSlotFacts } = holding(LIMIT + 10, 'private');
        (dal.findById as ReturnType<typeof vi.fn>).mockResolvedValue(aggregate({ visibility: 'public' }));

        await expect(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        ).resolves.toBeDefined();
        expect(lockSlotFacts).toHaveBeenCalledWith(FAKE_TX, 'r-1');
    });

    it('answers 404 when the row vanished under the lock (a concurrent tombstone)', async () => {
        const { dal, lockSlotFacts } = holding(0, 'public');
        lockSlotFacts.mockResolvedValue(undefined);

        const error = await refusalOf(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
    });

    it.each([LIMIT, LIMIT + 10])(
        'a DRAFT made private at %i is allowed: a draft holds no slot, so it is not refused and nothing is counted against it',
        async (used) => {
            const { dal, setVisibility } = holding(used, 'public', 'user_created', 'draft');

            await expect(
                serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
            ).resolves.toBeDefined();
            expect(setVisibility).toHaveBeenCalledWith('r-1', 'private', FAKE_TX, undefined, false);
        },
    );

    it('decides draft-or-published from the row read UNDER the lock: a draft published meanwhile is counted', async () => {
        // The pre-transaction read says draft; by the time the lock is held an update has published it.
        const { dal } = holding(LIMIT, 'public', 'user_created', 'published');
        (dal.findById as ReturnType<typeof vi.fn>).mockResolvedValue(
            aggregate({ visibility: 'public', status: 'draft' }),
        );

        const error = await refusalOf(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
    });

    it('imported_physical and imported_paid use a slot too: refused at the limit, allowed one under it, no Premium needed', async () => {
        for (const sourceType of ['imported_physical', 'imported_paid'] as const) {
            const allowed = holding(LIMIT - 1, 'public', sourceType);
            const refused = holding(LIMIT, 'public', sourceType);

            await expect(
                serviceOver(allowed.dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
            ).resolves.toBeDefined();
            const error = await refusalOf(
                serviceOver(refused.dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
            );
            expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        }
    });

    it('decides the SOURCE from the row read under the lock: a web link stated meanwhile keeps it from going public', async () => {
        // The pre-transaction read says the cook wrote it; by the time the lock is held a PATCH has stated a web link,
        // which made it a private-only web copy (ADR-0089). Judging the stale source would publish a web copy.
        const { dal, setVisibility, lockSlotFacts } = holding(0, 'private');
        lockSlotFacts.mockResolvedValue(
            lockedFactsOf(
                makeRecipeRow({
                    visibility: RecipeVisibility.PRIVATE,
                    status: 'published',
                    sourceType: 'imported_public',
                    sourceKind: 'public_web',
                    statementKind: 'source',
                    sourceConfirmedAt: new Date('2026-11-10T00:00:00.000Z'),
                }),
            ),
        );

        const error = await refusalOf(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PUBLIC, undefined),
        );

        expect(error.code).toBe(RecipeErrorCode.INVALID_VISIBILITY);
        expect(lockSlotFacts).toHaveBeenCalledWith(FAKE_TX, 'r-1');
        expect(setVisibility).not.toHaveBeenCalled();
    });

    it('PUBLIC takes no per-user lock and no count (it frees a slot), whatever the cook holds', async () => {
        const { dal, lockAndCountPrivateSlots, setVisibility } = holding(LIMIT + 10, 'private');
        setVisibility.mockResolvedValue(aggregate({ visibility: 'public' }));

        await serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PUBLIC, undefined, {
            publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
        });

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });

    it('Premium takes no lock and no count', async () => {
        const { dal, lockAndCountPrivateSlots } = holding(5_000, 'public');

        await serviceOver(dal).setVisibility(premium(), 'r-1', RecipeVisibility.PRIVATE, undefined);

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });

    // REWRITTEN for ADR-0077 section 6: an imported_public recipe is private within a slot like any other.
    it('an imported_public recipe goes private in a free slot, and is counted', async () => {
        const { dal, lockAndCountPrivateSlots } = holding(0, 'public', 'imported_public');

        await expect(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        ).resolves.toBeDefined();
        expect(lockAndCountPrivateSlots).toHaveBeenCalled();
    });

    it('an imported_public recipe is refused for want of a slot at the limit, never for want of Premium', async () => {
        const { dal } = holding(LIMIT, 'public', 'imported_public');

        const error = await refusalOf(
            serviceOver(dal).setVisibility(principal(), 'r-1', RecipeVisibility.PRIVATE, undefined),
        );

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
    });
});

/**
 * REWRITTEN (owner ruling 2026-10-26, ADR-0073 section 12). `clone` always writes `status: draft` (owner 2026-10-13),
 * and a draft holds no slot, so a clone - private or public, any label - is NEVER counted and never refused for slots.
 * The old suite pinned the opposite (a private clone was counted and refused at the limit). Its slot is checked later,
 * when the cook publishes the draft (the update describe below).
 */
describe('RecipesService.clone - a clone is a draft, so it uses no slot (ADR-0073 section 12)', () => {
    function sourceOf(overrides: Partial<Parameters<typeof makeRecipeRow>[0]>): RecipeAggregate {
        return {
            recipe: makeRecipeRow({ id: 'src', ownerId: OWNER, ...overrides }),
            steps: [],
            ingredients: [],
        };
    }

    it.each([
        ['a book recipe (default private)', { visibility: 'private', sourceType: 'imported_physical' } as const],
        ['a paid-site recipe (default private)', { visibility: 'private', sourceType: 'imported_paid' } as const],
        ["the owner's own private recipe", { visibility: 'private', sourceType: 'user_created' } as const],
        ['a public recipe', { ownerId: 'someone-else', visibility: 'public', sourceType: 'user_created' } as const],
    ])('a free cook holding LIMIT clones %s as a DRAFT: no lock, no count, no refusal', async (_label, source) => {
        const lockAndCountPrivateSlots = vi.fn().mockResolvedValue(LIMIT);
        const create = vi.fn().mockResolvedValue(aggregate({ status: 'draft' }));
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(sourceOf(source)),
            lockAndCountPrivateSlots,
            create,
        });

        await expect(serviceOver(dal).clone(principal(), 'src', undefined)).resolves.toBeDefined();

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
        expect(create).toHaveBeenCalledWith(expect.objectContaining({ status: 'draft' }), FAKE_TX);
    });

    it('a contained test principal (default private) on a free plan at the limit can clone: the copy is a draft', async () => {
        const create = vi.fn().mockResolvedValue(aggregate({ status: 'draft' }));
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(sourceOf({ visibility: 'private', sourceType: 'user_created' })),
            lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT),
            create,
        });

        await expect(
            serviceOver(dal).clone(principal({ principalKind: 'test', containment: 'enforce' }), 'src', undefined),
        ).resolves.toBeDefined();
    });
});

/**
 * NEW (owner ruling 2026-10-26): publishing a private draft is where a slot is taken, and `update` had no slot check at
 * all before, because no write there could make a recipe hold one. The decision is made from the row read FOR UPDATE
 * under the per-user lock, because set-visibility does not bump the version and so the pre-transaction read can be stale.
 */
describe('RecipesService.update - publishing a private draft takes a slot (ADR-0073 sections 3 and 12)', () => {
    const PATCH = {
        expectedVersion: 1,
        status: 'published',
        publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
    } as const;

    function draftHolding(
        used: number,
        facts: { visibility: 'public' | 'private'; status: 'draft' | 'published' },
        sourceType: RecipeSourceType = 'user_created',
        hasSubstantiveEdit = false,
    ) {
        const found = aggregate({
            visibility: 'private',
            status: 'draft',
            currentVersion: 1,
            sourceType,
            hasSubstantiveEdit,
        });
        const update = vi.fn().mockResolvedValue(aggregate({ visibility: facts.visibility, status: 'published' }));
        const lockAndCountPrivateSlots = vi.fn(async () => used);
        const lockSlotFacts = vi.fn<RecipesDal['lockSlotFacts']>(() =>
            Promise.resolve(
                lockedFactsOf(
                    makeRecipeRow({
                        ...facts,
                        sourceType,
                        sourceConfirmedAt: facts.status === 'published' ? new Date('2026-11-10T00:00:00.000Z') : null,
                    }),
                ),
            ),
        );
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(found),
            update,
            lockAndCountPrivateSlots,
            lockSlotFacts,
        });

        return { dal, update, lockAndCountPrivateSlots, lockSlotFacts };
    }

    it.each([LIMIT, LIMIT + 1, LIMIT + 10])(
        'refuses publishing a private draft at %i with PRIVATE_SLOTS_FULL, writing nothing',
        async (used) => {
            const { dal, update } = draftHolding(used, { visibility: 'private', status: 'draft' });

            const error = await refusalOf(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined));

            expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
            expect(error.details).toEqual({ used, limit: LIMIT });
            expect(update).not.toHaveBeenCalled();
        },
    );

    it.each([0, LIMIT - 2, LIMIT - 1])('publishes a private draft at %i', async (used) => {
        const { dal, update } = draftHolding(used, { visibility: 'private', status: 'draft' });

        await expect(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined)).resolves.toBeDefined();
        expect(update).toHaveBeenCalledOnce();
    });

    it('takes the lock and counts BEFORE the row is written, for this cook, in the write transaction', async () => {
        const { dal, update, lockAndCountPrivateSlots } = draftHolding(0, { visibility: 'private', status: 'draft' });

        await serviceOver(dal).update(principal(), 'r-1', PATCH, undefined);

        expect(lockAndCountPrivateSlots).toHaveBeenCalledWith(FAKE_TX, OWNER);
        expect(lockAndCountPrivateSlots.mock.invocationCallOrder[0]).toBeLessThan(
            update.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
        );
    });

    it('saving a private draft AS a draft (no status, or draft) at the limit is never refused and takes no lock', async () => {
        for (const patch of [
            { expectedVersion: 1, title: 'x' },
            { expectedVersion: 1, status: 'draft' as const },
        ]) {
            const { dal, lockAndCountPrivateSlots, update } = draftHolding(LIMIT, {
                visibility: 'private',
                status: 'draft',
            });

            await expect(serviceOver(dal).update(principal(), 'r-1', patch, undefined)).resolves.toBeDefined();
            expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
            expect(update).toHaveBeenCalledOnce();
        }
    });

    it('publishing a PUBLIC draft at the limit is never counted: the visibility is read under the lock, not before it', async () => {
        // Pre-read says private (stale); under the lock it is public.
        const { dal, update } = draftHolding(LIMIT, { visibility: 'public', status: 'draft' });

        await expect(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined)).resolves.toBeDefined();
        expect(update).toHaveBeenCalledOnce();
    });

    it('counts a draft made private AFTER the pre-transaction read: the facts under the lock decide', async () => {
        const found = aggregate({ visibility: 'public', status: 'draft', currentVersion: 1 });
        const update = vi.fn();
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(found),
            update,
            lockAndCountPrivateSlots: vi.fn().mockResolvedValue(LIMIT),
            lockSlotFacts: vi.fn<RecipesDal['lockSlotFacts']>(() =>
                Promise.resolve(
                    lockedFactsOf(makeRecipeRow({ visibility: 'private', status: 'draft', sourceConfirmedAt: null })),
                ),
            ),
        });

        const error = await refusalOf(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined));

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(update).not.toHaveBeenCalled();
    });

    // REWRITTEN for ADR-0077 section 6. These pinned the old rule: a free cook publishing a private imported_public draft was
    // refused for want of Premium, and Premium needed a substantive edit. Now it takes a slot like every other label.
    it('a free cook publishing a private imported_public draft takes a slot, and is refused only when none is left', async () => {
        const free = draftHolding(0, { visibility: 'private', status: 'draft' }, 'imported_public');

        await expect(serviceOver(free.dal).update(principal(), 'r-1', PATCH, undefined)).resolves.toBeDefined();
        expect(free.lockAndCountPrivateSlots).toHaveBeenCalled();

        const full = draftHolding(LIMIT, { visibility: 'private', status: 'draft' }, 'imported_public');
        const error = await refusalOf(serviceOver(full.dal).update(principal(), 'r-1', PATCH, undefined));

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(full.update).not.toHaveBeenCalled();
    });

    it.each([true, false])(
        'Premium publishes a private imported_public draft whatever its edit state (substantive edit: %s)',
        async (substantive) => {
            const { dal, update } = draftHolding(
                0,
                { visibility: 'private', status: 'draft' },
                'imported_public',
                substantive,
            );

            await expect(serviceOver(dal).update(premium(), 'r-1', PATCH, undefined)).resolves.toBeDefined();
            expect(update).toHaveBeenCalledOnce();
        },
    );

    it('Premium publishes a private draft with no lock and no count', async () => {
        const { dal, lockAndCountPrivateSlots } = draftHolding(5_000, { visibility: 'private', status: 'draft' });

        await serviceOver(dal).update(premium(), 'r-1', PATCH, undefined);

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });

    it('a PUBLISHED private recipe edited over the limit (a downgraded cook) is never counted: it already holds its slot', async () => {
        const found = aggregate({ visibility: 'private', status: 'published', currentVersion: 1 });
        const lockAndCountPrivateSlots = vi.fn().mockResolvedValue(LIMIT + 10);
        const dal = fakeRecipesDal({
            findById: vi.fn().mockResolvedValue(found),
            update: vi.fn().mockResolvedValue(found),
            lockAndCountPrivateSlots,
        });

        await expect(
            serviceOver(dal).update(principal(), 'r-1', { expectedVersion: 1, title: 'New' }, undefined),
        ).resolves.toBeDefined();
        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });

    it('answers a vanished row under the lock as the version conflict path (nothing written)', async () => {
        const { dal, update, lockSlotFacts } = draftHolding(0, { visibility: 'private', status: 'draft' });
        lockSlotFacts.mockResolvedValue(undefined);
        (dal.readConflict as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

        const error = await refusalOf(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined));

        expect(error.code).toBe(RecipeErrorCode.RECIPE_NOT_FOUND);
        expect(update).not.toHaveBeenCalled();
    });
});

describe('RecipesService.update - heldSave "private" is the cook choosing private in the same write (heldPublicSave U8)', () => {
    const PATCH = { expectedVersion: 1, title: 'New', heldSave: 'private' } as const;

    /** A recipe the cook holds, with the facts the lock reads (the same row the pre-read found). */
    function holding(
        used: number,
        facts: { visibility: 'public' | 'private'; status: 'draft' | 'published' } = {
            visibility: 'public',
            status: 'published',
        },
        preLockVisibility: 'public' | 'private' = facts.visibility,
        heldFromReaders = false,
    ) {
        // `found` is the pre-lock read; `lockSlotFacts` below is the locked one. They may disagree (a race).
        const found = aggregate(
            { visibility: preLockVisibility, status: facts.status, currentVersion: 1 },
            heldFromReaders,
        );
        const update = vi.fn().mockResolvedValue(aggregate({ visibility: 'private', status: facts.status }));
        const lockAndCountPrivateSlots = vi.fn(() => Promise.resolve(used));
        const dal = fakeRecipesDal({
            findById: vi.fn<RecipesDal['findById']>().mockResolvedValue(found),
            update,
            lockAndCountPrivateSlots,
            lockSlotFacts: vi.fn<RecipesDal['lockSlotFacts']>(() =>
                Promise.resolve(
                    lockedFactsOf(
                        makeRecipeRow({
                            ...facts,
                            sourceConfirmedAt:
                                facts.status === 'published' ? new Date('2026-11-10T00:00:00.000Z') : null,
                        }),
                    ),
                ),
            ),
        });

        return { dal, update, lockAndCountPrivateSlots };
    }

    it.each([0, LIMIT - 1])(
        'writes visibility private with the edit at %i used, counted under the lock before the write',
        async (used) => {
            const { dal, update, lockAndCountPrivateSlots } = holding(used);

            await expect(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined)).resolves.toBeDefined();

            expect(update).toHaveBeenCalledOnce();
            expect(update).toHaveBeenCalledWith(
                'r-1',
                expect.objectContaining({ title: 'New', visibility: RecipeVisibility.PRIVATE }),
                FAKE_TX,
            );
            expect(lockAndCountPrivateSlots).toHaveBeenCalledWith(FAKE_TX, OWNER);
            expect(lockAndCountPrivateSlots.mock.invocationCallOrder[0]).toBeLessThan(
                update.mock.invocationCallOrder[0] ?? Number.POSITIVE_INFINITY,
            );
        },
    );

    it.each([LIMIT, LIMIT + 10])('refuses at %i used with PRIVATE_SLOTS_FULL and writes nothing', async (used) => {
        const { dal, update } = holding(used);

        const error = await refusalOf(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined));

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(error.details).toEqual({ used, limit: LIMIT });
        expect(update).not.toHaveBeenCalled();
    });

    it('pre-lock read private, locked read public: the locked read decides, so the slot is counted, and at the limit the save is refused and nothing is written', async () => {
        const { dal, update, lockAndCountPrivateSlots } = holding(
            LIMIT,
            { visibility: 'public', status: 'published' },
            'private',
        );

        const error = await refusalOf(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined));

        expect(error.code).toBe(RecipeErrorCode.PRIVATE_SLOTS_FULL);
        expect(lockAndCountPrivateSlots).toHaveBeenCalledOnce();
        expect(update).not.toHaveBeenCalled();
    });

    it('pre-lock read private, locked read public, a free slot: the write carries visibility private', async () => {
        const { dal, update } = holding(10, { visibility: 'public', status: 'published' }, 'private');

        await expect(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined)).resolves.toBeDefined();

        expect(update).toHaveBeenCalledWith('r-1', expect.objectContaining({ visibility: 'private' }), FAKE_TX);
    });

    it('pre-lock read public, locked read private: nothing to move, so no visibility is written', async () => {
        const { dal, update } = holding(10, { visibility: 'private', status: 'published' }, 'public');

        await expect(serviceOver(dal).update(principal(), 'r-1', PATCH, undefined)).resolves.toBeDefined();

        expect(update.mock.calls[0]?.[1]).not.toHaveProperty('visibility');
    });

    it('a private-making statement and heldSave together: one slot count, one write, private', async () => {
        const { dal, update, lockAndCountPrivateSlots } = holding(10);

        await serviceOver(dal).update(
            principal(),
            'r-1',
            {
                ...PATCH,
                statement: { kind: 'book', citation: 'A Book', wording: { version: 'statementBook.v1', locale: 'en' } },
            },
            undefined,
        );

        expect(lockAndCountPrivateSlots).toHaveBeenCalledOnce();
        expect(update).toHaveBeenCalledOnce();
        expect(update.mock.calls[0]).toMatchObject([
            'r-1',
            { visibility: 'private', provenance: { sourceKind: 'book' } },
            FAKE_TX,
        ]);
    });

    it.each([
        ['an unheld public recipe', false, RecipeErrorCode.NOT_OWNER],
        ['a held recipe, which a stranger cannot see (#536)', true, RecipeErrorCode.RECIPE_NOT_FOUND],
    ])('a stranger on %s is refused before anything is counted or written (AE9)', async (_label, held, code) => {
        const { dal, update, lockAndCountPrivateSlots } = holding(
            10,
            { visibility: 'public', status: 'published' },
            'public',
            held,
        );

        const error = await refusalOf(
            serviceOver(dal).update(principal({ userId: 'someone-else' }), 'r-1', PATCH, undefined),
        );

        expect(error.code).toBe(code);
        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
    });

    it('Premium goes private with no lock and no count', async () => {
        const { dal, update, lockAndCountPrivateSlots } = holding(5_000);

        await serviceOver(dal).update(premium(), 'r-1', PATCH, undefined);

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
        expect(update).toHaveBeenCalledWith('r-1', expect.objectContaining({ visibility: 'private' }), FAKE_TX);
    });

    it.each([
        ['a draft', { visibility: 'public', status: 'draft' }, PATCH],
        ['a private recipe', { visibility: 'private', status: 'published' }, PATCH],
        [
            'hide, which is not honoured before U6',
            { visibility: 'public', status: 'published' },
            { ...PATCH, heldSave: 'hide' },
        ],
        [
            'a write that returns it to a draft',
            { visibility: 'public', status: 'published' },
            { ...PATCH, status: 'draft' },
        ],
    ] as const)(
        'answers as if the field were absent for %s: the write carries no visibility',
        async (_label, facts, patch) => {
            const { dal, update } = holding(10, facts);

            await expect(serviceOver(dal).update(principal(), 'r-1', patch, undefined)).resolves.toBeDefined();

            expect(update).toHaveBeenCalledOnce();
            expect(update.mock.calls[0]?.[1]).not.toHaveProperty('visibility');
        },
    );
});

describe('RecipesService.getPrivateSlotUsage - the read the editor shows (ADR-0073)', () => {
    it('reports a free cook as limited, with the live count and the server-stated limit', async () => {
        const countPrivateSlots = vi.fn(async () => 12);
        const service = serviceOver(fakeRecipesDal({ countPrivateSlots }));

        await expect(service.getPrivateSlotUsage(principal())).resolves.toEqual({
            kind: 'limited',
            used: 12,
            limit: LIMIT,
        });
        expect(countPrivateSlots).toHaveBeenCalledWith(OWNER);
    });

    it('reports a downgraded cook as over the limit, truthfully', async () => {
        const service = serviceOver(fakeRecipesDal({ countPrivateSlots: vi.fn().mockResolvedValue(LIMIT + 10) }));

        await expect(service.getPrivateSlotUsage(principal())).resolves.toEqual({
            kind: 'limited',
            used: LIMIT + 10,
            limit: LIMIT,
        });
    });

    it('reports Premium as unlimited and never counts', async () => {
        const countPrivateSlots = vi.fn(async () => 5_000);
        const service = serviceOver(fakeRecipesDal({ countPrivateSlots }));

        await expect(service.getPrivateSlotUsage(premium())).resolves.toEqual({ kind: 'unlimited' });
        expect(countPrivateSlots).not.toHaveBeenCalled();
    });

    it('takes NO lock: a display read must not serialise the cook', async () => {
        const lockAndCountPrivateSlots = vi.fn(async () => 1);
        const service = serviceOver(fakeRecipesDal({ lockAndCountPrivateSlots }));

        await service.getPrivateSlotUsage(principal());

        expect(lockAndCountPrivateSlots).not.toHaveBeenCalled();
    });
});
