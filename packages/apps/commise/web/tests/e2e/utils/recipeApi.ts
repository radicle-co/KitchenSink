import type { Page } from '@playwright/test';
import { z } from 'zod';
import {
    FoodResolutionStatus,
    ingredientQuantitySchema,
    usesPremiumCapability,
    type Ingredient,
    type PaginatedResponse,
    type Recipe,
    type RecipeDetail,
    type RecipeDifficulty,
    type RecipeFacetCount,
    type RecipePhoto,
    type RecipeSnapshot,
    type RecipeStatus,
    type RecipeVersion,
    type RecipeVisibility,
    type VersionConflictSide,
} from '@kitchensink/recipe-core';
import type {
    Collection,
    CollectionMemberRecipe,
    CollectionRecipeAddedVia,
    CollectionRecipeMembership,
    ParseJobLinePhase,
    ParseJobResponse,
    PullDiff,
    PullFromSourceResponse,
    RecipeSearchFacets,
    RecipeSearchResponse,
    RestoreVersionResponse,
    UploadUrlResponse,
} from '@kitchensink/recipe-service-client';
import {
    createIngredientRequestSchema,
    type ParseProposalMatch,
    type CollectionResponse as SchemaCollectionResponse,
    type CollectionWithRecipesResponse as SchemaCollectionWithRecipesResponse,
} from '@kitchensink/schema-recipe';
import { makeUserProfileAccount, makeUserProfileUser } from '@commise/features-account/testing';
import { SETTINGS_DEFAULTS, type PaidFeatures } from '@kitchensink/schema-identity';

import type { OwnFoodLedger } from './foodApi';

/**
 * The mock "S3" origin the presign step hands back as `uploadUrl` (T067/CP-6/P3 photo-upload e2e). A
 * dedicated `page.route` below fulfils any `PUT` here with a bare 200, standing in for the real direct-to-S3
 * upload the recipe service's presigned URL targets in production.
 */
const MOCK_S3_ORIGIN = 'https://mock-s3.recipe-photos.e2e.example.com';

/**
 * Recipe-service route mocks for the web E2E specs (T079/T080/T104/T109/T110). The recipe pages are
 * auth-gated server shells that render CLIENT containers fetching the recipe service via TanStack Query in
 * the browser, so a `page.route` glob over the `/api/v1/` API intercepts every call. This installs a small
 * in-memory store so a happy path is
 * coherent across requests (create → the list/detail reflect it, edit bumps the version, delete removes it,
 * clone yields a new recipe, visibility toggles, a collection's membership changes, search narrows). The
 * real backend is covered separately by the recipe-service's own e2e + k6 tiers; these specs verify the full
 * UI integration against a controlled contract.
 *
 * **The store is the contract, not a yes-man.** Every handler below mirrors the shape, status code, and
 * READ PROJECTION the deployed service emits (`packages/schemas/recipe/openapi.yaml` + the service's own
 * DTOs) — notably that list/search/collection reads return recipe METADATA while only the single-recipe
 * detail reads embed `photos`/`nutrition`. A mock that answers more generously than production is worse
 * than no mock: it stays green forever while the real call 500s.
 */

const ISO = '2026-01-01T00:00:00.000Z';
/** Distinct from {@link ISO} so a spec can observe `lastPulledAt` actually CHANGING after a pull commits. */
const PULLED_ISO = '2026-01-02T00:00:00.000Z';
/** Distinct from {@link ISO}/{@link PULLED_ISO} — the `createdAt` a version-restore records (W6 Task 6). */
const RESTORED_ISO = '2026-01-03T00:00:00.000Z';

/** The contract's `ErrorResponse` body for a 404 (`required: [code, message]`). */
const NOT_FOUND_BODY = { code: 'NOT_FOUND', message: 'Resource not found' };

/**
 * A free cook's private-slot limit as the stubbed recipe service states it (ADR-0073). The real service owns the number
 * and sends it on the wire (FREE_PRIVATE_SLOT_LIMIT in recipe-service's privateSlotPolicy.ts); this is the double's own
 * copy, kept equal by repoGuards' privateSlotLimitDefinedOnce, so a spec can fill the slots with a handful of seeded
 * recipes.
 */
export const E2E_PRIVATE_SLOT_LIMIT = 15;

/** The `403 PRIVATE_SLOTS_FULL` body the service answers a private write with when a free cook has no slot left. */
function privateSlotsFullBody(used: number, limit: number) {
    return {
        code: 'PRIVATE_SLOTS_FULL',
        message: 'All of your private slots are in use.',
        details: { used, limit },
    };
}

/**
 * The contract's `VersionConflictErrorResponse` body for a 409, in the enriched shape the service ALWAYS sends:
 * `server` is the version that won, and `base` — the version the losing write was built on — only when the caller
 * knows it, exactly as `raiseVersionConflict` omits it for a version it has no row for. A bare body with neither
 * side is one the real service never produces, and the editor can only answer it with its "cannot be resolved"
 * error, so a spec on the bare body would test a state no user reaches. Pure.
 *
 * @param server - The recipe as it stands after the winning write.
 * @param conflictingVersion - The `expectedVersion` the losing write sent.
 * @param base - The recipe as it stood at `conflictingVersion`, when the mock still holds it.
 */
export function versionConflictBody(server: RecipeDetail, conflictingVersion: number, base?: RecipeDetail) {
    const side = (detail: RecipeDetail, updatedAt: string): VersionConflictSide => ({
        versionNumber: detail.currentVersion,
        updatedAt,
        snapshot: detailToConflictSnapshot(detail, detail.currentVersion),
    });

    return {
        code: 'VERSION_CONFLICT',
        message: 'Recipe version conflict',
        details: {
            currentVersion: server.currentVersion,
            conflictingVersion,
            server: side(server, new Date().toISOString()),
            ...(base === undefined ? {} : { base: side(base, base.updatedAt) }),
        },
    };
}

/**
 * Resolve whether a recipe line's referenced catalog ingredient is user-entered (freeform). The wire input
 * carries NO `isUserEntered` — the service re-resolves it from the catalog row the `ingredientId` points at
 * (`CreateRecipeIngredientInput`'s own contract: "the server re-resolves the CANONICAL name from the
 * catalog") — so the mock has to resolve it the same way, from the ingredients it has minted.
 */
/**
 * What this double's catalog knows about a binding: the name the server would derive for it, its root food, and
 * whether the cook declared it. The request carries none of these (plan 002 R9), so the double names each line from
 * its catalog exactly as the service does.
 */
interface MockBinding {
    /** Absent for a nameless line, whose name the service reads at read time (plan 002 R9). */
    readonly name?: string;
    readonly foodId?: string;
    readonly isUserEntered: boolean;
}

/** Look up a binding the double handed out. */
type ResolveBinding = (ingredientId: string) => MockBinding | undefined;

/**
 * Project a create/update body's `ingredients` array onto the read projection's ingredient lines, naming each line
 * through the catalog — the request carries no name (plan 002 R9). ⛔ A line naming a binding the double never
 * handed out THROWS, as the service answers `400 UNKNOWN_INGREDIENT`: a double that invented a name would let a spec
 * pass over a body the real service refuses. Pure.
 *
 * @param lines - The raw `ingredients` array from the request body.
 * @param resolveBinding - Catalog lookup for the referenced binding.
 * @returns The projected `RecipeDetail['ingredients']`.
 */
function toIngredientProjection(
    lines: readonly Record<string, unknown>[],
    resolveBinding: ResolveBinding,
): RecipeDetail['ingredients'] {
    return lines.map((line) => {
        const ingredientId = String(line['ingredientId']);
        const binding = resolveBinding(ingredientId);

        if (binding === undefined) {
            throw new Error(`recipeApi double: the line names binding ${ingredientId}, which it never handed out`);
        }

        if ('name' in line) {
            throw new Error('recipeApi double: a request line carried `name`, which the service refuses (plan 002)');
        }

        return {
            ingredientId,
            ...(binding.name === undefined ? {} : { name: binding.name }),
            ...(binding.foodId === undefined ? {} : { foodId: binding.foodId }),
            // U8 — the request carries the `exact | range | absent` value object, and the real service
            // projects it through unchanged. ⛔ NOT `Number(...)`: that produced `NaN` from the object and
            // would make this double answer with a shape the read schema rejects, turning a contract change
            // into a mysterious e2e failure instead of a type error. Parsed rather than cast, so a body this
            // double could not really have received fails loudly here.
            quantity: ingredientQuantitySchema.parse(line['quantity']),
            ...(line['unit'] === undefined ? {} : { unit: z.string().parse(line['unit']) }),
            ...(line['notes'] === undefined ? {} : { notes: z.string().parse(line['notes']) }),
            // ⛔ U26/U27 — the DOUBLE has to project these back, or the round trip this suite exists to
            // prove silently loses them: the editor would send a preparation, the double would drop it, and
            // the "re-open the editor" assertion would fail with no hint that the mock — not the app — is
            // what narrowed the recipe. Same class as the `quantity` note above.
            ...(line['preparation'] === undefined ? {} : { preparation: z.string().parse(line['preparation']) }),
            ...(line['groupLabel'] === undefined ? {} : { groupLabel: z.string().parse(line['groupLabel']) }),
            isUserEntered: binding.isUserEntered,
        };
    });
}

/** Project a create/update body's `steps` array onto the read projection's steps (server assigns order). Pure. */
function toStepProjection(lines: readonly Record<string, unknown>[]): RecipeDetail['steps'] {
    return lines.map((step, index) => ({
        stepNumber: index + 1,
        instruction: String(step['instruction']),
        ...(step['timerSeconds'] === undefined ? {} : { timerSeconds: Number(step['timerSeconds']) }),
    }));
}

/**
 * What a recipe's `statement` (ADR-0089) makes of its source, as the service persists it: a `public_web` statement labels
 * the recipe `imported_public`, kind `public_web`, with the citation as its address. Anything else leaves no source. Pure.
 */
function sourceOfStatement(
    statement: unknown,
): Pick<RecipeDetail, 'sourceType' | 'sourceKind' | 'sourceUrl'> | undefined {
    if (typeof statement !== 'object' || statement === null) {
        return undefined;
    }

    const { kind, citation } = statement as { kind?: unknown; citation?: unknown };

    return kind === 'public_web' && typeof citation === 'string'
        ? { sourceType: 'imported_public' as RecipeDetail['sourceType'], sourceKind: 'public_web', sourceUrl: citation }
        : undefined;
}

/**
 * What a recipe's `statement` stores as `statementKind`, as the service persists it: "From another person" is stored, and the
 * editor reads it back to lock the Source row (ADR-0097). The other answers set no stored kind here. Pure.
 */
function statementKindOf(statement: unknown): Pick<RecipeDetail, 'statementKind'> | undefined {
    return typeof statement === 'object' &&
        statement !== null &&
        (statement as { kind?: unknown }).kind === 'fromPerson'
        ? { statementKind: 'fromPerson' }
        : undefined;
}

/**
 * Apply an `UpdateRecipeInput` body onto a stored recipe, exactly as the service's update path does: overlay
 * each PROVIDED field (title/description/cuisine/times/servings/visibility/flags/tags and the ingredient +
 * step sets, mapped to their read-projection shapes), leave absent fields untouched, and bump
 * `currentVersion`. Faithful enough that a merged write's per-field composition is observable on the next
 * read — a mock that ignored the merged fields would stay green while the real service persisted them.
 */
function applyUpdate(
    current: RecipeDetail,
    input: Record<string, unknown>,
    resolveBinding: ResolveBinding,
): RecipeDetail {
    const next: RecipeDetail = { ...current, currentVersion: current.currentVersion + 1 };
    const scalars = [
        'title',
        'description',
        'cuisine',
        'servings',
        'prepTimeMinutes',
        'cookTimeMinutes',
        'totalTimeMinutes',
        'visibility',
        // Draft/publish: the editor's Publish PATCHes an explicit `status` onto the update body
        // (`toUpdateRecipeInput`'s optional second parameter), and a checkpoint omits it — apply it exactly like
        // any other provided scalar so a spec can observe the persisted status on the next read/list.
        'status',
    ] as const;

    for (const key of scalars) {
        if (input[key] !== undefined) {
            (next as unknown as Record<string, unknown>)[key] = input[key];
        }
    }

    // Difficulty is THREE-state on update (FR-001b), unlike the plain scalars above: an explicit `null`
    // CLEARS it back to "not stated" (the read projection then omits it), a value sets it, and an absent
    // field leaves it unchanged — exactly as the service's update path treats it.
    if ('difficulty' in input) {
        if (input['difficulty'] === null) {
            delete (next as { difficulty?: RecipeDifficulty }).difficulty;
        } else if (typeof input['difficulty'] === 'string') {
            next.difficulty = input['difficulty'] as RecipeDifficulty;
        }
    }

    // The statement is three-state, and only until the first publish (ADR-0089): a statement sets the source, an explicit
    // `null` removes it (the recipe is the cook's own again), and absent leaves it.
    if (input['statement'] === null) {
        delete (next as { sourceKind?: string }).sourceKind;
        delete (next as { sourceUrl?: string }).sourceUrl;
        delete (next as { sourceAttribution?: string }).sourceAttribution;
        next.sourceType = 'user_created' as RecipeDetail['sourceType'];
    }

    Object.assign(next, sourceOfStatement(input['statement']), statementKindOf(input['statement']));

    // The cuisine is three-state too (2026-10-13): the editor sends `null` when the cook empties the field, and the read
    // projection then omits it, as the service's does. A plain-scalar copy would put `null` on the read, which the
    // client's response schema refuses.
    if (input['cuisine'] === null) {
        delete (next as { cuisine?: string }).cuisine;
    }

    if (Array.isArray(input['tags'])) {
        next.tags = input['tags'] as string[];
    }

    if (Array.isArray(input['dietaryFlags'])) {
        next.dietaryFlags = input['dietaryFlags'] as string[];
    }

    if (Array.isArray(input['ingredients'])) {
        next.ingredients = toIngredientProjection(input['ingredients'] as Record<string, unknown>[], resolveBinding);
    }

    if (Array.isArray(input['steps'])) {
        next.steps = toStepProjection(input['steps'] as Record<string, unknown>[]);
    }

    return next;
}

/**
 * A fully-valid base recipe; overrides win.
 *
 * Faithful to the service's read projection: `usesPremiumCapability` is the materialized badge rule (never
 * restated), and the seed is UNRATED (`ratingCount: 0`, no `averageRating`) with no stated difficulty and no
 * cover photo — the honest default for a freshly-seeded recipe with an empty `photos` list. A parity spec
 * overrides `ratingCount`/`averageRating`/`difficulty`/`coverPhotoUrl` to exercise the enriched card.
 */
