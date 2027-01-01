/**
 * T082 — backend fixture factories for the recipe service's unit + integration tests.
 *
 * `make*` factories accept a `Partial<T>` of overrides and return a fully-populated value, so a test
 * only states the fields it cares about (per CODING_STANDARDS fixture-factory convention). Two shapes
 * are provided: the persistence rows (`makeRecipeRow` / `makeVersionRow` — what the DAL returns) and
 * the shared domain `Recipe` (`makeRecipe` — the wire/domain contract from `@kitchensink/recipe-core`).
 */
import {
    PUBLIC_CONFIRM_WORDINGS,
    recipePhotoLargeKey,
    recipePhotoThumbnailKey,
    type Recipe,
} from '@kitchensink/recipe-core';
import {
    ORIGIN_STORED_SOURCE,
    decodeOrigin,
    readSourceOf,
    encodeOrigin,
    type OriginSource,
} from '@kitchensink/recipe-core/recipe-state';

import type {
    IngredientRow,
    RecipePhotoRow,
    RecipeRow,
    RecipeStepRow,
    RecipeVersionRow,
} from '../database/schema/index.js';
import type { ContentReadings } from '../publicRead/domain/openToWebInputs.js';

/**
 * The confirmation a COOK'S SCREEN sends when it showed the Public line: the wording and the locale it was shown in. For a suite
 * that stands in for a cook with a real (dev-bypass) principal. A seed or a script that runs as a test principal sends
 * `PUBLIC_CONFIRMATION_FOR_API_WRITERS` instead, which records nothing: a real principal that sends that is refused.
 */
export const PUBLIC_CONFIRMATION_AS_SHOWN = { version: PUBLIC_CONFIRM_WORDINGS[0], locale: 'en' } as const;

/** Stable base timestamps so equality assertions are deterministic. */
const BASE_DATE = new Date('2026-01-01T00:00:00.000Z');

const STATED_KIND_OF_LABEL = {
    imported_physical: ORIGIN_STORED_SOURCE.ORIGIN_BOOK.sourceKind,
    imported_paid: ORIGIN_STORED_SOURCE.ORIGIN_PAID_SITE.sourceKind,
} as const;

/**
 * The source triple a row's overrides name, over the unstated default, completed the way the database requires: a book or a
 * paid site states its kind (`recipes_imported_states_its_source`), and a kind comes with the `source` statement (0087 pairing).
 */
function triplePatchOf(overrides: Partial<RecipeRow>): OriginSource {
    const sourceType = overrides.sourceType ?? 'user_created';
    const sourceKind =
        overrides.sourceKind ??
        (sourceType === 'imported_physical' || sourceType === 'imported_paid'
            ? STATED_KIND_OF_LABEL[sourceType]
            : null);

    return {
        sourceType,
        sourceKind,
        statementKind: overrides.statementKind ?? (sourceKind === null ? null : 'source'),
    };
}

/**
 * The row with the origin its triple is stored as: what the real data layer does when a write replaces the source. An
 * in-memory data-layer double that merges a provenance patch into a row calls this after the merge.
 */
export function withOriginOfTriple(row: RecipeRow): RecipeRow {
    return { ...row, origin: encodeOrigin(triplePatchOf(row)) };
}

/**
 * A persisted `recipes` row (as Drizzle selects it — `Date` timestamps, nullable optionals).
 * Owner defaults to a fixed app-user ULID; override `ownerId` to exercise ownership paths.
 */
export function makeRecipeRow(overrides: Partial<RecipeRow> = {}): RecipeRow {
    const status = overrides.status ?? 'published';
    // The stored origin is the row's one source column. A test that names only the deprecated triple still gets the origin that
    // triple is stored as, so the two sides cannot disagree unless a test sets both on purpose.
    const origin = overrides.origin ?? encodeOrigin(triplePatchOf(overrides));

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
        // The deprecated triple follows `origin` so a row's two sides cannot disagree; a test that wants to catch a reader of
        // the triple overrides one side.
        ...readSourceOf(decodeOrigin(origin)),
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
        authorErased: false,
        sourceRecordId: null,
        sourcePageKey: null,
        publicCredit: null,
        engineVersion: null,
        publicAttempts: 0,
        giverName: null,
        wordingHold: false,
        mediaKey: '7b0f6f0e-2a5a-4c1d-9b6e-1f2a3b4c5d6e',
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
 * A persisted `recipe_photos` row (as Drizzle selects it), with both copies, as an upload saves it. There is no
 * processing state.
 * `sizeBytes` is nullable in the schema; the factory populates it so equality assertions are deterministic.
 */
export function makeRecipePhotoRow(overrides: Partial<RecipePhotoRow> = {}): RecipePhotoRow {
    const s3Key =
        overrides.s3Key ?? 'recipes/01J000000000000000000FREE0/00000000-0000-4000-8000-00000000a001/photos/photo-1';

    return {
        id: '00000000-0000-4000-8000-00000000d001',
        recipeId: '00000000-0000-4000-8000-00000000a001',
        s3Key,
        thumbnailKey: recipePhotoThumbnailKey(s3Key),
        largeKey: recipePhotoLargeKey(s3Key),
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

/** Readings that leave the recipe row alone to decide whether it is open. */
export const OPEN_CONTENT_READINGS: ContentReadings = {
    hold: 'open',
    rightsLabel: 'open',
    licence: 'open',
    restriction: 'none',
};
