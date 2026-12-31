/**
 * A stored `commiseWritten` recipe against the REAL stack (booted app + Docker Postgres): the reads that decode its
 * origin answer it, and an edit of its title and steps leaves the column alone.
 */
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { insertRow } from '../../support/insertRow.js';
import { insertSourceRecord } from '../../support/insertSourceRecord.js';
import { ensureFoodLookup, insertIngredientLine } from '../../support/lineChain.js';
import { recipeDb } from '../../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const roleDb = recipeDb();
const COOK = '01JCOMMISEWRITTENREADS0001';
const TITLE = 'Quetschkartoffelsuppe';

interface Read {
    readonly id: string;
    readonly sourceType: string;
}

describe('a stored commiseWritten recipe over the wire', () => {
    let booted: BootedRecipeApp;
    let pool: pg.Pool;
    let recipeId: string;
    let collectionId: string;

    beforeAll(async () => {
        process.env['RATE_LIMIT_EXPORT'] = '1000';
        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: COOK });
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 2 });
        await cleanup();

        const record = await insertSourceRecord(pool);
        const recipe = await insertRow<{ id: string }>(pool, 'recipes', {
            owner_id: COOK,
            title: TITLE,
            description: '',
            prep_time_minutes: 1,
            cook_time_minutes: 1,
            total_time_minutes: 2,
            servings: 4,
            visibility: 'private',
            cuisine: 'German',
            status: 'published',
            origin: 'commiseWritten',
            source_record_id: record.id,
            source_page_key: record.page_key,
            public_credit: 'free',
        });
        recipeId = recipe.id;
        // A published recipe needs a line, or the edit below is refused.
        const foodLookupId = await ensureFoodLookup(pool, { arm: 'declared', name: 'potato' });
        await insertIngredientLine(pool, { recipeId, foodLookupId, quantity: 1, unit: 'kg' });

        const collection = await insertRow<{ id: string }>(pool, 'collections', { owner_id: COOK, name: 'Soups' });
        collectionId = collection.id;
        await insertRow(pool, 'recipe_collections', { collection_id: collectionId, recipe_id: recipeId });
    });

    afterAll(async () => {
        await cleanup();
        await pool.end();
        await booted?.close();
    });

    async function cleanup(): Promise<void> {
        await pool.query('DELETE FROM recipes WHERE owner_id = $1', [COOK]);
        await pool.query('DELETE FROM collections WHERE owner_id = $1', [COOK]);
    }

    async function bodyOf<Body>(path: string, init?: RequestInit): Promise<Body> {
        const response = await fetch(`${booted.baseUrl}${path}`, init);

        expect(response.status).toBe(200);

        return (await response.json()) as Body;
    }

    const mine = (recipes: readonly Read[]): Read | undefined => recipes.find((recipe) => recipe.id === recipeId);

    it('is read by the list, search, a collection, the detail and the export', async () => {
        const list = await bodyOf<{ data: readonly Read[] }>('/api/v1/recipes');
        const search = await bodyOf<{ results: readonly { recipe: Read }[] }>(
            `/api/v1/search/recipes?query=${TITLE}&pageSize=50`,
        );
        const collection = await bodyOf<{ recipes: readonly Read[] }>(`/api/v1/collections/${collectionId}`);
        const detail = await bodyOf<Read>(`/api/v1/recipes/${recipeId}`);
        const exported = await bodyOf<{ recipes: readonly Read[] }>('/api/v1/account/export');

        expect(mine(list.data)?.sourceType).toBe('user_created');
        expect(mine(search.results.map((result) => result.recipe))?.sourceType).toBe('user_created');
        expect(mine(collection.recipes)?.sourceType).toBe('user_created');
        expect(detail.sourceType).toBe('user_created');
        expect(mine(exported.recipes)?.sourceType).toBe('commise_written');
    });

    it('keeps its stored origin through an edit of title and steps', async () => {
        await bodyOf(`/api/v1/recipes/${recipeId}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ expectedVersion: 1, title: `${TITLE} 2`, steps: [{ instruction: 'Stir.' }] }),
        });

        const { rows } = await pool.query<{ origin: string; title: string }>(
            'SELECT origin, title FROM recipes WHERE id = $1',
            [recipeId],
        );

        expect(rows).toEqual([{ origin: 'commiseWritten', title: `${TITLE} 2` }]);
    });
});