function makeRecipe(over: Partial<Recipe> = {}): Recipe {
    const base = {
        // A UUID, as every recipe id in this suite is — see `E2E_RECIPE_IDS`.
        id: 'ec000000-0000-4000-8000-00000000002c',
        ownerId: 'usr_e2e',
        title: 'Seed Recipe',
        description: 'A seeded recipe.',
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        totalTimeMinutes: 30,
        servings: 4,
        visibility: 'public' as RecipeVisibility,
        status: 'published' as RecipeStatus,
        sourceType: 'user_created' as const,
        hasSubstantiveEdit: false,
        dietaryFlags: [],
        tags: [],
        currentVersion: 1,
        ratingCount: 0,
        createdAt: ISO,
        updatedAt: ISO,
        ...over,
    };

    return {
        ...base,
        usesPremiumCapability: over.usesPremiumCapability ?? usesPremiumCapability(base),
        // recipe-core invariant: an average exists only alongside a non-zero count.
        averageRating: base.ratingCount > 0 ? base.averageRating : undefined,
    };
}

/** A fully-valid recipe detail (base + embedded ingredients/steps/photos/nutrition); overrides win. */
export function makeRecipeDetail(over: Partial<RecipeDetail> = {}): RecipeDetail {
    return {
        ...makeRecipe(over),
        ingredients: over.ingredients ?? [
            {
                ingredientId: E2E_INGREDIENT_IDS.salt,
                name: 'Salt',
                // The line's ROOT food — what the recipe search's food filter matches (plan 002 R45).
                foodId: 'food_salt',
                quantity: { kind: 'exact', value: 1 } as const,
                unit: 'tsp',
                isUserEntered: false,
            },
        ],
        steps: over.steps ?? [{ stepNumber: 1, instruction: 'Combine and cook.' }],
        photos: over.photos ?? [],
        nutrition: over.nutrition ?? {
            calories: 420,
            proteinG: 12,
            carbsG: 40,
            fatG: 18,
            isComplete: true,
            freshness: 'fresh',
        },
    };
}

/** A fully-valid version snapshot (W6 Task 6) — the full domain shape `RecipeVersion.snapshot` carries
 *  (distinct from `RecipeDetail`'s lighter wire-projection ingredients/steps); overrides win. */
function makeVersionSnapshot(over: Partial<RecipeSnapshot> = {}): RecipeSnapshot {
    return {
        version: 1,
        title: 'Seed Recipe',
        description: 'A seeded recipe.',
        steps: [
            {
                id: 'step_seed_1',
                recipeId: 'ec000000-0000-4000-8000-00000000002c',
                stepNumber: 1,
                instruction: 'Combine and cook.',
            },
        ],
        ingredients: [
            {
                id: 'ri_seed_1',
                recipeId: 'ec000000-0000-4000-8000-00000000002c',
                ingredientId: E2E_INGREDIENT_IDS.salt,
                quantity: { kind: 'exact', value: 1 },
                unit: 'tsp',
                sortOrder: 1,
                ingredientName: 'Salt',
                isUserEntered: false,
            },
        ],
        servings: 4,
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        ...over,
    };
}

/**
 * Project a stored {@link RecipeDetail} into the {@link RecipeSnapshot} shape a 409's `server`/`base`
 * {@link VersionConflictSide} carries (W7 Task 7 / W8-a.5) — the mock-side inverse of the conflict view's own
 * `applyServerSnapshotToRecipeDetail`. Synthesizes `id`/`recipeId`/`sortOrder` (never read by
 * `computeConflictDiff`'s content comparisons — only the 7 diffable fields carry real content) so an
 * enriched-conflict seed needs to state only the fields that actually changed. Pure.
 *
 * @param detail - The stored recipe to project.
 * @param version - The snapshot's own sequence number (the side's `versionNumber`).
 * @returns The `RecipeSnapshot`-shaped projection.
 */
function detailToConflictSnapshot(detail: RecipeDetail, version: number): RecipeSnapshot {
    return {
        version,
        title: detail.title,
        description: detail.description,
        servings: detail.servings,
        prepTimeMinutes: detail.prepTimeMinutes,
        cookTimeMinutes: detail.cookTimeMinutes,
        steps: detail.steps.map((step, index) => ({
            id: `snap_step_${index}`,
            recipeId: detail.id,
            stepNumber: step.stepNumber,
            instruction: step.instruction,
            ...(step.timerSeconds === undefined ? {} : { timerSeconds: step.timerSeconds }),
        })),
        ingredients: detail.ingredients.map((ingredient, index) => ({
            id: `snap_ingredient_${index}`,
            recipeId: detail.id,
            ingredientId: ingredient.ingredientId,
            quantity: ingredient.quantity,
            // `RecipeIngredient.unit` is REQUIRED non-empty (`versionConflictDetailsSchema` rejects an empty
            // string), unlike the view's OPTIONAL `unit` — a view ingredient with no stated unit (e.g. "2
            // eggs") falls back to a neutral placeholder rather than producing a body the client's own
            // `safeParse` would silently drop `server`/`base` from.
            unit: ingredient.unit !== undefined && ingredient.unit.length > 0 ? ingredient.unit : 'unit',
            sortOrder: index,
            ingredientName: ingredient.name,
            // Curated U9: the variant's parts, frozen beside the name as `aggregateToSnapshot` freezes them.
            ...(ingredient.variant === undefined ? {} : { variantParts: ingredient.variant.parts }),
            isUserEntered: ingredient.isUserEntered,
            ...(ingredient.displayText === undefined || ingredient.displayText === ''
                ? {}
                : { displayText: ingredient.displayText }),
            ...(ingredient.note === undefined || ingredient.note === '' ? {} : { note: ingredient.note }),
            // U26/U27 — carried onto the version-conflict side too, so a conflict can actually differ on them.
            ...(ingredient.preparation === undefined ? {} : { preparation: ingredient.preparation }),
            ...(ingredient.groupLabel === undefined ? {} : { groupLabel: ingredient.groupLabel }),
        })),
    };
}

/** A fully-valid recipe version-history row (W6 Task 6); overrides win. Derives a matching snapshot
 *  `version` from `versionNumber` (mirroring `@kitchensink/recipe-core/testing`'s `makeRecipeVersion`) so an
 *  override of `versionNumber` alone still produces an internally-consistent pair. */
export function makeRecipeVersion(over: Partial<RecipeVersion> = {}): RecipeVersion {
    const versionNumber = over.versionNumber ?? 1;

    return {
        id: `ver_${versionNumber}`,
        recipeId: 'ec000000-0000-4000-8000-00000000002c',
        versionNumber,
        snapshot: makeVersionSnapshot({ version: versionNumber }),
        createdBy: 'usr_e2e',
        createdAt: ISO,
        ...over,
    };
}

/**
 * The collection record the mock STORES. It is the service's `Collection` wire shape — the WIDENED
 * `@kitchensink/recipe-service-client` `Collection` (core `Collection` plus the pull-provenance projections
 * `sourceOwnerDisplayName`/`sourceCollectionName`/`lastPulledAt`, W5 Task 5) — with the MEMBERSHIP held alongside
 * as `recipeIds` — a join, exactly as the service holds one, rather than an embedded recipe array. `GET
 * /api/v1/collections/{id}` composes `recipes` from the recipe store at read time, so removing a member is
 * observable for the same reason it is in production.
 */
export interface MockCollection extends Collection {
    /** Ids of the recipes in this collection (the `collection_recipes` join), in insertion order. */
    readonly recipeIds: readonly string[];
    /**
     * Per-member provenance (recipe id -> `addedVia`, W5 Task 4) — mirrors the service's per-row
     * `RecipeCollectionAddedVia`. An id with no entry here defaults to `'manual'` (the honest default for a
     * hand-added member); a clone/pull route stamps `'clone_seed'`/`'pull'` for the ids it seeds/adds.
     */
    readonly memberAddedVia?: Readonly<Record<string, CollectionRecipeAddedVia>>;
}

/** A fully-valid, private collection owned by the viewer with no members; overrides win. */
export function makeCollection(over: Partial<MockCollection> = {}): MockCollection {
    return {
        id: 'col_seed',
        ownerId: 'usr_e2e',
        name: 'Seed Collection',
        visibility: 'private',
        recipeIds: [],
        createdAt: ISO,
        updatedAt: ISO,
        ...over,
    };
}

// ⚠️ THE TWO COLLECTION WIRE SHAPES COME FROM THE CONTRACT (§15 rule 4 / ADR-0014), not from here.
//
// They were declared locally as `interface CollectionResponse extends Collection { recipeCount: number }` and
// `interface CollectionWithRecipesResponse extends CollectionResponse { recipes: … }`. A mock that declares its
// own version of the shape it is standing in for is the worst place for this duplication to live, because the
// mock IS the oracle a Playwright spec is judged against: the local `recipeCount` was `readonly recipeCount:
// number` — REQUIRED — while the published `collectionResponseSchema` marks it optional (absent on list reads),
// so a spec asserting a count on a list row would have been green here and wrong against production.
//
// Aliased rather than re-exported under the contract's names because the rest of this module refers to them by
// these names; each is one definition with one extra name, never a second definition.
type CollectionResponse = SchemaCollectionResponse;
type CollectionWithRecipesResponse = SchemaCollectionWithRecipesResponse;

/**
 * Strip a stored {@link RecipeDetail} down to the `Recipe` METADATA the search + collection read paths
 * actually return: the service's `rowToRecipe` emits no `ingredients`/`steps`/`photos`/`nutrition` there.
 * Serving the richer detail would let a UI that (wrongly) read a detail-only field off a search hit or a
 * collection member stay green here and throw in production. Pure.
 *
 * @param detail - The stored recipe.
 * @returns The metadata-only projection.
 */
function toRecipeMetadata(detail: RecipeDetail): Recipe {
    const { ingredients: _ingredients, steps: _steps, photos: _photos, nutrition: _nutrition, ...metadata } = detail;

    return metadata;
}

/**
 * Project a stored recipe to the row `GET /api/v1/recipes` returns: metadata PLUS the composed
 * `ingredients`/`steps`, but WITHOUT `photos`/`nutrition` (the service's `RecipeResponse` documents both as
 * "ABSENT on list/search"). Typed `Recipe`, which is what the client contract promises the list page. Pure.
 *
 * @param detail - The stored recipe.
 * @returns The list-row projection.
 */
function toRecipeListRow(detail: RecipeDetail): Recipe {
    const { photos: _photos, nutrition: _nutrition, ...row } = detail;

    return row;
}

/**
 * Project a stored collection to its wire response — the join is replaced by the server-derived
 * `recipeCount`, which is the only membership signal the `Collection` shape carries. Pure.
 *
 * @param record - The stored collection.
 * @returns The `Collection` wire response.
 */
function toCollectionResponse(record: MockCollection): CollectionResponse {
    const { recipeIds, memberAddedVia: _memberAddedVia, ...collection } = record;

    return { ...collection, recipeCount: recipeIds.length };
}

/**
 * Compose the `CollectionWithRecipes` read: the collection plus its live members, resolved through the
 * recipe store, projected to metadata, and tagged with each member's `addedVia` provenance (W5 Task 4/9 —
 * absent from `memberAddedVia` defaults to `'manual'`, the honest default for a hand-added member).
 * Tombstoned (soft-deleted) recipes are excluded, as the service excludes them from every read path (C-007).
 * Pure.
 *
 * @param record - The stored collection.
 * @param recipes - The recipe store to resolve members against.
 * @returns The `CollectionWithRecipes` wire response.
 */
function toCollectionWithRecipes(
    record: MockCollection,
    recipes: ReadonlyMap<string, RecipeDetail>,
): CollectionWithRecipesResponse {
    return {
        ...toCollectionResponse(record),
        recipes: record.recipeIds
            .map((id) => recipes.get(id))
            .filter((recipe): recipe is RecipeDetail => recipe !== undefined && recipe.deletedAt === undefined)
            .map((recipe): CollectionMemberRecipe => ({
                ...toRecipeMetadata(recipe),
                addedVia: record.memberAddedVia?.[recipe.id] ?? 'manual',
            })),
    };
}

/**
 * The three-way pull-from-source diff (W5 Task 5) between a clone's CURRENT membership and its source's
 * membership as VISIBLE to the pulling viewer — mirrors the recipe service's pure `computePullDiff` over two
 * id sets. `sourceVisibleIds` must already be scoped to what the viewer can see (public + their own); this
 * function performs no visibility filtering of its own. Pure.
 *
 * @param sourceVisibleIds - The source collection's member ids the viewer can currently see.
 * @param cloneIds - The clone's current member ids.
 * @returns The `{ added, removed, unchanged }` partition of `source ∪ clone`.
 */
function computePullDiff(sourceVisibleIds: readonly string[], cloneIds: readonly string[]): PullDiff {
    const sourceSet = new Set(sourceVisibleIds);
    const cloneSet = new Set(cloneIds);

    return {
        added: sourceVisibleIds.filter((id) => !cloneSet.has(id)),
        removed: cloneIds.filter((id) => !sourceSet.has(id)),
        unchanged: cloneIds.filter((id) => sourceSet.has(id)),
    };
}

/** Order-independent id-set equality — the building block of {@link pullDiffsAgree}. Pure. */
function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
    if (a.length !== b.length) {
        return false;
    }

    const sortedA = [...a].sort();
    const sortedB = [...b].sort();

    return sortedA.every((id, index) => id === sortedB[index]);
}

/**
 * Whether a previously-previewed diff still matches the LIVE one — the drift guard `pullFromSource` applies
 * (Decision 7): a caller-echoed `previewedDiff` that disagrees with a freshly-computed diff means the source
 * (or the clone's own membership) changed since the preview, and the commit must be rejected with a fresh
 * diff rather than silently applying a different set. Pure.
 */
function pullDiffsAgree(a: PullDiff, b: PullDiff): boolean {
    return sameIdSet(a.added, b.added) && sameIdSet(a.removed, b.removed) && sameIdSet(a.unchanged, b.unchanged);
}

/** Wrap rows in the API's paginated envelope. The mock never pages — one page holds every row. Pure. */
function paginate<T>(rows: readonly T[]): PaginatedResponse<T> {
    return { data: [...rows], total: rows.length, page: 1, pageSize: 20, hasMore: false };
}

/** Count each distinct value into the contract's object-per-bucket facet shape. Pure. */
function toFacetCounts(values: readonly string[]): RecipeFacetCount[] {
    const counts = new Map<string, number>();

    for (const value of values) {
        counts.set(value, (counts.get(value) ?? 0) + 1);
    }

    return [...counts].map(([value, count]) => ({ value, count }));
}

