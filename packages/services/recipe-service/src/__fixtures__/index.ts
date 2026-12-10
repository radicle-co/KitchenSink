/**
 * T082 — backend fixture factories for the recipe service's unit + integration tests.
 *
 * `make*` factories accept a `Partial<T>` of overrides and return a fully-populated value, so a test
 * only states the fields it cares about (per CODING_STANDARDS fixture-factory convention). Two shapes
 * are provided: the persistence rows (`makeRecipeRow` / `makeVersionRow` — what the DAL returns) and
 * the shared domain `Recipe` (`makeRecipe` — the wire/domain contract from `@kitchensink/recipe-core`).
 */
import { PUBLIC_CONFIRM_WORDINGS, type Recipe } from '@kitchensink/recipe-core';
import { decodeOrigin, type OriginSource } from '@kitchensink/recipe-core/recipe-state';

import type {
    IngredientRow,
    RecipePhotoRow,
    RecipeRow,
    RecipeStepRow,
    RecipeVersionRow,
} from '../database/schema/index.js';

/**
 * The confirmation a COOK'S SCREEN sends when it showed the Public line: the wording and the locale it was shown in. For a suite
 * that stands in for a cook with a real (dev-bypass) principal. A seed or a script that runs as a test principal sends
 * `PUBLIC_CONFIRMATION_FOR_API_WRITERS` instead, which records nothing: a real principal that sends that is refused.
 */
export const PUBLIC_CONFIRMATION_AS_SHOWN = { version: PUBLIC_CONFIRM_WORDINGS[0], locale: 'en' } as const;

/** Stable base timestamps so equality assertions are deterministic. */
const BASE_DATE = new Date('2026-01-01T00:00:00.000Z');

/**
 * The deprecated triple a stored origin implies (ADR-0104), so a fixture's two sides cannot disagree. A reader that
 * reads the triple instead of `origin` still gets a test row that looks right; a test that wants to catch it overrides one side.
 */
export function deprecatedTripleOf(origin: string): OriginSource {
    return decodeOrigin(origin);
}

/**
 * A persisted `recipes` row (as Drizzle selects it — `Date` timestamps, nullable optionals).
 * Owner defaults to a fixed app-user ULID; override `ownerId` to exercise ownership paths.
 */
export function makeRecipeRow(overrides: Partial<RecipeRow> = {}): RecipeRow {
    const status = overrides.status ?? 'published';
    const origin = overrides.origin ?? 'unstated';

    return {
        id: '00000000-0000-4000-8000-00000000a001',
        ownerId: '01J000000000000000000FREE0',
        title: 'Test Recipe',
        description: 'A recipe used in tests.',
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        totalTimeMinutes: 30,
        servings: 4,
        difficulty: null,
        mealType: null,
        averageRating: null,
        ratingCount: 0,
        visibility: 'public',
        status,
        // Coherent with `recipes_published_has_first_published_at` (ADR-0058): a published row has a first-publish
        // instant, and a draft defaults to never published. A suite wanting a re-drafted recipe overrides it.
        firstPublishedAt: status === 'published' ? BASE_DATE : null,
        sourceConfirmedAt: status === 'published' ? BASE_DATE : null,
        sourceCorrectionHold: false,
        origin,
        ...deprecatedTripleOf(origin),
        contentPastedAt: null,
        sourceUrl: null,
        sourceAttribution: null,
        clonedFromId: null,
        hasSubstantiveEdit: false,
        cuisine: 'italian',
        dietaryFlags: [],
        tags: ['dinner'],
        authorDisplayName: null,
        authorUsername: null,
        currentVersion: 1,
        ingredientNamesText: 'flour water salt',
        searchVector: null,
        deletedAt: null,
        createdAt: BASE_DATE,
        updatedAt: BASE_DATE,
        ...overrides,
    };
}

/** A persisted `recipe_steps` row. */
export function makeRecipeStepRow(overrides: Partial<RecipeStepRow> = {}): RecipeStepRow {
    return {
        id: '00000000-0000-4000-8000-00000000b001',
        recipeId: '00000000-0000-4000-8000-00000000a001',
        stepNumber: 1,
        instruction: 'Mix the ingredients.',
        timerSeconds: null,
        ...overrides,
    };
}

