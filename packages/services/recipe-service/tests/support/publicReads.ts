/**
 * The five reads that decode a recipe's stored origin, booted with the data layer doubled: the cook's list, search, one
 * collection, the detail and the account export. A suite says which rows are stored.
 */
import { Origin } from '@kitchensink/recipe-core/recipe-state';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { AccountExportDal } from '../../src/account/dal/export.dal.js';
import { CollectionsDal } from '../../src/collections/dal/collections.dal.js';
import { makeFakeDrizzle } from '../../src/__testing__/makeFakeDrizzle.js';
import { makeRecipeRow } from '../../src/__fixtures__/index.js';
import type { RecipeDrizzle } from '../../src/database/client.js';
import type { RecipeRow } from '../../src/database/schema/index.js';
import { RecipeSourceEvidenceDal } from '../../src/recipes/dal/recipeSourceEvidence.dal.js';
import { SearchDal } from '../../src/search/dal/search.dal.js';
import { SEARCH_DAL } from '../../src/search/search.service.js';
import { asPrincipal } from './asPrincipal.js';
import { bearerFor, type FoodFake } from './foodFake.js';
import { bootMockedRecipeApp } from './mockedRecipeApp.js';
import { recipesDalDouble } from './recipesDalDouble.js';

const READS_COOK = '01JPUBLICREADSCOOK00000001';
export const READS_COLLECTION = '00000000-0000-4000-8000-0000000c0001';

const NOW = new Date('2026-01-01T00:00:00.000Z');

/** The id of the nth stored recipe. */
export const recipeIdOf = (n: number): string => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

/** Ten ordinary recipes, every origin of today among them. */
export function tenRecipeRows(): readonly RecipeRow[] {
    const shapes: readonly Partial<RecipeRow>[] = [
        { origin: Origin.ORIGIN_UNSTATED },
        { origin: Origin.ORIGIN_OWN },
        { origin: Origin.ORIGIN_PERSON },
        { origin: Origin.ORIGIN_PUBLIC_DOMAIN },
        { origin: Origin.ORIGIN_WEB_PAGE, visibility: 'private', sourceUrl: 'https://example.com/soup' },
        { origin: Origin.ORIGIN_BOOK, visibility: 'private', sourceAttribution: 'A book' },
        { origin: Origin.ORIGIN_PAID_SITE, visibility: 'private' },
        { origin: Origin.ORIGIN_OWN, visibility: 'private' },
        { origin: Origin.ORIGIN_PUBLIC_DOMAIN, status: 'draft' },
        { origin: Origin.ORIGIN_UNSTATED, clonedFromId: recipeIdOf(1) },
    ];

    return shapes.map((shape, index) =>
        makeRecipeRow({
            ...shape,
            id: recipeIdOf(index + 1),
            ownerId: READS_COOK,
            title: `Recipe ${String(index + 1)}`,
        }),
    );
}

/** The row as the search statement selects it: the column names, and the computed columns beside them. */
function searchRowOf(row: RecipeRow): Record<string, unknown> {
    const columns = Object.entries(row).map(([key, value]): [string, unknown] => [
        key.replace(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`),
        value,
    ]);

    return {
        ...Object.fromEntries(columns),
        author_handle: row.authorDisplayName,
        cover_photo_key: null,
        rank: 0,
        owner_held_from_readers: false,
        has_cook_source_evidence: false,
    };
}

/** The rows of one page, as the database's offset and limit cut them. Pure. */
function pageOf(rows: readonly RecipeRow[], page = 1, pageSize = 20): readonly RecipeRow[] {
    return rows.slice((page - 1) * pageSize, page * pageSize);
}

/** What a suite stores, read at each request. */
export interface StoredRecipes {
    rows: readonly RecipeRow[];
    /** The unpaged total the database would count. */
    total: number;
}

export interface PublicReads {
    readonly booted: BootedServiceApp;
    /** `GET` a path as the cook. @sideEffect One HTTP request. */
    readonly get: (path: string) => Promise<Response>;
}

/**
 * Boot the app over the stored rows.
 *
 * @sideEffect Starts an HTTP listener.
 */
export async function bootPublicReads(food: FoodFake, stored: StoredRecipes): Promise<PublicReads> {
    const statements: (() => unknown[])[] = [];
    const fake = makeFakeDrizzle<RecipeDrizzle>({ executeRows: () => statements.shift()?.() ?? [] });
    const searchDal = new SearchDal(fake.db, 50, 'https://cdn.test');
    const ownerFacts = { ownerHeldFromReaders: false, hasCookSourceEvidence: false };

    const booted = await bootMockedRecipeApp({
        foodServiceUrl: food.origin,
        doubles: [
            recipesDalDouble({
                findAll: ({ page, pageSize }) =>
                    Promise.resolve({
                        rows: pageOf(stored.rows, page, pageSize).map((recipe) => ({
                            recipe,
                            ...ownerFacts,
                            holdsPrivateFood: false,
                        })),
                        total: stored.total,
                    }),
                findById: (id: string) => {
                    const recipe = stored.rows.find((row) => row.id === id);

                    return Promise.resolve(
                        recipe === undefined
                            ? undefined
                            : { recipe: { ...recipe, heldFromReaders: false }, steps: [], ingredients: [] },
                    );
                },
                findOwnerHiddenFacts: () => Promise.resolve(ownerFacts),
            }),
            {
                provide: CollectionsDal,
                useValue: {
                    findById: () =>
                        Promise.resolve({
                            id: READS_COLLECTION,
                            ownerId: READS_COOK,
                            name: 'Weeknights',
                            description: null,
                            visibility: 'private',
                            sourceCollectionId: null,
                            sourceOwnerDisplayName: null,
                            sourceCollectionName: null,
                            lastPulledAt: null,
                            createdAt: NOW,
                            updatedAt: NOW,
                        }),
                    listRecipes: () =>
                        Promise.resolve(stored.rows.map((row) => ({ ...row, ...ownerFacts, addedVia: 'manual' }))),
                },
            },
            {
                provide: AccountExportDal,
                useValue: {
                    listRecipes: () => Promise.resolve(stored.rows),
                    listCollections: () => Promise.resolve([]),
                    listCollectionMemberships: () => Promise.resolve([]),
                    listRatings: () => Promise.resolve([]),
                    listPhotos: () => Promise.resolve([]),
                    listVersions: () => Promise.resolve([]),
                    listAuthorHandles: () => Promise.resolve([]),
                },
            },
            { provide: RecipeSourceEvidenceDal, useValue: { list: () => Promise.resolve([]) } },
            {
                provide: SEARCH_DAL,
                useValue: {
                    search: (filters: Parameters<SearchDal['search']>[0]) => {
                        // The search's three statements in order: the page, the count, the facets.
                        statements.push(
                            () => pageOf(stored.rows, filters.page, filters.pageSize).map(searchRowOf),
                            () => [{ total: stored.total }],
                            () => [],
                        );

                        return searchDal.search(filters);
                    },
                },
            },
        ],
    });

    return {
        booted,
        get: (path) =>
            asPrincipal(READS_COOK, () =>
                fetch(`${booted.baseUrl}${path}`, { headers: { authorization: bearerFor(READS_COOK) } }),
            ),
    };
}