/**
 * The stable total-time bucket ids the search DAL aggregates into, in display order. Mutually exclusive, so
 * the counts sum to the match-set size.
 */
const TOTAL_TIME_BUCKET_IDS = ['0-15', '16-30', '31-60', '61+'] as const;

/**
 * Classify a recipe's total time into its DAL bucket id.
 *
 * @param minutes - The recipe's total time in minutes.
 * @returns The bucket id the DAL would place it in. Pure.
 */
function toTotalTimeBucket(minutes: number): (typeof TOTAL_TIME_BUCKET_IDS)[number] {
    if (minutes <= 15) {
        return '0-15';
    }

    if (minutes <= 30) {
        return '16-30';
    }

    return minutes <= 60 ? '31-60' : '61+';
}

/**
 * Aggregate ALL FOUR facet dimensions over a match set, as the search DAL's facet CTE does. Pure.
 *
 * All four are computed, not just the two this helper used to emit: the wire contract requires every dimension
 * (an empty one is `[]`, never absent), and a fixture that omitted `cuisine`/`totalTime` was asserting against
 * a response the service cannot actually produce -- which is the whole class of drift the generated contract
 * exists to remove. `cuisine` excludes recipes with no cuisine, matching the DAL's NULL exclusion.
 */
function toSearchFacets(recipes: readonly Recipe[]): RecipeSearchFacets {
    const bucketed = recipes.map((recipe) => toTotalTimeBucket(recipe.totalTimeMinutes));

    return {
        dietaryFlags: toFacetCounts(recipes.flatMap((recipe) => recipe.dietaryFlags)),
        tags: toFacetCounts(recipes.flatMap((recipe) => recipe.tags)),
        cuisine: toFacetCounts(
            recipes.map((recipe) => recipe.cuisine).filter((cuisine): cuisine is string => cuisine !== undefined),
        ),
        // Ordered by the stable bucket ladder rather than by first appearance, so the fixture's ordering is
        // deterministic and matches what the DAL returns.
        totalTime: TOTAL_TIME_BUCKET_IDS.filter((id) => bucketed.includes(id)).map((id) => ({
            value: id,
            count: bucketed.filter((entry) => entry === id).length,
        })),
    };
}

/**
 * Catalog ingredient ids, as UUIDs rather than readable `ing_*` slugs.
 *
 * `recipeIngredientIdSchema` is `z.uuid()`, and `RecipeServiceClient` now PARSES its outbound bodies — so a
 * slug id makes every save throw `InvalidRequestError` client-side: no request reaches the wire, and the
 * editor shows a bare "We couldn't save this recipe". A seed the real service could never have returned
 * therefore fails the specs that edit it, not the ones that merely render it.
 */
export const E2E_INGREDIENT_IDS = {
    salt: '11111111-1111-4111-8111-111111111111',
    blackPepper: '22222222-2222-4222-8222-222222222222',
    oliveOil: '33333333-3333-4333-8333-333333333333',
    mango: '44444444-4444-4444-8444-444444444444',
} as const;

/**
 * Recipe ids for the SEARCH specs (discovery and the library list), as UUIDs rather than readable `rec_*` slugs —
 * the same trap as {@link E2E_INGREDIENT_IDS}, one request body over.
 *
 * Every card on those surfaces mounts a deferred calorie slot, and `recipeNutritionRequestSchema.recipeIds` is
 * `z.array(z.uuid())`. The client parses that body before the round trip, so a slug id makes the batch throw
 * `InvalidRequestError` in the browser — the nutrition-batch handler below is never reached, and the spec
 * exercises a schema rejection production can never produce instead of the batch production always sends.
 *
 * ⛔ EVERY recipe id in this suite is a UUID now, and a new spec's must be too: the recipe routes answer 404 for a
 * segment that is not one (`src/lib/recipeRouteId.ts`), so a slug id cannot even open its page. That closed the
 * calorie trap above suite-wide — `makeRecipe`'s default, the generated clone (`ec100000-…`) and create (`ec200000-…`)
 * ids, and every spec's explicit ids were migrated together. Two consequences were predicted and are now live: card
 * grids issue the nutrition batch they used to skip, and the Argos library baselines in `visualRegression.spec.ts`
 * photograph figures where they had blank slots.
 */
export const E2E_RECIPE_IDS = {
    paella: 'd1111111-1111-4111-8111-111111111111',
    pasta: 'd2222222-2222-4222-8222-222222222222',
    gardenSalad: 'd3333333-3333-4333-8333-333333333333',
    lamb: 'd4444444-4444-4444-8444-444444444444',
    scallops: 'd5555555-5555-4555-8555-555555555555',
    shortRibs: 'd6666666-6666-4666-8666-666666666666',
    ramen: 'd7777777-7777-4777-8777-777777777777',
    fruitSalad: 'd8888888-8888-4888-8888-888888888888',
    lentilSoup: 'd9999999-9999-4999-8999-999999999999',
    familyStew: 'da000000-0000-4000-8000-000000000001',
    risotto: 'da000000-0000-4000-8000-000000000002',
    duck: 'da000000-0000-4000-8000-000000000003',
    tart: 'da000000-0000-4000-8000-000000000004',
} as const;

const catalogIngredient: Ingredient = {
    id: E2E_INGREDIENT_IDS.salt,
    name: 'Salt',
    foodId: 'food_salt',
    isUserEntered: false,
    createdAt: ISO,
};

/**
 * The other catalog food this double admits through `by-food`: a pick admits it as {@link catalogIngredient}, the row
 * the seeded recipes already name, so a spec that adds Salt and then reads a seeded Salt line sees one ingredient.
 */
export const E2E_SALT_FOOD = { foodId: 'food_salt', name: 'Salt' } as const;

/**
 * Search Stage 2 — the food-catalog side of the blended typeahead: a golden record with NO `ingredients` row
 * yet. Picking it must go through `POST /api/v1/ingredients/by-food` (which the router below admits as
 * {@link admittedCatalogIngredient}), never straight onto a recipe line — it has no ingredient id.
 */
const catalogSuggestionFoodId = 'food_black_pepper';
const catalogSuggestionName = 'Pepper, black, ground';

/**
 * A catalog food this double admits through `by-food`. Since plan 002 S5 the editor finds it through food's own catalog
 * search, which `mockFoodApi` (`./foodApi.ts`) answers with this food, so a pick admits here.
 */
export const E2E_CATALOG_FOOD = { foodId: catalogSuggestionFoodId, name: catalogSuggestionName } as const;

/** An ingredient this double hands out, as the binding a recipe line then names. Pure. */
function bindingOf(ingredient: Ingredient): MockBinding {
    return {
        name: ingredient.name,
        ...(ingredient.foodId === undefined ? {} : { foodId: ingredient.foodId }),
        isUserEntered: ingredient.isUserEntered,
    };
}

/** The `ingredients` row `POST /api/v1/ingredients/by-food` creates for {@link catalogSuggestionFoodId}. */
const admittedCatalogIngredient: Ingredient = {
    id: E2E_INGREDIENT_IDS.blackPepper,
    name: catalogSuggestionName,
    foodId: catalogSuggestionFoodId,
    foodResolutionStatus: FoodResolutionStatus.RESOLVED,
    isUserEntered: false,
    caloriesPer100g: 251,
    createdAt: ISO,
};

/**
 * Read the authenticated viewer's app-user id from the live Clerk session token's `external_id` claim — the
 * SAME claim the recipe UI (and the recipe service, fail-closed) uses as the owner key for owner-only actions
 * (delete/edit/visibility). The mock seeds recipe `ownerId` with this so those controls render for the test
 * user. `external_id` is emitted by the Clerk session-token customization on both instances (feature-001
 * task T000-prereq), so it MUST be present here.
 *
 * It first waits for the page's session to be READY — `window.Clerk` loaded (the condition `@clerk/testing`'s
 * `clerk.loaded` waits on), a session, a token — and only then reads the claim, all under ONE deadline, so a page
 * whose session never became ready fails as THAT and is never blamed on the claim. `clerk.loaded` itself is not
 * called: it waits without a bound and fails as a bare test timeout, which names nothing.
 *
 * This deliberately **throws** rather than falling back to a sentinel when the claim (or session) is missing:
 * a silent fallback would surface later as a confusing "owner control not found" assertion, whereas a real
 * regression in the session-token customization is exactly what this owner-gated suite exists to catch — so
 * it fails loud, at the source, with a diagnostic message.
 *
 * @param page - A page with a live Clerk session (call after `signInWithTicket`).
 * @returns The viewer's app-user ULID from the token's `external_id` claim.
 * @throws {Error} naming what it saw last: Clerk never loaded, no session, no token, or a token without `external_id`.
 * @sideEffect Reads the Clerk session token in the page context.
 */
export async function readViewerAppId(page: Page): Promise<string> {
    // Re-read the token each poll with `skipCache` so a freshly-backfilled claim is observed (Clerk otherwise
    // serves a cached token for ~60s). Polling mirrors the app's own tolerance of the first-token sync race
    // (`RecipeServiceClient` retries `IDENTITY_SYNC_PENDING` with a force-refreshed token) — the harness must
    // tolerate the SAME async `external_id` backfill instead of reading once and racing it.
    const read = (): Promise<ViewerSessionRead> =>
        page.evaluate(async (): Promise<ViewerSessionRead> => {
            const clerk = (
                window as unknown as {
                    Clerk?: {
                        loaded?: boolean;
                        session?: { getToken(opts?: { skipCache?: boolean }): Promise<string | null> } | null;
                    };
                }
            ).Clerk;

            if (clerk?.loaded !== true) {
                return { kind: 'clerkLoading' };
            }

            if (!clerk.session) {
                return { kind: 'signedOut' };
            }

            const token = await clerk.session.getToken({ skipCache: true });

            return token === null ? { kind: 'noToken' } : { kind: 'token', token };
        });

    return pollForExternalId(read);
}

/** What one read of the page's Clerk session found: a token, or why there is none yet. */
export type ViewerSessionRead =
    | { readonly kind: 'clerkLoading' }
    | { readonly kind: 'signedOut' }
    | { readonly kind: 'noToken' }
    | { readonly kind: 'token'; readonly token: string };

/**
 * Decode a JWT's payload and return its `external_id` claim, or `undefined` when the token is malformed or the
 * claim is absent/empty. Pure — never throws, never falls back to `sub`. The owner-key contract is
 * external_id-only (see {@link readViewerAppId}); the fail-loud lives in {@link pollForExternalId}'s timeout.
 */
