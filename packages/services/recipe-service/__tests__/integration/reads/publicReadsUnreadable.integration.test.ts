/**
 * The five reads when one stored recipe among ten is a public version, or has an origin no release knows, over the real
 * HTTP pipeline with the data layer doubled (`docs/CODING_STANDARDS.md` §7.1a).
 */
import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import type { RecipeRow } from '../../../src/database/schema/index.js';
import { startFoodFake, type FoodFake } from '../../../tests/support/foodFake.js';
import {
    bootPublicReads,
    READS_COLLECTION,
    recipeIdOf,
    tenRecipeRows,
    type PublicReads,
    type StoredRecipes,
} from '../../../tests/support/publicReads.js';

// Reason for the cast: the column is text, and the type names only the words this release writes.
const UNKNOWN_ORIGIN = 'noSuchOrigin' as RecipeRow['origin'];

/** The ten rows with the nth one's origin replaced. */
function tenWith(n: number, origin: RecipeRow['origin']): readonly RecipeRow[] {
    return tenRecipeRows().map((row, index) => (index === n - 1 ? { ...row, origin } : row));
}

const stored: StoredRecipes = { rows: [], total: 0 };
let food: FoodFake;
let reads: PublicReads;
let errors: MockInstance<Logger['error']>;

beforeAll(async () => {
    food = await startFoodFake();
    reads = await bootPublicReads(food, stored);
});

afterAll(async () => {
    await reads?.booted.close();
    await food?.close();
});

beforeEach(() => {
    errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    errors.mockRestore();
});

/** Store these rows; the database counts them all unless a total says more. */
function store(rows: readonly RecipeRow[], total = rows.length): void {
    stored.rows = rows;
    stored.total = total;
}

/** The body of a read that answered. @sideEffect One HTTP request. */
async function bodyOf<Body>(path: string): Promise<Body> {
    const response = await reads.get(path);

    expect(response.status).toBe(200);

    return (await response.json()) as Body;
}

interface Listed {
    readonly data: readonly { readonly id: string; readonly sourceType: string }[];
    readonly total: number;
    readonly hasMore: boolean;
}

interface Searched {
    readonly results: readonly { readonly recipe: { readonly id: string; readonly sourceType: string } }[];
    readonly total: number;
    readonly hasMore: boolean;
}

interface Collected {
    readonly recipes: readonly { readonly id: string; readonly sourceType: string }[];
    readonly recipeCount: number;
}

interface Exported {
    readonly recipes: readonly { readonly id: string; readonly sourceType: string }[];
}

const listOf = async (query = ''): Promise<Listed> => bodyOf<Listed>(`/api/v1/recipes${query}`);
const searchOf = async (query = ''): Promise<Searched> => bodyOf<Searched>(`/api/v1/search/recipes${query}`);
const collectionOf = async (): Promise<Collected> => bodyOf<Collected>(`/api/v1/collections/${READS_COLLECTION}`);
const exportOf = async (): Promise<Exported> => bodyOf<Exported>('/api/v1/account/export');

const idsBut = (n: number): string[] =>
    tenRecipeRows()
        .map((row) => row.id)
        .filter((id) => id !== recipeIdOf(n));

const lineFor = (n: number): string => `Recipe ${recipeIdOf(n)} has an origin this release cannot read: noSuchOrigin`;

describe('one public version among ten recipes (integration: real pipeline, mocked dependencies)', () => {
    beforeEach(() => {
        store(tenWith(4, 'commiseWritten'));
    });

    it('is answered by the list, search and a collection as a recipe with no stated source', async () => {
        const all = [
            (await listOf()).data,
            (await searchOf()).results.map((result) => result.recipe),
            (await collectionOf()).recipes,
        ];

        for (const recipes of all) {
            expect(recipes).toHaveLength(10);
            expect(recipes[3]?.sourceType).toBe('user_created');
        }

        expect(errors).not.toHaveBeenCalled();
    });

    it('is answered by the detail', async () => {
        await expect(bodyOf(`/api/v1/recipes/${recipeIdOf(4)}`)).resolves.toMatchObject({
            sourceType: 'user_created',
        });
    });

    it("is exported under its own source type's name", async () => {
        expect((await exportOf()).recipes[3]?.sourceType).toBe('commise_written');
        expect(errors).not.toHaveBeenCalled();
    });
});

describe('one unknown origin among ten recipes (integration: real pipeline, mocked dependencies)', () => {
    beforeEach(() => {
        store(tenWith(4, UNKNOWN_ORIGIN));
    });

    it("leaves it out of the cook's list and logs its id", async () => {
        const body = await listOf();

        expect(body.data.map((recipe) => recipe.id)).toEqual(idsBut(4));
        expect(errors.mock.calls.map(([line]) => line)).toEqual([lineFor(4)]);
    });

    it('leaves it out of search and logs its id', async () => {
        const body = await searchOf();

        expect(body.results.map((result) => result.recipe.id)).toEqual(idsBut(4));
        expect(errors.mock.calls.map(([line]) => line)).toEqual([lineFor(4)]);
    });

    it('leaves it out of a collection, counts what it shows, and logs its id', async () => {
        const body = await collectionOf();

        expect(body.recipes.map((recipe) => recipe.id)).toEqual(idsBut(4));
        expect(body.recipeCount).toBe(9);
        expect(errors.mock.calls.map(([line]) => line)).toEqual([lineFor(4)]);
    });

    it('answers its detail 404 and logs its id', async () => {
        const response = await reads.get(`/api/v1/recipes/${recipeIdOf(4)}`);

        expect(response.status).toBe(404);
        expect(errors.mock.calls.map(([line]) => line)).toEqual([lineFor(4)]);
    });

    it('exports all ten, with the stored word, and logs its id', async () => {
        const body = await exportOf();

        expect(body.recipes).toHaveLength(10);
        expect(body.recipes[3]?.sourceType).toBe('noSuchOrigin');
        expect(errors.mock.calls.map(([line]) => line)).toEqual([lineFor(4)]);
    });
});

describe('paging past a recipe that is left out (integration: real pipeline, mocked dependencies)', () => {
    const pages: readonly [
        string,
        (query: string) => Promise<{ readonly ids: string[]; readonly hasMore: boolean; readonly total: number }>,
    ][] = [
        [
            "the cook's list",
            async (query) => {
                const body = await listOf(query);

                return { ...body, ids: body.data.map((recipe) => recipe.id) };
            },
        ],
        [
            'search',
            async (query) => {
                const body = await searchOf(query);

                return { ...body, ids: body.results.map((result) => result.recipe.id) };
            },
        ],
    ];

    it.each(pages)('says there is no more of %s when it stands on the last page', async (_read, page) => {
        store(tenWith(10, UNKNOWN_ORIGIN));

        await expect(page('?page=1&pageSize=10')).resolves.toMatchObject({ total: 10, hasMore: false });
    });

    it.each(pages)('has no gap and no repeat in %s when it stands last on page 1 of two', async (_read, page) => {
        const rows = tenWith(10, UNKNOWN_ORIGIN);
        const [eleventh] = tenRecipeRows();
        store([...rows, { ...eleventh, id: recipeIdOf(11) }]);

        const first = await page('?page=1&pageSize=10');
        const second = await page('?page=2&pageSize=10');

        expect(first).toMatchObject({ total: 11, hasMore: true });
        expect(second).toMatchObject({ total: 11, hasMore: false });
        expect([...first.ids, ...second.ids]).toEqual([...idsBut(10), recipeIdOf(11)]);
    });
});
