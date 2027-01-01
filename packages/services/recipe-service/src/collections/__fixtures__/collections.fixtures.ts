/**
 * `make*` row fixtures for the Collections unit tests. Each accepts a `Partial` override and returns a
 * fully-populated Drizzle row (dates as real `Date`s, matching what `node-postgres` hands back), so the
 * service/DAL mapping and date→ISO conversion can be exercised without a database.
 */
import { decodeOrigin, readSourceOf } from '@kitchensink/recipe-core/recipe-state';

import type { CollectionRow, RecipeCollectionRow } from '../../database/schema/collections.js';
import type { RecipeRow } from '../../database/schema/recipes.js';

const FIXED_DATE = new Date('2026-01-01T00:00:00.000Z');

/** A `collections` row (owner `owner-1`, private, no clone provenance) with overridable fields. */
export function makeCollectionRow(overrides: Partial<CollectionRow> = {}): CollectionRow {
    return {
        id: '00000000-0000-4000-8000-0000000000c1',
        ownerId: 'owner-1',
        name: 'Weeknight Dinners',
        description: null,
        visibility: 'private',
        sourceCollectionId: null,
        lastPulledAt: null,
        sourceOwnerDisplayName: null,
        sourceCollectionName: null,
        createdAt: FIXED_DATE,
        updatedAt: FIXED_DATE,
        ...overrides,
    };
}

/** A `recipe_collections` membership row (`manual` provenance) with overridable fields. */
export function makeMembershipRow(overrides: Partial<RecipeCollectionRow> = {}): RecipeCollectionRow {
    return {
        collectionId: '00000000-0000-4000-8000-0000000000c1',
        recipeId: '00000000-0000-4000-8000-000000000001',
        addedAt: FIXED_DATE,
        addedVia: 'manual',
        ...overrides,
    };
}

/** A fully-populated active (non-tombstoned) `recipes` row with overridable fields. */
export function makeRecipeRow(overrides: Partial<RecipeRow> = {}): RecipeRow {
    const origin = overrides.origin ?? 'unstated';

    return {
        id: '00000000-0000-4000-8000-000000000001',
        ownerId: 'owner-1',
        title: 'Baseline Recipe',
        description: 'A seeded recipe.',
        prepTimeMinutes: 10,
        cookTimeMinutes: 20,
        totalTimeMinutes: 30,
        servings: 4,
        difficulty: null,
        mealType: null,
        averageRating: null,
        ratingCount: 0,
        visibility: 'public',
        status: 'published',
        firstPublishedAt: FIXED_DATE,
        sourceConfirmedAt: FIXED_DATE,
        sourceCorrectionHold: false,
        origin,
        ...readSourceOf(decodeOrigin(origin)),
        contentPastedAt: null,
        sourceUrl: null,
        sourceAttribution: null,
        clonedFromId: null,
        hasSubstantiveEdit: false,
        cuisine: null,
        dietaryFlags: [],
        tags: [],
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
        createdAt: FIXED_DATE,
        updatedAt: FIXED_DATE,
        ...overrides,
    };
}