export function extractExternalIdFromJwt(token: string): string | undefined {
    const payload = token.split('.')[1];

    if (payload === undefined) {
        return undefined;
    }

    try {
        const claims = JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) as Record<string, unknown>;
        const externalId = claims['external_id'];

        return typeof externalId === 'string' && externalId.length > 0 ? externalId : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Why the poll gave up, from the last read: the session that never became ready, or the claim it never carried.
 * Pure.
 */
function viewerAppIdFailure(last: ViewerSessionRead, timeoutMs: number): string {
    const waited = `waited ${timeoutMs}ms`;

    switch (last.kind) {
        case 'clerkLoading':
            return (
                `readViewerAppId: Clerk never finished loading in the page (window.Clerk.loaded stayed false; ${waited}). ` +
                'The session was not ready, which says nothing about the token: check the page reached an app route ' +
                'and that clerk-js loaded (the Frontend API may be throttled on the shared dev instance).'
            );
        case 'signedOut':
            return (
                `readViewerAppId: Clerk loaded but the page has no Clerk session (${waited}). Call signInWithTicket ` +
                'first; on a restored session the shared storageState is probably no longer valid (see ' +
                'tests/e2e/utils/authState.ts).'
            );
        case 'noToken':
            return `readViewerAppId: the Clerk session returned no session token (${waited}).`;
        case 'token':
            return (
                "readViewerAppId: the Clerk session token carries no 'external_id' claim. The session-token " +
                'customization (feature-001 T000-prereq) must emit the app-user ULID on both Clerk instances, ' +
                `and the user.created webhook must backfill it; ${waited}. Without it, recipe ` +
                'ownership is broken app-wide (owner controls never render, service 401s).'
            );
    }
}

/**
 * Poll `read` until it returns a token carrying a non-empty `external_id` claim, then resolve it. Tolerates a
 * session that is not ready yet (Clerk still loading, no session, no token) and a claim that has not yet been
 * backfilled onto the Clerk user by the async `user.created` webhook. Throws a loud, diagnostic error ONLY after
 * `timeoutMs`, naming what the LAST read saw — never a silent fallback: a persistent absence here is a real
 * regression (webhook down, or the session-token customization removed), exactly what this owner-gated suite
 * exists to catch, and a session that never became ready is a different one.
 *
 * @sideEffect Calls `read` repeatedly (a live network/token read) and sleeps between attempts.
 */
export async function pollForExternalId(
    read: () => Promise<ViewerSessionRead>,
    // 30 s: the bound `signInWithTicket` gives the session to land on Home.
    { timeoutMs = 30_000, intervalMs = 500 }: { timeoutMs?: number; intervalMs?: number } = {},
): Promise<string> {
    // Date.now()/setTimeout are fine here — this is Playwright harness code, not the deterministic workflow sandbox.
    const deadline = Date.now() + timeoutMs;

    for (;;) {
        const last = await read();

        if (last.kind === 'token') {
            const externalId = extractExternalIdFromJwt(last.token);

            if (externalId !== undefined) {
                return externalId;
            }
        }

        if (Date.now() >= deadline) {
            throw new Error(viewerAppIdFailure(last, timeoutMs));
        }

        await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
}

/**
 * Seed for a one-shot `409 VERSION_CONFLICT` from another device (W7 Task 7), in
 * the full W8-a.5 wire shape (`details.server`/`details.base`, each a `VersionConflictSide`) the rebuilt
 * conflict resolver's banner + changed-only diff + A/B/C cards + per-element merge actually read, with
 * `server`'s content DIFFERING from `base`'s (via {@link serverChanges}) so a spec observes real changed-only
 * rows instead of a diff-empty phantom conflict.
 */
export interface EnrichedConflictSeed {
    /** Fields to overlay onto the recipe's CURRENT stored state to produce the winning "server" side (e.g.
     *  `{ servings: 8 }`) — applied to the store immediately the 409 fires, mirroring how the real service
     *  already committed the other device's write by the time a client observes this conflict. */
    readonly serverChanges: Partial<RecipeDetail>;
    /** How many versions the server side is ahead of the base (the X6 staleness signal) — defaults to `1`
     *  (a single intervening save). A spec exercising the >10-versions-behind stale-base warning overrides
     *  this directly rather than the mock replaying N literal intervening writes. */
    readonly versionsAhead?: number;
}

/**
 * How the mocked parse job behaves over successive polls (plan U9).
 *
 * ⚠️ SCRIPTED, not instantaneous. A job that were `complete` on its first `GET` would let a spec pass
 * against a surface that never renders the running state at all — and the running state is where the poll,
 * the progress readout and the whole reason this resource is asynchronous actually live.
 */
export interface MockParseJobScript {
    /** How many `GET`s answer `running` before the job settles. Defaults to `1`. */
    readonly pollsBeforeSettled?: number;
    /**
     * What the job settles into. `partial` leaves one line `failed_retryable` (so the retry control is
     * reachable), `expired` answers the TTL sweep's terminal state. Defaults to `complete`.
     */
    readonly settlesAs?: 'complete' | 'partial' | 'expired';
    /** When the job's review deadline falls. Defaults to 24 hours ahead, as the service's TTL sets it. */
    readonly expiresAt?: string;
    /**
     * The phase a running poll reports on each pending line (plan 2026-10-15-011, the service's `lineProgressOf`).
     * Defaults to `queued`, what a fresh line reads; `stalled` with a large `pollsBeforeSettled` models a paste that has
     * gone quiet and waits on the cook.
     */
    readonly pendingPhase?: ParseJobLinePhase;
    /**
     * What `POST /recipe-parse-jobs/{id}/matches` writes for each parsed food, by the food's name (ADR-0071). A food the
     * script does not name reads `noMatch`. The settled job carries NO match until that call, as the real service's does.
     */
    readonly matches?: Readonly<Record<string, MockFoodMatch>>;
}

/** A match body, as the service writes it. */
export type MockMatchBody = Pick<ParseProposalMatch, 'state' | 'reason' | 'proposed' | 'candidates'>;

/**
 * A food's scripted match. `first` is what the matches call writes. `then` is what a later read of the job answers once
 * `afterReads` reads have followed it (the review finishing: a `checking` food reading `confident`), which is how a spec
 * drives a LATE verdict without a clock.
 */
export interface MockFoodMatch {
    readonly first: MockMatchBody;
    readonly then?: MockMatchBody;
    /** Reads of the job after the matches call before `then` shows. Defaults to `1`. */
    readonly afterReads?: number;
}

/** A candidate of a scripted match. */
export const mockCandidate = (
    id: string,
    name: string,
    over: { readonly isDefault?: boolean } = {},
): MockMatchBody['candidates'][number] => ({ kind: 'root', id, name, isDefault: over.isDefault ?? false });

/** Options for {@link mockRecipeApi}. */
export interface MockRecipeApiOptions {
    /** Scripted parse-job behaviour (plan U9). Defaults to "one running poll, then complete". */
    readonly parseJob?: MockParseJobScript;
    /**
     * Recipes to seed the store with (defaults to one public "Seed Recipe" owned by the viewer).
     *
     * **The default seed HIDES the first-run state, so state it explicitly when that is what you mean.**
     * Because every spec inherited a non-empty library, nothing here had ever rendered `/recipes` with
     * `recipes: []` — and a first-run library stuck on a permanent loading skeleton reached the owner
     * unseen. Pass `recipes: []` (as `recipeListEmptyStates.spec.ts` does) whenever the state under test is
     * "the viewer has nothing yet"; a convenient default is not a neutral one.
     */
    readonly recipes?: readonly RecipeDetail[];
    /**
     * The viewer's `account.paidFeatures` at `/api/v1/users/me` (plan 2026-10-14-009 D6). Defaults to `granted` so
     * private is enabled. The stubbed recipe service follows it the way the real one follows roles: `granted` is a
     * premium cook, `upsell` and `hidden` are not.
     */
    readonly paidFeatures?: PaidFeatures;
    /**
     * A free cook's private-slot limit at `GET /api/v1/recipes/private-slots` (ADR-0073). Defaults to
     * {@link E2E_PRIVATE_SLOT_LIMIT}; a spec lowers it to fill the slots with a few seeded recipes. The stubbed service
     * counts the viewer's own private recipes in the store, refuses a private create or flip at the limit with
     * `403 PRIVATE_SLOTS_FULL`, and answers a `granted` viewer (a premium cook) with `unlimited`.
     */
    readonly privateSlotLimit?: number;
    /**
     * Recipe ids whose Make public the stubbed service refuses with `400 INVALID_VISIBILITY` and `details.reason:
     * 'STATEMENT_REQUIRED'` until the write carries a `statement` (ADR-0095). A write that carries one stores its source and
     * kind as the service does (`sourceOfStatement`, `statementKindOf`) and stores the visibility the client sent. The
     * service's own rule that a third-party answer keeps the recipe Private is not modelled here. A listed
     * recipe is served with `publicNeedsStatement: true`, as the service serves it, and the write clears it.
     */
    readonly statementOwedFor?: readonly string[];
    /** The app-user id the viewer owns recipes as (matches the recipe `ownerId` so owner controls show). */
    readonly viewerId?: string;
    /** Collections to seed the store with (defaults to none — the collection list starts empty). */
    readonly collections?: readonly MockCollection[];
    /**
     * One-shot conflicts keyed by recipe id (W7 Task 7), in the full W8-a.5 `server`/`base` wire shape the
     * conflict resolver (banner, changed-only diff, A/B/C cards, per-element merge) reads. The FIRST update to a listed recipe id fires the enriched 409
     * and applies its `serverChanges`, bumping the store; the entry is then cleared, so a retry against the
     * fresh version succeeds normally.
     */
    readonly enrichedConflicts?: Readonly<Record<string, EnrichedConflictSeed>>;
    /**
     * How many of the NEXT photo-upload presign calls (across every recipe) fail with a `500`, one-shot —
     * decremented per call, so the (N+1)th and later presigns succeed normally (w3/e7 per-file photo status:
     * lets a spec drive a queue item to `failed` deterministically, then prove Retry recovers it). Defaults
     * to `0` (every upload succeeds), matching every existing photo spec's behavior unchanged.
     */
    readonly failPhotoUploads?: number;
    /**
     * Author handles resolved for a collection's source owner AT CLONE time (mirrors the service's
     * `AuthorHandlesDal.findHandle`, W5 Task 2) — keyed by app-user id. An owner with no entry here clones
     * with `sourceOwnerDisplayName` OMITTED, exactly as the real service degrades when a handle hasn't resolved
     * yet (the attribution falls back to the collection name only).
     */
    readonly authorHandles?: Readonly<Record<string, string>>;
    /**
     * Page size for `GET /api/v1/collections` (W5/C7 "Load more" pagination). Defaults to the service's own
     * default (20, `pageQuerySchema`) so every existing small seed still renders on a single page with no
     * `hasMore`; a pagination spec overrides this to a small number rather than seeding 21+ collections.
     */
    readonly collectionsPageSize?: number;
    /**
     * A recipe's version history (W6 Task 6), keyed by recipe id — `GET /api/v1/recipes/{id}/versions` serves
     * these DESCENDING by `versionNumber` regardless of the array order given here (mirrors the service's
     * real `ORDER BY version_number DESC`, `versions.dal.ts`). A recipe absent here has no version history
     * (an empty list) — the honest default for a recipe seeded without one. Restoring a version APPENDS a
     * new, higher-numbered version (never rewrites history) and advances the recipe's `currentVersion`,
     * exactly as the real restore endpoint does.
     */
    readonly recipeVersions?: Readonly<Record<string, readonly RecipeVersion[]>>;
    /**
     * Bindings that no longer exist (plan 002 R52). A restore refuses — 409 `VERSION_LINE_UNRESTORABLE`, naming the
     * snapshot positions — when a snapshot line points at one of these AND the version saved no name for it, exactly
     * as `decideRestoreLine` does. Nothing is written.
     */
    readonly goneBindingIds?: readonly string[];
    /**
     * What the editor's batch nutrition read (`POST /api/v1/ingredients/food-nutrition`, plan 002 U9) answers, by ROOT
     * food id: figures per 100 g, or `'unavailable'` when food could not be asked. Any other ref answers `absent`.
     * `hasVariants` is food's statement that the root has a live variant, which offers `Add details` (curated U14).
     */
    readonly foodNutrition?: Readonly<
        Record<
            string,
            | {
                  readonly caloriesPer100g?: number;
                  readonly proteinGPer100g?: number;
                  readonly carbsGPer100g?: number;
                  readonly fatGPer100g?: number;
                  readonly hasVariants?: boolean;
              }
            | 'unavailable'
        >
    >;
    /**
     * What `GET /api/v1/ingredients/{id}/status` answers (the FAILED row's Try again, plan 002 V1), by binding id.
     * A binding not listed answers 404.
     */
    readonly ingredientStatuses?: Readonly<Record<string, string>>;
    /**
     * The cook's own foods, as the food double holds them (`./foodApi.ts`'s `ownFoodLedger`): `by-food` admits each, as
     * the real service reads the food from food. Pass the SAME ledger to `mockFoodApi`, so a food the cook makes there
     * can go on a line here.
     */
    readonly ownFoods?: OwnFoodLedger;
    /**
     * The status food gives the row `POST /api/v1/ingredients/by-name` makes ("Find nutrition for “…”"). The service
     * answers with a status that is not final, and the editor commits the line as it is: `PENDING` (the default) is
     * polled, and `UNRESOLVED` waits for the cook to choose on its row.
     */
    readonly byNameStatus?: typeof FoodResolutionStatus.PENDING | typeof FoodResolutionStatus.UNRESOLVED;
}

/**
 * Install the recipe-service route mocks on `page`. Returns the live store so a spec can assert server state.
 *
 * Installing the double DETACHES from whatever app page is currently live. The caller has usually just
 * `signInWithTicket`'d onto Home, and that landing document is mid-lifecycle: its recent-recipes rail can
 * still issue `GET /api/v1/recipes?pageSize=4` and `POST …/nutrition-batch` AFTER the double appears —
 * served by the double (a Home spec's `?pageSize=4` read hitting the seeded store) and, worse, COUNTED by
 * any request-counting the spec arms before its own navigation, so an "exactly once" assertion captures
 * another page's legitimate traffic (this was a ~50% flake on recipeCalories and ssrPrefetch). Navigating to
 * `about:blank` tears the landing document down and aborts its in-flight fetches, so the double owns exactly
 * the navigations the spec performs next. The Clerk session lives in the context's cookies, so the next
 * `page.goto` still carries it; a spec needing the viewer's id must `readViewerAppId` BEFORE installing
 * (`about:blank` has no `window.Clerk`).
 *
 * @param page - The Playwright page.
 * @param options - Seed data + viewer identity/tier.
 * @returns The in-memory recipe store (id → detail).
 * @sideEffect Navigates `page` to `about:blank`, then registers a `page.route` handler.
 */
export async function mockRecipeApi(
    page: Page,
    options: MockRecipeApiOptions = {},
): Promise<Map<string, RecipeDetail>> {
    // Detach BEFORE the double exists. A route handler that appears while the landing document is live will
    // serve (and be counted by) that document's own in-flight rail reads; `about:blank` aborts them instead.
    await page.goto('about:blank');

    const viewerId = options.viewerId ?? 'usr_e2e';
    const paidFeatures = options.paidFeatures ?? 'granted';
    // What the stubbed recipe service treats the viewer as — the real one decides from roles, which `granted` stands for.
    const tier: 'free' | 'premium' = paidFeatures === 'granted' ? 'premium' : 'free';
    const privateSlotLimit = options.privateSlotLimit ?? E2E_PRIVATE_SLOT_LIMIT;
    const statementOwedFor = new Set(options.statementOwedFor ?? []);
    const authorHandles = options.authorHandles ?? {};
    const collectionsPageSize = options.collectionsPageSize ?? 20;
    const store = new Map<string, RecipeDetail>();
    const collections = new Map<string, MockCollection>();
    // Version history (W6 Task 6) — id -> its versions, MUTATED in place by a restore (appended, never
    // rewritten) so a subsequent `GET .../versions` reflects it.
    const recipeVersions = new Map<string, RecipeVersion[]>(
        Object.entries(options.recipeVersions ?? {}).map(([id, versions]) => [id, [...versions]]),
    );
    // Ratings (FR-013). The viewer's OWN rating per recipe (id → stars), held apart from the base aggregate of
    // OTHER users' ratings captured at seed time, so the recomputed `averageRating`/`ratingCount` model the
    // real trigger: a per-user upsert (re-rating REPLACES, never adds — Sc7) plus an idempotent remove (Sc10).
    const viewerRatings = new Map<string, number>();
    const baseAggregates = new Map<string, { sum: number; count: number }>();
    // One-shot conflicts (W7 Task 7): consumed on the first update to each listed recipe.
    const pendingEnrichedConflicts = new Map<string, EnrichedConflictSeed>(
        Object.entries(options.enrichedConflicts ?? {}),
    );
    // ── Parse jobs (plan U9) ───────────────────────────────────────────────────────────────────────
    //
    // A small scripted store: `POST` splits the pasted text into pending lines, each `GET` decrements a
    // per-job poll budget, and the job settles once that budget runs out. Lines are mutated in place by a
    // line edit, so a spec observes the SAME job carrying the corrected text rather than a fresh one.
    const parseJobScript = options.parseJob ?? {};
    const parseJobs = new Map<string, ParseJobResponse>();
    const parseJobPollsLeft = new Map<string, number>();
    /**
     * Jobs whose SCRIPTED terminal state has already been served — after which they settle `complete`.
     *
     * ⛔ ONE-SHOT, and without this the `partial` script is unusable: a retry that re-settled `partial`
     * would model a transient enqueue failure that recurs identically forever, so the spec asserting a
     * retry RECOVERS the job could never pass. One-shot is also the truthful model — `retry` re-drives
     * exactly the lines that did not go through, and the failure it re-drives them past was transient by
     * definition (`unparseable` is the terminal one, and no retry touches it).
     */
    const parseJobScriptSpent = new Set<string>();
    let nextParseJobId = 1;
    /** Jobs whose matches the service has written, and how many reads have followed (`MockFoodMatch.afterReads`). */
    const matchedJobReads = new Map<string, number>();
    /** The foods the matches script names, by id: `by-food` admits each, as the service admits a catalog food. */
    const matchedFoodNames = new Map<string, string>();

    for (const scripted of Object.values(options.parseJob?.matches ?? {})) {
        for (const body of [scripted.first, scripted.then]) {
            for (const candidate of [...(body?.candidates ?? []), ...(body?.proposed ? [body.proposed] : [])]) {
                matchedFoodNames.set(candidate.id, candidate.name);
            }
        }
    }

    /** The job as a read answers it once its matches are written: each food's `first` match, or its `then` when due. */
    const withMatches = (job: ParseJobResponse, reads: number): ParseJobResponse => ({
        ...job,
        lines: job.lines.map((line) => ({
            ...line,
            proposal:
                line.proposal === null
                    ? null
                    : {
                          ...line.proposal,
                          foods: line.proposal.foods.map((food) => {
                              const scripted = parseJobScript.matches?.[food.name];
                              const due = scripted?.then !== undefined && reads >= (scripted.afterReads ?? 1);
                              const body: MockMatchBody = (due ? scripted.then : scripted?.first) ?? {
                                  state: 'noMatch',
                                  reason: 'noCandidates',
                                  proposed: null,
                                  candidates: [],
                              };

                              return { ...food, match: body };
                          }),
                      },
        })),
    });

    /** Settle a job's lines into the scripted terminal shape (once) or into `complete` (thereafter). */
    const settleParseJob = (job: ParseJobResponse): ParseJobResponse => {
        const settlesAs = parseJobScriptSpent.has(job.id) ? 'complete' : (parseJobScript.settlesAs ?? 'complete');
        parseJobScriptSpent.add(job.id);

        if (settlesAs === 'expired') {
            return { ...job, status: 'expired' };
        }

        return {
            ...job,
            status: settlesAs,
            lines: job.lines.map((line, index) =>
                // `partial` leaves the LAST line retryable so the retry control is reachable while the rest
                // of the job still renders its proposals.
                settlesAs === 'partial' && index === job.lines.length - 1
                    ? { ...line, status: 'failed_retryable', proposal: null, progress: null }
                    : {
                          ...line,
                          status: 'parsed',
                          progress: null,
                          proposal: {
                              raw: line.sourceLine,
                              quantity: { kind: 'exact', value: 2 },
                              unit: 'cup',
                              statedMeasure: '2 cups',
                              foods: [
                                  {
                                      name: line.sourceLine.replace(/^[\d\s./]+(cups?|tsp|tbsp)?\s*/i, '') || 'flour',
                                      prep: null,
                                  },
                              ],
                              reviewReasons: [],
                          },
                      },
            ),
        };
    };

    let nextId = 1;
    let nextCollectionId = 1;
    // Freeform (user-entered) ingredient create — REQ-032b requires every freeform line to come back
    // flagged `isUserEntered: true`, distinct from the fixed catalog-resolved `catalogIngredient` double.
    let nextFreeformIngredientId = 1;
    /** The cook's own foods this session admitted through `by-food` (S5.5), by food id. */
    const authoredIngredientsByFoodId = new Map<string, Ingredient>();
    let nextAuthoredFoodId = 1;
    /** The rows `by-name` made this session, by name: one name is one row, as the service dedupes on the food. */
    const byNameIngredients = new Map<string, Ingredient>();
    let nextByNameId = 1;
    // The bindings this mock has handed out (id → name, root food, declared flag), so a recipe write names each line
    // from its binding exactly as the service does — the wire input never carries a name (plan 002 R9). Seeded with
    // the fixed ingredient ids specs put on lines; every admit and every declared name registers its own.
    const ingredientCatalog = new Map<string, MockBinding>([
        [catalogIngredient.id, bindingOf(catalogIngredient)],
        [admittedCatalogIngredient.id, bindingOf(admittedCatalogIngredient)],
        [E2E_INGREDIENT_IDS.oliveOil, { name: 'Olive oil', foodId: 'food_olive_oil', isUserEntered: false }],
        [E2E_INGREDIENT_IDS.mango, { name: 'Mango', foodId: 'food_mango', isUserEntered: false }],
    ]);
    const resolveBinding: ResolveBinding = (ingredientId) => ingredientCatalog.get(ingredientId);
    // Photos (T067/CP-6/P3): a recipe id → its confirmed photos, in display order. Seeded from each
    // recipe's embedded `photos` so a spec that pre-seeds a cover photo sees it on both the detail's
    // embedded list AND `GET /api/v1/recipes/{id}/photos`, exactly as the two stay in sync in production.
    const photoStore = new Map<string, RecipePhoto[]>();
    let nextPhotoId = 1;
    // One-shot photo-upload failure countdown (w3/e7): decremented on every presign call while positive.
    let remainingPhotoUploadFailures = options.failPhotoUploads ?? 0;

    const seed = options.recipes ?? [
        makeRecipeDetail({ id: 'ec000000-0000-4000-8000-00000000002c', ownerId: viewerId, title: 'Seed Recipe' }),
    ];

    for (const recipe of seed) {
        // The service tells the owner a private recipe owes a statement (`publicNeedsStatement`); the page then skips the confirm.
        store.set(recipe.id, statementOwedFor.has(recipe.id) ? { ...recipe, publicNeedsStatement: true } : recipe);
        photoStore.set(recipe.id, [...recipe.photos]);

        // A seeded recipe's lines name bindings the service handed out when that recipe was written, so a save that
        // keeps them is a save the real service accepts. Registering them here keeps the double's refusal of an
        // UNKNOWN binding honest without refusing a stored one.
        for (const line of recipe.ingredients) {
            if (!ingredientCatalog.has(line.ingredientId)) {
                ingredientCatalog.set(line.ingredientId, {
                    ...(line.name === undefined ? {} : { name: line.name }),
                    ...(line.foodId === undefined ? {} : { foodId: line.foodId }),
                    isUserEntered: line.isUserEntered,
                });
            }
        }

        // Capture the seed's aggregate as the base of OTHER users' ratings — the viewer has not rated yet, so
        // whatever the seed carries is attributable to everyone else. A viewer rating layers on top of this.
        baseAggregates.set(recipe.id, {
            count: recipe.ratingCount,
            sum: (recipe.averageRating ?? 0) * recipe.ratingCount,
        });
    }

    /**
     * Recompute a recipe's stored `averageRating`/`ratingCount` from its base (other users) plus the viewer's
     * current rating, exactly as the DB trigger would: the viewer contributes AT MOST one rating (a re-rate
     * replaces, never stacks), and a removed rating drops back to the base. An aggregate of zero ratings has
     * NO average (absent, never `0` — the recipe-core invariant).
     */
    const applyRating = (id: string): void => {
        const current = store.get(id);
        const base = baseAggregates.get(id);

        if (current === undefined || base === undefined) {
            return;
        }

        const mine = viewerRatings.get(id);
        const count = base.count + (mine !== undefined ? 1 : 0);
        const sum = base.sum + (mine ?? 0);
        const next: RecipeDetail = { ...current, ratingCount: count };

        if (count > 0) {
            next.averageRating = sum / count;
        } else {
            delete (next as { averageRating?: number }).averageRating;
        }

        store.set(id, next);
    };

    /**
     * Project a stored recipe to the DETAIL read response: the stored aggregate plus the VIEWER's own rating
     * (`viewerRating`, FR-013). The real service attaches this on the detail read ONLY — a per-(recipe,viewer)
     * lookup that the list/search projections deliberately omit — and the rating INPUT pre-selects its stars
     * (and offers "Remove my rating") from it. Keeping it out of the store is what makes that split hold:
     * `toRecipeListRow` cannot leak a viewer-scoped field it never sees.
     */
    const toRecipeDetailResponse = (detail: RecipeDetail): RecipeDetail => {
        const mine = viewerRatings.get(detail.id);

        return mine === undefined ? detail : { ...detail, viewerRating: mine };
    };

    for (const collection of options.collections ?? []) {
        collections.set(collection.id, collection);
    }

    /**
     * The viewer's private, PUBLISHED, undeleted recipes in the store: what the real service counts (ADR-0073 section 12 -
     * a draft holds no slot).
     */
    const privateSlotsUsed = (): number =>
        [...store.values()].filter(
            (recipe) => recipe.ownerId === viewerId && recipe.visibility === 'private' && recipe.status === 'published',
        ).length;

    await page.route('**/api/v1/**', async (route) => {
        const request = route.request();
        const method = request.method();
        const url = new URL(request.url());
        const path = url.pathname;
        const body = (): Record<string, unknown> =>
            request.postData() ? JSON.parse(request.postData() as string) : {};

        // Identity profile → drives every paid-feature surface (`account.paidFeatures`). Built from the published contract's factories
        // rather than a literal: `ProfileServiceClient.getMe` PARSES this against `userProfileSchema`, so a body
        // short of its seven `user` / five `account` fields fails the query and silently re-gates the viewer to
        // free — which is how a hand-written literal here left the private-visibility control disabled.
        if (path.endsWith('/api/v1/users/me')) {
            return route.fulfill({
                json: {
                    user: makeUserProfileUser({ id: viewerId, displayName: 'E2E', email: 'e2e@example.com' }),
                    account: makeUserProfileAccount({ userId: viewerId, paidFeatures }),
                },
            });
        }

        // The shell reads the viewer's settings on every page (the `/` shortcut, ADR-0059). Answered with the published
        // defaults so no spec reaches a real identity service for it; a spec that needs state registers
        // `mockSettingsApi` AFTER this and its route wins.
        if (path.endsWith('/api/v1/users/me/settings') && method === 'GET') {
            return route.fulfill({ json: SETTINGS_DEFAULTS });
        }

        // Plan 002 V1 — a FAILED row's Try again: the binding's status read, answered from `options.ingredientStatuses`.
        const statusPath = path.match(/\/api\/v1\/ingredients\/([^/]+)\/status$/);

        if (statusPath !== null && method === 'GET') {
            const bindingId = statusPath[1] ?? '';
            const status = options.ingredientStatuses?.[bindingId];

            if (status === undefined) {
                return route.fulfill({ status: 404, json: { code: 'NOT_FOUND', message: 'No such ingredient.' } });
            }

            return route.fulfill({
                json: {
                    id: bindingId,
                    name: bindingId,
                    isUserEntered: false,
                    foodResolutionStatus: status,
                    createdAt: '2026-10-01T00:00:00.000Z',
                },
            });
        }

        // Plan 002 U9 — the editor's ONE batch nutrition read, answered from `options.foodNutrition`.
        if (path.endsWith('/api/v1/ingredients/food-nutrition') && method === 'POST') {
            const { refs } = (route.request().postDataJSON() ?? { refs: [] }) as {
                readonly refs: readonly { readonly kind: string; readonly id: string }[];
            };
            const figures = options.foodNutrition ?? {};

            return route.fulfill({
                json: {
                    entries: refs.map((ref) => {
                        const known = ref.kind === 'root' ? figures[ref.id] : undefined;

                        if (known === undefined) {
                            return { outcome: 'absent', ref };
                        }

                        return known === 'unavailable'
                            ? { outcome: 'unavailable', ref }
                            : { outcome: 'found', ref, freshness: 'fresh', portions: [], ...known };
                    }),
                },
            });
        }

        // Ingredient search + freeform create.
        //
        // `/search` is an `Ingredient[]` of bound foods: the recipe-SEARCH ingredient filter's read, whose result
        // `foodId`s become `foodIds` filter values. The editor's picker searches food directly (`foodApi.ts`).
        // Matched BEFORE the bare `/api/v1/ingredients` create route so the longer paths win.
        if (path.endsWith('/api/v1/ingredients/search')) {
            return route.fulfill({ json: [catalogIngredient] });
        }

        // Search Stage 2's pick path: admit a catalog suggestion as a food-backed row that ALREADY carries
        // nutrition (the server does the golden-record read + backfill before responding — hence 200, not the
        // 202 `by-name` returns). An unknown food id is a 400, mirroring `UNKNOWN_INGREDIENT`.
        if (path.endsWith('/api/v1/ingredients/by-food') && method === 'POST') {
            const { foodId } = body() as { foodId?: string };

            // One of the cook's own foods is admitted once, then held: a second admission answers the same row.
            const authored = foodId === undefined ? undefined : authoredIngredientsByFoodId.get(foodId);

            if (authored !== undefined) {
                return route.fulfill({ json: authored });
            }

            // S5.5: one of the cook's own foods, made through food's create or already theirs.
            const own = foodId === undefined ? undefined : options.ownFoods?.foods.find((food) => food.id === foodId);

            if (own !== undefined) {
                const ingredient: Ingredient = {
                    id: `a0000000-0000-4000-8000-${String(nextAuthoredFoodId++).padStart(12, '0')}`,
                    name: own.name ?? '',
                    foodId: own.id,
                    foodResolutionStatus: FoodResolutionStatus.RESOLVED,
                    isUserEntered: false,
                    createdAt: ISO,
                };

                authoredIngredientsByFoodId.set(own.id, ingredient);
                ingredientCatalog.set(ingredient.id, bindingOf(ingredient));

                return route.fulfill({ json: ingredient });
            }

            if (foodId === E2E_SALT_FOOD.foodId) {
                return route.fulfill({ json: catalogIngredient });
            }

            // A food the matches script names (ADR-0071): admitted once as a resolved, food-backed row, then held.
            const scriptedName = foodId === undefined ? undefined : matchedFoodNames.get(foodId);

            if (foodId !== undefined && scriptedName !== undefined) {
                const known = authoredIngredientsByFoodId.get(foodId);
                const ingredient: Ingredient = known ?? {
                    id: `c0000000-0000-4000-8000-${String(nextAuthoredFoodId++).padStart(12, '0')}`,
                    name: scriptedName,
                    foodId,
                    foodResolutionStatus: FoodResolutionStatus.RESOLVED,
                    isUserEntered: false,
                    createdAt: ISO,
                };

                authoredIngredientsByFoodId.set(foodId, ingredient);
                ingredientCatalog.set(ingredient.id, bindingOf(ingredient));

                return route.fulfill({ json: ingredient });
            }

            if (foodId !== catalogSuggestionFoodId) {
                return route.fulfill({
                    status: 400,
                    json: { code: 'UNKNOWN_INGREDIENT', message: `Food '${foodId ?? ''}' cannot back an ingredient.` },
                });
            }

            return route.fulfill({ json: admittedCatalogIngredient });
        }

        // "Find nutrition for “…”": food makes a row from the cook's words, and the service answers `202` with the
        // status `options.byNameStatus` names. The binding is registered, so a save naming it is one the service accepts.
        if (path.endsWith('/api/v1/ingredients/by-name') && method === 'POST') {
            // Parsed with the service's own request declaration, so a body it would refuse fails the spec here.
            const { name } = createIngredientRequestSchema.parse(request.postDataJSON());
            const known = byNameIngredients.get(name.toLowerCase());

            if (known !== undefined) {
                return route.fulfill({ status: 202, json: known });
            }

            const serial = String(nextByNameId++).padStart(12, '0');
            const ingredient: Ingredient = {
                // A UUID, as `E2E_INGREDIENT_IDS` explains: the save parses a line's id against `z.uuid()`.
                id: `b0000000-0000-4000-8000-${serial}`,
                name,
                foodId: `food_by_name_${serial}`,
                foodResolutionStatus: options.byNameStatus ?? FoodResolutionStatus.PENDING,
                isUserEntered: false,
                createdAt: ISO,
            };

            byNameIngredients.set(name.toLowerCase(), ingredient);
            ingredientCatalog.set(ingredient.id, bindingOf(ingredient));

            return route.fulfill({ status: 202, json: ingredient });
        }

        if (path.endsWith('/api/v1/ingredients') && method === 'POST') {
            const { name } = body() as { name?: string };
            const freeform: Ingredient = {
                // A UUID for the same reason as `E2E_INGREDIENT_IDS`: this id goes straight onto a recipe
                // line, and the save that follows parses it against `z.uuid()` before sending.
                id: `f0000000-0000-4000-8000-${String(nextFreeformIngredientId++).padStart(12, '0')}`,
                name: name ?? 'Custom ingredient',
                isUserEntered: true,
                createdAt: ISO,
            };
            // Register it so a recipe line referencing it projects `isUserEntered: true` on the next read —
            // the gate REQ-034's partial-nutrition disclosure turns on.
            ingredientCatalog.set(freeform.id, bindingOf(freeform));

            return route.fulfill({ status: 201, json: freeform });
        }

        // Photos (T067/CP-6/P3 — presign → direct S3 PUT → confirm, driven by `useRecipePhotoUpload`).
        // Matched BEFORE the bare `/photos` list route so the longer, more specific paths win.

        // Presign: mint a mock S3 URL under MOCK_S3_ORIGIN; the object key encodes the recipe + a counter
        // so a confirm can be traced back to the presign that minted it, exactly as the real key does.
        const uploadUrlPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/photos\/upload-url$/);

        if (uploadUrlPath && method === 'POST') {
            // A short artificial delay so the busy affordance the hook drives (`uploading`) is observable
            // by the spec rather than resolving within the same event-loop turn as the click.
            await new Promise((resolve) => setTimeout(resolve, 200));

            // One-shot failure injection (w3/e7 per-file photo status): the presign step is the single
            // simplest point to fail an upload deterministically — `useRecipePhotoUpload` treats a rejected
            // presign identically to a failed PUT or a failed confirm (its `catch` doesn't distinguish),
            // so failing HERE exercises the exact same `errorMessage` → queue-item-`failed` path a real S3
            // or confirm failure would.
            if (remainingPhotoUploadFailures > 0) {
                remainingPhotoUploadFailures -= 1;

                return route.fulfill({
                    status: 500,
                    json: { code: 'INTERNAL_ERROR', message: 'Simulated upload failure' },
                });
            }

            const id = uploadUrlPath[1] as string;
            const key = `uploads/${id}/mock_${nextPhotoId}.jpg`;
            const response: UploadUrlResponse = {
                uploadUrl: `${MOCK_S3_ORIGIN}/${key}`,
                key,
                expiresIn: 900,
                maxBytes: 5_242_880,
            };

            return route.fulfill({ json: response });
        }

        // Confirm: record the uploaded key against the recipe, appended at the next display order — the
        // same shape `POST /api/v1/recipes/{id}/photos/confirm` returns (201, the created `RecipePhoto`).
        const confirmPhotoPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/photos\/confirm$/);

        if (confirmPhotoPath && method === 'POST') {
            const id = confirmPhotoPath[1] as string;
            const input = body();
            const key = typeof input['key'] === 'string' ? input['key'] : `uploads/${id}/mock_${nextPhotoId}.jpg`;
            const contentType = typeof input['contentType'] === 'string' ? input['contentType'] : 'image/jpeg';
            const existing = photoStore.get(id) ?? [];
            const photo: RecipePhoto = {
                // A v4 UUID, as the service mints: the client validates a reorder body against the service's own
                // schema (`z.uuid({ version: 'v4' })`) before sending, so a `pht_N` id never reached the wire.
                id: `00000000-0000-4000-8000-${String(nextPhotoId++).padStart(12, '0')}`,
                recipeId: id,
                key,
                url: `https://cdn.example.com/${key}`,
                contentType,
                order: existing.length + 1,
                createdAt: ISO,
            };
            photoStore.set(id, [...existing, photo]);

            return route.fulfill({ status: 201, json: photo });
        }

        // Reorder (the tile menu's Set as cover, Move earlier and Move later): the body carries the WHOLE new order and
        // the service accepts only an exact reordering of the recipe's current photos (400 otherwise), so the mock does
        // too. Re-derives `order` 1..N, which is what makes "the cover is the lowest-order photo" keep holding.
        const reorderPhotosPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/photos\/reorder$/);

        if (reorderPhotosPath && method === 'PATCH') {
            const id = reorderPhotosPath[1] as string;
            const current = photoStore.get(id) ?? [];
            const body = route.request().postDataJSON() as { photoIds: string[] };
            const exact =
                body.photoIds.length === current.length &&
                new Set(body.photoIds).size === current.length &&
                current.every((photo) => body.photoIds.includes(photo.id));

            if (!exact) {
                return route.fulfill({
                    status: 400,
                    json: { code: 'VALIDATION_ERROR', message: 'Not an exact reordering.' },
                });
            }

            const reordered = body.photoIds.map((photoId, index) => ({
                ...(current.find((photo) => photo.id === photoId) as RecipePhoto),
                order: index + 1,
            }));
            photoStore.set(id, reordered);

            return route.fulfill({ json: reordered });
        }

        // Delete one confirmed photo (the per-photo Remove control, and the commit step of U6's
        // upload-first Replace). Re-derives `order` so the surviving photos stay 1..N with no gap — the same
        // renumbering the service does, and what makes "the cover is the lowest-order photo" keep holding.
        // Matched BEFORE the bare `/photos` list route so the longer path wins.
        const deletePhotoPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/photos\/([^/]+)$/);

        if (deletePhotoPath && method === 'DELETE') {
            const id = deletePhotoPath[1] as string;
            const photoId = deletePhotoPath[2] as string;
            const remaining = (photoStore.get(id) ?? []).filter((photo) => photo.id !== photoId);
            photoStore.set(
                id,
                remaining.map((photo, index) => ({ ...photo, order: index + 1 })),
            );

            return route.fulfill({ status: 204, body: '' });
        }

        // List (edit surface mounts the uploader): the recipe's confirmed photos, in order.
        const photosListPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/photos$/);

        if (photosListPath && method === 'GET') {
            const id = photosListPath[1] as string;

            return route.fulfill({ json: photoStore.get(id) ?? [] });
        }

        // ─── Version history (W6 Task 6) ───────────────────────────────────────────────────────────
        // Ordered most-specific-first (restore, then a single version, then the list) so a longer path
        // always wins — the same discipline the photo/rating routes above follow.

        // Restore: rewrite the recipe from the target version's snapshot and APPEND a new, higher-numbered
        // version recording the restore (never rewrites history — mirrors `RecipesService.restore`).
        const restoreVersionPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/versions\/([^/]+)\/restore$/);

        if (restoreVersionPath && method === 'POST') {
            const id = restoreVersionPath[1] as string;
            const versionNumber = Number(restoreVersionPath[2]);
            const current = store.get(id);
            const versions = recipeVersions.get(id) ?? [];
            const target = versions.find((version) => version.versionNumber === versionNumber);

            if (!current || !target) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            // Plan 002 R52 — refuse the whole restore, before any write, when a line has no binding left and no
            // saved name to find one by.
            const gone = new Set(options.goneBindingIds ?? []);
            const unrestorable = target.snapshot.ingredients.flatMap((ingredient, position) =>
                gone.has(ingredient.ingredientId) && ingredient.ingredientName === undefined ? [position] : [],
            );

            if (unrestorable.length > 0) {
                return route.fulfill({
                    status: 409,
                    json: {
                        code: 'VERSION_LINE_UNRESTORABLE',
                        message: 'This version cannot be restored: some of its ingredients no longer exist.',
                        details: { positions: unrestorable },
                    },
                });
            }

            const nextVersionNumber =
                Math.max(current.currentVersion, ...versions.map((version) => version.versionNumber)) + 1;
            const { snapshot } = target;
            const restoredDetail: RecipeDetail = {
                ...current,
                title: snapshot.title,
                description: snapshot.description,
                servings: snapshot.servings,
                prepTimeMinutes: snapshot.prepTimeMinutes,
                cookTimeMinutes: snapshot.cookTimeMinutes,
                totalTimeMinutes: snapshot.prepTimeMinutes + snapshot.cookTimeMinutes,
                currentVersion: nextVersionNumber,
                ingredients: snapshot.ingredients.map((ingredient) => ({
                    ingredientId: ingredient.ingredientId,
                    name: ingredient.ingredientName,
                    quantity: ingredient.quantity,
                    ...(ingredient.unit !== undefined ? { unit: ingredient.unit } : {}),
                    ...(ingredient.displayText !== undefined ? { notes: ingredient.displayText } : {}),
                    ...(ingredient.preparation !== undefined ? { preparation: ingredient.preparation } : {}),
                    ...(ingredient.groupLabel !== undefined ? { groupLabel: ingredient.groupLabel } : {}),
                    isUserEntered: ingredient.isUserEntered,
                })),
                steps: snapshot.steps.map((step) => ({
                    stepNumber: step.stepNumber,
                    instruction: step.instruction,
                    ...(step.timerSeconds !== undefined ? { timerSeconds: step.timerSeconds } : {}),
                })),
            };
            store.set(id, restoredDetail);

            const restoredVersion: RecipeVersion = {
                id: `ver_restore_${nextVersionNumber}`,
                recipeId: id,
                versionNumber: nextVersionNumber,
                snapshot: { ...snapshot, version: nextVersionNumber },
                createdBy: viewerId,
                changeSummary: `Restored from version ${versionNumber}`,
                createdAt: RESTORED_ISO,
            };
            recipeVersions.set(id, [...versions, restoredVersion]);

            const response: RestoreVersionResponse = {
                recipe: restoredDetail,
                restoredFromVersion: versionNumber,
                currentVersion: nextVersionNumber,
            };

            return route.fulfill({ json: response });
        }

        // A single version snapshot — served for completeness; the version-history container reads
        // Preview/Compare data straight off the already-loaded list (`useRecipeVersions`), never this route.
        const singleVersionPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/versions\/([^/]+)$/);

        if (singleVersionPath && method === 'GET') {
            const id = singleVersionPath[1] as string;
            const versionNumber = Number(singleVersionPath[2]);
            const version = (recipeVersions.get(id) ?? []).find((v) => v.versionNumber === versionNumber);

            return version ? route.fulfill({ json: version }) : route.fulfill({ status: 404, json: NOT_FOUND_BODY });
        }

        // The version list — newest-first, mirroring the service's real `ORDER BY version_number DESC`.
        const versionsListPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/versions$/);

        if (versionsListPath && method === 'GET') {
            const id = versionsListPath[1] as string;
            const versions = [...(recipeVersions.get(id) ?? [])].sort((a, b) => b.versionNumber - a.versionNumber);

            return route.fulfill({ json: versions });
        }

        // Clone → a new recipe owned by the viewer, attributed to the source.
        const clone = path.match(/\/api\/v1\/recipes\/([^/]+)\/clone$/);

        if (clone && method === 'POST') {
            const source = store.get(clone[1] as string);

            // ADR-0073 section 12: a clone is always a DRAFT (below), and a draft holds no slot, so the service never
            // refuses a copy for slots. The slot is taken when the cook publishes it (the update route).

            // Plan 002: mirror the service's clone — the source's private-food lines (the ones a stranger sees as
            // RESOLVED_UNAVAILABLE, with no name) KEEP their binding on the clone, and the response carries the
            // banner's count of them. Only when there is one, like the real wire.
            const unbound = (source?.ingredients ?? []).filter(
                (ingredient) => ingredient.resolutionStatus === 'RESOLVED_UNAVAILABLE',
            ).length;
            const created = makeRecipeDetail({
                id: `ec100000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
                ownerId: viewerId,
                title: `${source?.title ?? 'Recipe'} (copy)`,
                visibility: 'private',
                // Owner 2026-10-13: Save a copy creates a DRAFT, as the service does.
                status: 'draft',
                clonedFromId: clone[1] as string,
                sourceAttribution: source?.title,
                ...(source === undefined ? {} : { ingredients: source.ingredients }),
                ...(unbound > 0 ? { clonePrivateFoodLineCount: unbound } : {}),
            });
            store.set(created.id, created);

            return route.fulfill({ status: 201, json: created });
        }

        // The caller's private-slot standing (ADR-0073). Matched BEFORE the single-recipe route, which would read
        // `private-slots` as a recipe id. A premium cook has no limit; a free cook's count is their private recipes.
        if (path.endsWith('/api/v1/recipes/private-slots') && method === 'GET') {
            return route.fulfill({
                json:
                    tier === 'premium'
                        ? { kind: 'unlimited' }
                        : { kind: 'limited', used: privateSlotsUsed(), limit: privateSlotLimit },
            });
        }

        // Visibility toggle.
        const visibility = path.match(/\/api\/v1\/recipes\/([^/]+)\/visibility$/);

        if (visibility && method === 'PATCH') {
            const id = visibility[1] as string;
            const current = store.get(id);

            if (!current) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            // A free cook with every slot used is refused a move TO private of a PUBLISHED recipe; a recipe already private
            // and published holds its slot, and a draft holds none (ADR-0073 section 12).
            if (
                body()['visibility'] === 'private' &&
                current.visibility !== 'private' &&
                current.status === 'published' &&
                tier === 'free' &&
                privateSlotsUsed() >= privateSlotLimit
            ) {
                return route.fulfill({ status: 403, json: privateSlotsFullBody(privateSlotsUsed(), privateSlotLimit) });
            }

            const statement = body()['statement'];

            // ADR-0095: a recipe that owes a statement is refused Public until the write carries one.
            if (body()['visibility'] === 'public' && statement === undefined && statementOwedFor.has(id)) {
                return route.fulfill({
                    status: 400,
                    json: {
                        code: 'INVALID_VISIBILITY',
                        message: 'Say where this recipe is from.',
                        details: { reason: 'STATEMENT_REQUIRED' },
                    },
                });
            }

            const updated = {
                ...current,
                ...sourceOfStatement(statement),
                ...statementKindOf(statement),
                // Answered: the service stops owing one.
                publicNeedsStatement: false,
                visibility: (body()['visibility'] as RecipeVisibility) ?? current.visibility,
            };
            store.set(id, updated);

            return route.fulfill({ json: updated });
        }

        // Rating (FR-013): PUT upsert / DELETE remove. Matched BEFORE the single-recipe route so the longer
        // path wins. Models the service's guards faithfully so the UI's own-recipe gate + honest error copy
        // are exercised against the REAL response codes:
        //   - a recipe the viewer cannot READ (private, not theirs) → 404, indistinguishable from missing (Sc9);
        //   - the viewer's OWN recipe → 403 (Sc8) — the owner already knows it exists, so this may be explicit;
        //   - otherwise PUT returns 200 with the recomputed detail (Sc6/Sc7), DELETE returns 204 (Sc10).
        const ratingPath = path.match(/\/api\/v1\/recipes\/([^/]+)\/rating$/);

        if (ratingPath && (method === 'PUT' || method === 'DELETE')) {
            const id = ratingPath[1] as string;
            const current = store.get(id);
            const canRead = current !== undefined && (current.visibility === 'public' || current.ownerId === viewerId);

            if (!canRead) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            if (current.ownerId === viewerId) {
                return route.fulfill({
                    status: 403,
                    json: { code: 'FORBIDDEN', message: 'Cannot rate your own recipe' },
                });
            }

            if (method === 'PUT') {
                const stars = body()['stars'];

                if (typeof stars !== 'number' || !Number.isInteger(stars) || stars < 1 || stars > 5) {
                    return route.fulfill({
                        status: 400,
                        json: { code: 'VALIDATION_ERROR', message: 'stars must be 1–5' },
                    });
                }

                viewerRatings.set(id, stars);
                applyRating(id);

                // The service returns the same DETAIL read `GET` does (`ratings.service.setRating` →
                // `recipesService.getById`), so the response carries the viewer's own `viewerRating` too — the
                // field the rating control pre-selects its stars and its "Remove my rating" affordance from.
                return route.fulfill({ json: toRecipeDetailResponse(store.get(id) ?? current) });
            }

            // DELETE — idempotent: removing a rating that is not present still succeeds (Sc10).
            viewerRatings.delete(id);
            applyRating(id);

            return route.fulfill({ status: 204, body: '' });
        }

        // Single recipe: get / update / delete.
        const single = path.match(/\/api\/v1\/recipes\/([^/]+)$/);

        if (single) {
            const id = single[1] as string;
            const current = store.get(id);

            if (method === 'GET') {
                return current
                    ? route.fulfill({ json: toRecipeDetailResponse(current) })
                    : route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            if (method === 'PATCH') {
                if (!current) {
                    return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
                }

                const input = body();
                const expectedVersion = input['expectedVersion'];
                const conflictingVersion =
                    typeof expectedVersion === 'number' ? expectedVersion : current.currentVersion;

                // One-shot ENRICHED conflict (W7 Task 7): another device saved first, reported with the full
                // W8-a.5 `server`/`base` wire shape the rebuilt conflict resolver reads — see
                // `EnrichedConflictSeed`'s own JSDoc.
                const enrichedSeed = pendingEnrichedConflicts.get(id);

                if (enrichedSeed) {
                    pendingEnrichedConflicts.delete(id);

                    const serverDetail: RecipeDetail = {
                        ...current,
                        ...enrichedSeed.serverChanges,
                        currentVersion: current.currentVersion + (enrichedSeed.versionsAhead ?? 1),
                    };
                    // The other device's write already landed — the store reflects it from here on, exactly
                    // as the real service already committed it by the time this 409 is observed.
                    store.set(id, serverDetail);

                    return route.fulfill({
                        status: 409,
                        json: versionConflictBody(serverDetail, conflictingVersion, current),
                    });
                }

                // Optimistic-concurrency check: a stale `expectedVersion` loses the race (FR-007c).
                if (typeof expectedVersion === 'number' && expectedVersion !== current.currentVersion) {
                    return route.fulfill({
                        status: 409,
                        json: versionConflictBody(current, expectedVersion),
                    });
                }

                // PUBLISHING a private draft takes a slot (ADR-0073 sections 3 and 12): refused when a free cook has none.
                if (
                    input['status'] === 'published' &&
                    current.status === 'draft' &&
                    current.visibility === 'private' &&
                    tier === 'free' &&
                    privateSlotsUsed() >= privateSlotLimit
                ) {
                    return route.fulfill({
                        status: 403,
                        json: privateSlotsFullBody(privateSlotsUsed(), privateSlotLimit),
                    });
                }

                const updated = applyUpdate(current, input, resolveBinding);
                store.set(id, updated);

                return route.fulfill({ json: updated });
            }

            if (method === 'DELETE') {
                store.delete(id);

                return route.fulfill({ status: 204, body: '' });
            }
        }

        // The DEFERRED calorie batch (`POST /api/v1/recipes/nutrition-batch`, ADR-0021). It answers from the
        // SAME in-memory store the list/detail reads come from, and — deliberately — it OMITS any recipe the
        // store does not hold, because omission is how the real contract expresses "not for you". A mock that
        // answered for every id asked would make the omitted-recipe path (the one that renders blank) untestable
        // from the outside, which is exactly the class of gap the store exists to prevent.
        if (path.endsWith('/api/v1/recipes/nutrition-batch') && method === 'POST') {
            const requested = body()['recipeIds'];
            const ids = Array.isArray(requested) ? requested.filter((id): id is string => typeof id === 'string') : [];
            const nutrition: Record<string, unknown> = {};

            for (const id of ids) {
                const recipe = store.get(id);

                if (recipe === undefined) {
                    continue;
                }

                const calories = recipe.nutrition?.calories;
                nutrition[id] =
                    calories === undefined
                        ? { state: 'unaccounted', reason: 'no_nutrient_data' }
                        : {
                              state: 'known',
                              caloriesPerServing: calories,
                              proteinG: recipe.nutrition?.proteinG,
                              carbsG: recipe.nutrition?.carbsG,
                              fatG: recipe.nutrition?.fatG,
                              isComplete: recipe.nutrition?.isComplete ?? true,
                              freshness: 'fresh',
                          };
            }

            return route.fulfill({ json: { nutrition } });
        }

        // Recipes: list + create.
        if (path.endsWith('/api/v1/recipes')) {
            if (method === 'GET') {
                return route.fulfill({ json: paginate([...store.values()].map(toRecipeListRow)) });
            }

            if (method === 'POST') {
                const input = body();

                // A private DRAFT takes no slot (ADR-0073 section 12); only a PUBLISHED private recipe does.
                if (
                    input['visibility'] === 'private' &&
                    (input['status'] ?? 'published') === 'published' &&
                    tier === 'free' &&
                    privateSlotsUsed() >= privateSlotLimit
                ) {
                    return route.fulfill({
                        status: 403,
                        json: privateSlotsFullBody(privateSlotsUsed(), privateSlotLimit),
                    });
                }

                const created = makeRecipeDetail({
                    // The visibility the caller asked for, as the service persists it (the default fixture is public).
                    ...(input['visibility'] === 'private' || input['visibility'] === 'public'
                        ? { visibility: input['visibility'] as RecipeVisibility }
                        : {}),
                    id: `ec200000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`,
                    ownerId: viewerId,
                    title: typeof input['title'] === 'string' ? input['title'] : 'New Recipe',
                    servings: typeof input['servings'] === 'number' ? input['servings'] : 4,
                    // The AUTHORED content, not a canned fixture: the service persists what was posted, so the
                    // created recipe's read projection must carry the caller's own ingredient + step sets (each
                    // line's `isUserEntered` resolved through the catalog, as the service resolves it). A mock
                    // that fell back to the fixture's food-backed "Salt" would silently erase a freeform line —
                    // and with it every downstream projection gated on one (REQ-034's disclosure notice).
                    ...(Array.isArray(input['ingredients'])
                        ? {
                              ingredients: toIngredientProjection(
                                  input['ingredients'] as Record<string, unknown>[],
                                  resolveBinding,
                              ),
                          }
                        : {}),
                    ...(Array.isArray(input['steps'])
                        ? { steps: toStepProjection(input['steps'] as Record<string, unknown>[]) }
                        : {}),
                    // Carry a stated difficulty (FR-001b); create has no clear sentinel, so absence = not stated.
                    ...(typeof input['difficulty'] === 'string'
                        ? { difficulty: input['difficulty'] as RecipeDifficulty }
                        : {}),
                    // Draft/publish: the editor's create always sends an explicit `status` (a checkpoint's create
                    // → 'draft', a Publish of a recipe not yet stored → 'published') — carry it so a spec can assert the
                    // created recipe's persisted status (e.g. the "Draft" card badge appearing in the list).
                    ...(typeof input['status'] === 'string' ? { status: input['status'] as RecipeStatus } : {}),
                    // ADR-0089: a pasted web link, as the service persists it.
                    ...sourceOfStatement(input['statement']),
                    ...statementKindOf(input['statement']),
                });
                store.set(created.id, created);

                return route.fulfill({ status: 201, json: created });
            }
        }

        // ─── Collections (T109) ─────────────────────────────────────────────────────────────────
        // Membership: remove a recipe from a collection (204). Matched BEFORE the collection routes so
        // the longer path wins.
        const member = path.match(/\/api\/v1\/collections\/([^/]+)\/recipes\/([^/]+)$/);

        if (member && method === 'DELETE') {
            const current = collections.get(member[1] as string);

            if (!current) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            collections.set(current.id, {
                ...current,
                recipeIds: current.recipeIds.filter((recipeId) => recipeId !== member[2]),
            });

            return route.fulfill({ status: 204, body: '' });
        }

        // Membership: add a recipe to a collection (201 with the join record).
        const members = path.match(/\/api\/v1\/collections\/([^/]+)\/recipes$/);

        if (members && method === 'POST') {
            const current = collections.get(members[1] as string);
            const recipeId = body()['recipeId'];

            if (!current || typeof recipeId !== 'string' || !store.has(recipeId)) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            if (!current.recipeIds.includes(recipeId)) {
                collections.set(current.id, { ...current, recipeIds: [...current.recipeIds, recipeId] });
            }

            const membership: CollectionRecipeMembership = {
                collectionId: current.id,
                recipeId,
                addedVia: 'manual',
                createdAt: ISO,
            };

            return route.fulfill({ status: 201, json: membership });
        }

        // Clone (FR-011): a new PRIVATE collection owned by the viewer, seeded from the source's current
        // (viewer-visible) members as `clone_seed`, with source attribution FROZEN at clone time (W5 Task 2)
        // — matched BEFORE the single-collection route so the longer path wins.
        const cloneCollectionPath = path.match(/\/api\/v1\/collections\/([^/]+)\/clone$/);

        if (cloneCollectionPath && method === 'POST') {
            const sourceId = cloneCollectionPath[1] as string;
            const source = collections.get(sourceId);

            // 404 (not 403) for someone else's private collection — a private collection's existence is
            // never revealed (mirrors the service's `cloneCollection` guard).
            if (!source || (source.visibility !== 'public' && source.ownerId !== viewerId)) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            const overrides = body();
            const clonedId = `col_clone_${nextCollectionId++}`;
            const seededAddedVia: Record<string, CollectionRecipeAddedVia> = {};

            for (const recipeId of source.recipeIds) {
                seededAddedVia[recipeId] = 'clone_seed';
            }

            const clone: MockCollection = {
                id: clonedId,
                ownerId: viewerId,
                name: typeof overrides['name'] === 'string' ? overrides['name'] : source.name,
                ...(typeof overrides['description'] === 'string'
                    ? { description: overrides['description'] }
                    : source.description !== undefined
                      ? { description: source.description }
                      : {}),
                // A clone takes the cloner's tier default regardless of the source's visibility: private for a premium
                // cook (publishing is their own, separate decision, FR-010), public for a free-tier one (owner 2026-10-13).
                visibility: tier === 'free' ? 'public' : 'private',
                recipeIds: [...source.recipeIds],
                memberAddedVia: seededAddedVia,
                sourceCollectionId: sourceId,
                ...(authorHandles[source.ownerId] !== undefined
                    ? { sourceOwnerDisplayName: authorHandles[source.ownerId] }
                    : {}),
                sourceCollectionName: source.name,
                createdAt: ISO,
                updatedAt: ISO,
            };
            collections.set(clonedId, clone);

            return route.fulfill({ status: 201, json: toCollectionResponse(clone) });
        }

        // PREVIEW a pull without mutating (W5 Task 5 / decision 7) — 200 with the `{ added, removed,
        // unchanged }` diff, echoed back on commit as the drift baseline. Matched BEFORE the commit route
        // (`/pull-from-source$`) so the longer, more specific path wins.
        const previewPullPath = path.match(/\/api\/v1\/collections\/([^/]+)\/pull-from-source\/preview$/);

        if (previewPullPath && method === 'POST') {
            const id = previewPullPath[1] as string;
            const collection = collections.get(id);

            if (!collection) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            const source = collection.sourceCollectionId ? collections.get(collection.sourceCollectionId) : undefined;

            if (!source) {
                return route.fulfill({
                    status: 400,
                    json: { code: 'COLLECTION_NOT_CLONED', message: 'Collection has no source to pull from' },
                });
            }

            const sourceVisible = source.recipeIds.filter((recipeId) => {
                const recipe = store.get(recipeId);

                return (
                    recipe !== undefined &&
                    recipe.deletedAt === undefined &&
                    (recipe.visibility === 'public' || recipe.ownerId === viewerId)
                );
            });

            return route.fulfill({ json: computePullDiff(sourceVisible, collection.recipeIds) });
        }

        // Pull new recipes from a clone's source (FR-011 / W5 Task 5). A caller-echoed `previewedDiff` that
        // disagrees with the freshly-computed live diff is rejected with `409 PULL_DRIFT` + the fresh diff
        // (decision 7 — never silently apply a different set than the caller confirmed). Otherwise, the
        // `added` set is appended as `'pull'`-provenance members and `lastPulledAt` is stamped — even when
        // `added` is empty, "last pulled" means the user synced, not "something changed" (W5 Task 3).
        const commitPullPath = path.match(/\/api\/v1\/collections\/([^/]+)\/pull-from-source$/);

        if (commitPullPath && method === 'POST') {
            const id = commitPullPath[1] as string;
            const collection = collections.get(id);

            if (!collection) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            const source = collection.sourceCollectionId ? collections.get(collection.sourceCollectionId) : undefined;

            if (!source) {
                return route.fulfill({
                    status: 400,
                    json: { code: 'COLLECTION_NOT_CLONED', message: 'Collection has no source to pull from' },
                });
            }

            const sourceVisible = source.recipeIds.filter((recipeId) => {
                const recipe = store.get(recipeId);

                return (
                    recipe !== undefined &&
                    recipe.deletedAt === undefined &&
                    (recipe.visibility === 'public' || recipe.ownerId === viewerId)
                );
            });
            const diff = computePullDiff(sourceVisible, collection.recipeIds);
            const previewedDiff = body()['previewedDiff'] as PullDiff | undefined;

            if (previewedDiff !== undefined && !pullDiffsAgree(previewedDiff, diff)) {
                return route.fulfill({
                    status: 409,
                    json: {
                        code: 'PULL_DRIFT',
                        message: 'The source collection changed since you last checked.',
                        details: { diff },
                    },
                });
            }

            const nextMemberAddedVia: Record<string, CollectionRecipeAddedVia> = { ...collection.memberAddedVia };

            for (const addedId of diff.added) {
                nextMemberAddedVia[addedId] = 'pull';
            }

            const updated: MockCollection = {
                ...collection,
                recipeIds: [...collection.recipeIds, ...diff.added],
                memberAddedVia: nextMemberAddedVia,
                lastPulledAt: PULLED_ISO,
            };
            collections.set(id, updated);

            const result: PullFromSourceResponse = {
                collection: toCollectionResponse(updated),
                addedRecipeIds: [...diff.added],
            };

            return route.fulfill({ json: result });
        }

        // Single collection: get (with members) / update / delete.
        const singleCollection = path.match(/\/api\/v1\/collections\/([^/]+)$/);

        if (singleCollection) {
            const id = singleCollection[1] as string;
            const current = collections.get(id);

            if (!current) {
                return route.fulfill({ status: 404, json: NOT_FOUND_BODY });
            }

            if (method === 'GET') {
                return route.fulfill({ json: toCollectionWithRecipes(current, store) });
            }

            if (method === 'PATCH') {
                const input = body();
                const updated: MockCollection = {
                    ...current,
                    ...(typeof input['name'] === 'string' ? { name: input['name'] } : {}),
                    ...(typeof input['description'] === 'string' ? { description: input['description'] } : {}),
                    ...(typeof input['visibility'] === 'string'
                        ? { visibility: input['visibility'] as RecipeVisibility }
                        : {}),
                };
                collections.set(id, updated);

                return route.fulfill({ json: toCollectionResponse(updated) });
            }

            if (method === 'DELETE') {
                // No cascade (FR-012): the collection goes, its recipes stay in the recipe store.
                collections.delete(id);

                return route.fulfill({ status: 204, body: '' });
            }
        }

        // Collections: list (the caller's own, REALLY paginated — W5/C7 "Load more") + create.
        if (path.endsWith('/api/v1/collections')) {
            if (method === 'GET') {
                const owned = [...collections.values()].filter((collection) => collection.ownerId === viewerId);
                const requestedPage = Number(url.searchParams.get('page') ?? '1');
                const page = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
                const start = (page - 1) * collectionsPageSize;
                const rows = owned.slice(start, start + collectionsPageSize);
                const response: PaginatedResponse<CollectionResponse> = {
                    // The list read also carries the covers of each collection's first members (W-11; the contract
                    // REQUIRES the field, so a list element without it is refused by the client's parse).
                    data: rows.map((row) => ({ ...toCollectionResponse(row), coverPhotoUrls: [] })),
                    total: owned.length,
                    page,
                    pageSize: collectionsPageSize,
                    hasMore: start + rows.length < owned.length,
                };

                return route.fulfill({ json: response });
            }

            if (method === 'POST') {
                const input = body();
                const created = makeCollection({
                    id: `col_new_${nextCollectionId++}`,
                    ownerId: viewerId,
                    name: typeof input['name'] === 'string' ? input['name'] : 'New Collection',
                    ...(typeof input['description'] === 'string' ? { description: input['description'] } : {}),
                    // The contract defaults an unspecified collection visibility by tier (owner 2026-10-13): `private`
                    // for a premium cook (FR-010), `public` for a free-tier one.
                    visibility:
                        typeof input['visibility'] === 'string'
                            ? (input['visibility'] as RecipeVisibility)
                            : tier === 'free'
                              ? 'public'
                              : 'private',
                });
                collections.set(created.id, created);

                return route.fulfill({ status: 201, json: toCollectionResponse(created) });
            }
        }

        // ─── Search (T110 / FR-006 search + filter) ───────────────────────────────────────────────
        if (path.endsWith('/api/v1/search/recipes')) {
            const term = (url.searchParams.get('query') ?? '').trim().toLowerCase();
            const dietaryFlags = url.searchParams.getAll('dietaryFlags');
            const tags = url.searchParams.getAll('tags');
            const maxTotalTimeRaw = url.searchParams.get('maxTotalTime');
            const maxTotalTime = maxTotalTimeRaw === null ? undefined : Number(maxTotalTimeRaw);
            const maxCookTimeRaw = url.searchParams.get('maxCookTime');
            const maxCookTime = maxCookTimeRaw === null ? undefined : Number(maxCookTimeRaw);
            // FR-006 gap #3 — the food filter (plan 002 R45). Read server-side off the STORED
            // `RecipeDetail.ingredients` (present on `store`, stripped by `toRecipeMetadata` below) — the real search
            // DAL matches the same way, on the root food each line is bound to.
            const foodIds = url.searchParams.getAll('foodIds');
            // Scope to what the caller may see (public + their own) and drop tombstones, as the DAL does.
            const visible = [...store.values()].filter(
                (recipe) =>
                    recipe.deletedAt === undefined && (recipe.visibility === 'public' || recipe.ownerId === viewerId),
            );
            // The keyword narrowing is a case-insensitive substring over the title — a deliberate
            // simplification of the service's Postgres full-text ranking. It is enough to make the specs REAL:
            // the term must actually reach the API for the result set to change, so a UI that drops it fails
            // here. An absent/empty term matches every visible recipe (browse mode), as the service does.
            const termMatched = visible.filter((recipe) => recipe.title.toLowerCase().includes(term));
            // Facets reflect the QUERY (keyword + visibility), independent of the facet selections — exactly
            // as a faceted search's aggregation does — so a selected chip's count stays available.
            const facets = toSearchFacets(termMatched.map(toRecipeMetadata));
            // Filters narrow the results (OR within a dimension, AND across them; the time bound is inclusive),
            // mirroring the search DAL's WHERE. Each is enforced server-side so a UI that dropped a filter
            // param would keep rendering the non-matching recipe and fail the spec.
            const filtered = termMatched.filter((recipe) => {
                const dietaryOk =
                    dietaryFlags.length === 0 || dietaryFlags.some((f) => recipe.dietaryFlags.includes(f));
                const tagsOk = tags.length === 0 || tags.some((t) => recipe.tags.includes(t));
                const timeOk =
                    maxTotalTime === undefined || Number.isNaN(maxTotalTime) || recipe.totalTimeMinutes <= maxTotalTime;
                const cookTimeOk =
                    maxCookTime === undefined || Number.isNaN(maxCookTime) || recipe.cookTimeMinutes <= maxCookTime;
                const ingredientOk =
                    foodIds.length === 0 ||
                    recipe.ingredients.some(
                        (ingredient) => ingredient.foodId !== undefined && foodIds.includes(ingredient.foodId),
                    );

                return dietaryOk && tagsOk && timeOk && cookTimeOk && ingredientOk;
            });
            const metadata = filtered.map(toRecipeMetadata);
            const response: RecipeSearchResponse = {
                // `rank` is a relevance score, present only for a text query — omitted in browse mode.
                results: metadata.map((recipe) => (term.length === 0 ? { recipe } : { recipe, rank: 1 })),
                facets,
                total: metadata.length,
                page: 1,
                pageSize: 20,
                hasMore: false,
            };

            return route.fulfill({ json: response });
        }

        // ── Parse jobs (plan U9) ───────────────────────────────────────────────────────────────────
        //
        // Matched BEFORE the pass-through, and the ORDER within this block states the specificity: the two
        // sub-resources (`/retry`, `/lines/{i}`) are tested ahead of the bare `/{id}` read.
        if (path.includes('/api/v1/recipe-parse-jobs')) {
            const matchesMatch = /\/api\/v1\/recipe-parse-jobs\/([^/]+)\/matches$/.exec(path);
            const retryMatch = /\/api\/v1\/recipe-parse-jobs\/([^/]+)\/retry$/.exec(path);
            const lineMatch = /\/api\/v1\/recipe-parse-jobs\/([^/]+)\/lines\/(\d+)$/.exec(path);
            const detailMatch = /\/api\/v1\/recipe-parse-jobs\/([^/]+)$/.exec(path);

            if (method === 'POST' && path.endsWith('/api/v1/recipe-parse-jobs')) {
                const text = z
                    .string()
                    .default('')
                    .parse((body() as { text?: unknown }).text);
                const id = `00000000-0000-4000-8000-${String(nextParseJobId).padStart(12, '0')}`;
                nextParseJobId += 1;
                const job: ParseJobResponse = {
                    id,
                    status: 'running',
                    createdAt: new Date().toISOString(),
                    expiresAt: parseJobScript.expiresAt ?? new Date(Date.now() + 86_400_000).toISOString(),
                    lines: text
                        .split(/\r?\n/)
                        .map((line) => line.trim())
                        .filter((line) => line !== '')
                        .map((sourceLine, lineIndex) => ({
                            lineIndex,
                            sourceLine,
                            status: 'pending',
                            proposal: null,
                            progress: { phase: 'queued' },
                        })),
                };
                parseJobs.set(id, job);
                parseJobPollsLeft.set(id, parseJobScript.pollsBeforeSettled ?? 1);

                return route.fulfill({ status: 202, json: job });
            }

            // ADR-0071: the service matches the job's parsed foods as the caller and answers the job with the matches.
            if (method === 'POST' && matchesMatch) {
                const job = parseJobs.get(matchesMatch[1] as string);

                if (job === undefined) {
                    return route.fulfill({ status: 404, json: { code: 'PARSE_JOB_NOT_FOUND', message: 'gone' } });
                }

                if (!matchedJobReads.has(job.id)) {
                    matchedJobReads.set(job.id, 0);
                }

                return route.fulfill({ status: 202, json: withMatches(job, matchedJobReads.get(job.id) ?? 0) });
            }

            if (method === 'POST' && retryMatch) {
                const job = parseJobs.get(retryMatch[1] as string);

                if (job === undefined) {
                    return route.fulfill({ status: 404, json: { code: 'PARSE_JOB_NOT_FOUND', message: 'gone' } });
                }

                if (job.status === 'expired') {
                    return route.fulfill({ status: 409, json: { code: 'PARSE_JOB_EXPIRED', message: 'expired' } });
                }

                // A retry re-opens the work: the retryable lines go back to pending and the job to running,
                // exactly as `ParseJobsService.retry` does, and the poll budget restarts with it.
                const reopened: ParseJobResponse = {
                    ...job,
                    status: 'running',
                    lines: job.lines.map((line) =>
                        line.status === 'failed_retryable'
                            ? { ...line, status: 'pending', progress: { phase: 'queued' } }
                            : line,
                    ),
                };
                parseJobs.set(job.id, reopened);
                parseJobPollsLeft.set(job.id, parseJobScript.pollsBeforeSettled ?? 1);

                return route.fulfill({ status: 202, json: reopened });
            }

            if (method === 'PATCH' && lineMatch) {
                const job = parseJobs.get(lineMatch[1] as string);
                const lineIndex = Number(lineMatch[2]);

                if (job === undefined) {
                    return route.fulfill({ status: 404, json: { code: 'PARSE_JOB_NOT_FOUND', message: 'gone' } });
                }

                if (job.status === 'expired') {
                    return route.fulfill({ status: 409, json: { code: 'PARSE_JOB_EXPIRED', message: 'expired' } });
                }

                const sourceLine = z
                    .string()
                    .default('')
                    .parse((body() as { sourceLine?: unknown }).sourceLine)
                    .trim();
                const edited: ParseJobResponse = {
                    ...job,
                    status: 'running',
                    lines: job.lines.map((line) =>
                        line.lineIndex === lineIndex
                            ? { ...line, sourceLine, status: 'pending', proposal: null, progress: { phase: 'queued' } }
                            : line,
                    ),
                };
                parseJobs.set(job.id, edited);
                parseJobPollsLeft.set(job.id, parseJobScript.pollsBeforeSettled ?? 1);

                return route.fulfill({ status: 202, json: edited });
            }

            if (method === 'GET' && detailMatch) {
                const job = parseJobs.get(detailMatch[1] as string);

                if (job === undefined) {
                    return route.fulfill({ status: 404, json: { code: 'PARSE_JOB_NOT_FOUND', message: 'gone' } });
                }

                // ⛔ A job that has already settled is served AS IS. Without this, a second `GET` on a
                // settled job would re-enter `settleParseJob` and — the script now being spent — resurrect
                // an `expired` job as `complete`. Polling stops on a terminal state so this is rare, but a
                // reload issues a fresh read, and a mock that quietly un-expires a job would make the one
                // assertion the URL-addressed route exists for unfalsifiable.
                if (job.status !== 'running') {
                    const reads = matchedJobReads.get(job.id);

                    if (reads === undefined) {
                        return route.fulfill({ json: job });
                    }

                    // Matched: each read after the call is one step nearer a `then` (the review finishing).
                    matchedJobReads.set(job.id, reads + 1);

                    return route.fulfill({ json: withMatches(job, reads + 1) });
                }

                const left = parseJobPollsLeft.get(job.id) ?? 0;

                if (left > 0) {
                    parseJobPollsLeft.set(job.id, left - 1);
                    const phase = parseJobScript.pendingPhase ?? 'queued';

                    return route.fulfill({
                        json: {
                            ...job,
                            lines: job.lines.map((line) =>
                                line.status === 'pending' ? { ...line, progress: { phase } } : line,
                            ),
                        },
                    });
                }

                const settled = settleParseJob(job);
                parseJobs.set(job.id, settled);

                return route.fulfill({ json: settled });
            }
        }

        // Pass everything else through untouched. Only the recipe/identity endpoints matched above are
        // mocked; the rest reach the real network.
        //
        // Clerk's Frontend API (`/v1/client`, `/v1/environment`, token minting) is no longer a hazard here:
        // the glob is `**/api/v1/**`, and Clerk serves its routes at the bare `/v1/*`, so those requests
        // never enter this handler at all. Before the platform moved to the `/api/{version}/` prefix the
        // glob was `**/v1/**`, which DID capture Clerk — and 404-ing those would break `getToken()` and hang
        // every recipe request awaiting a token. If you ever widen this glob back toward `**/v1/**`, restore
        // that pass-through reasoning with it.
        return route.continue();
    });

    // The direct-to-S3 PUT the hook sends to the presigned `uploadUrl` above — a distinct origin, so it
    // needs its own route (the `/api/v1/**` glob above only matches the recipe-service's own origin/path).
    await page.route(`${MOCK_S3_ORIGIN}/**`, (route) => route.fulfill({ status: 200, body: '' }));

    return store;
}