/**
 * A persisted `ingredients` row — THE RECIPE LINE (migration 0051). Numeric columns arrive as strings from
 * Drizzle/pg. The line carries no name and no user-entered flag: both are derived by following
 * `foodLookupId`.
 */
export function makeIngredientLineRow(overrides: Partial<IngredientRow> = {}): IngredientRow {
    return {
        id: '00000000-0000-4000-8000-00000000d001',
        recipeId: '00000000-0000-4000-8000-00000000a001',
        foodLookupId: '00000000-0000-4000-8000-0000000000ff',
        quantity: '1',
        /** `null` = "this line states one value, not two". */
        quantityHigh: null,
        unit: 'unit',
        displayText: null,
        /** `null` = "no note" (migration 0063). */
        note: null,
        /** `null` = "this line was AUTHORED, not transcribed". */
        sourceLine: null,
        sourcePhrase: null,
        /** `false` = "the owner did not supply a source line" (migration 0072); the column's own default. */
        sourceLineTranscribedByOwner: false,
        /** All three `null` = "this line's quantity and unit are what the SOURCE said". */
        statedQuantity: null,
        statedQuantityHigh: null,
        statedUnit: null,
        /** Both `null` = "this line states no preparation and belongs to no section". */
        preparation: null,
        groupLabel: null,
        /** Both `null` = "no recorded binding origin, and not bound from a bulk import" (migration 0060). */
        boundBy: null,
        importLineId: null,
        sortOrder: 0,
        userCalories: null,
        userProteinG: null,
        userCarbsG: null,
        userFatG: null,
        ...overrides,
    };
}

/** A persisted `recipe_versions` row (T013 snapshot history). */
export function makeVersionRow(overrides: Partial<RecipeVersionRow> = {}): RecipeVersionRow {
    return {
        id: '00000000-0000-4000-8000-00000000c001',
        recipeId: '00000000-0000-4000-8000-00000000a001',
        versionNumber: 1,
        snapshot: { title: 'Test Recipe' },
        baseVersion: null,
        s3Key: null,
        createdBy: '01J000000000000000000FREE0',
        changeSummary: null,
        editorDisplayName: null,
        editorUsername: null,
        createdAt: BASE_DATE,
        ...overrides,
    };
}

/** The shared domain {@link Recipe} contract (ISO date strings), for service/response-shape tests. */
export function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: '00000000-0000-4000-8000-00000000a001',
        ownerId: '01J000000000000000000FREE0',
        title: 'Test Recipe',
        // Derived, not stored (U10). The fixture states the honest default: not accounted for.
        description: 'A recipe used in tests.',
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        totalTimeMinutes: 30,
        servings: 4,
        visibility: 'public',
        status: 'published',
        sourceType: 'user_created',
        hasSubstantiveEdit: false,
        cuisine: 'italian',
        dietaryFlags: [],
        tags: ['dinner'],
        currentVersion: 1,
        ratingCount: 0,
        usesPremiumCapability: false,
        createdAt: BASE_DATE.toISOString(),
        updatedAt: BASE_DATE.toISOString(),
        ...overrides,
    };
}

/**
 * A persisted `recipe_photos` row (as Drizzle selects it). Photos carry a SINGLE stored object
 * (`s3Key`) served as-is via CloudFront — no variants, no processing state. `sizeBytes` is nullable in
 * the schema; the factory populates it so equality assertions are deterministic.
 */
export function makeRecipePhotoRow(overrides: Partial<RecipePhotoRow> = {}): RecipePhotoRow {
    return {
        id: '00000000-0000-4000-8000-00000000d001',
        recipeId: '00000000-0000-4000-8000-00000000a001',
        s3Key: 'recipes/01J000000000000000000FREE0/00000000-0000-4000-8000-00000000a001/photos/photo-1',
        thumbnailKey: null,
        contentType: 'image/jpeg',
        sizeBytes: 2048,
        sortOrder: 0,
        createdAt: BASE_DATE,
        updatedAt: BASE_DATE,
        ...overrides,
    };
}

/** Back-compat alias used by some suites — the version-row factory. */
export const makeVersion = makeVersionRow;
