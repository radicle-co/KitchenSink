/**
 * The two lookups of a public recipe's address against a real PostgreSQL. The routes answer with the readings as built,
 * under which no recipe has a public address, so what the address read finds is asked of the data layer itself.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { createRecipeDrizzle } from '../../src/database/client.js';
import { PublicAddressDal } from '../../src/publicRead/dal/publicAddress.dal.js';
import { openToWeb } from '../../src/publicRead/domain/openToWebSpecification.js';
import { OPEN_CONTENT_READINGS } from '../../src/__fixtures__/index.js';
import { insertRow } from '../support/insertRow.js';
import { recipeDb } from '../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from './harness.js';

const OWNER = '01JPUBLICLOOKUPS0000000001';

const RECIPE = {
    owner_id: OWNER,
    title: 'Soup',
    description: '',
    prep_time_minutes: 1,
    cook_time_minutes: 1,
    total_time_minutes: 2,
    servings: 4,
    visibility: 'public',
    status: 'published',
} as const;

describe('the public address lookups against PostgreSQL', () => {
    let pool: pg.Pool;
    let dal: PublicAddressDal;
    let app: BootedRecipeApp;
    const recipeIds: string[] = [];
    const endedIds: string[] = [];

    async function makeRecipe(
        columns: Record<string, unknown> = {},
    ): Promise<{ readonly rowId: string; readonly publicId: string }> {
        const { id } = await insertRow<{ id: string }>(pool, 'recipes', { ...RECIPE, ...columns });
        const { rows } = await pool.query<{ public_id: string }>(
            'SELECT public_id FROM recipe_public_ids WHERE recipe_id = $1',
            [id],
        );
        const publicId = rows.at(0)?.public_id;

        if (publicId === undefined) {
            throw new Error('the recipe got no public id');
        }

        recipeIds.push(id);

        return { rowId: id, publicId };
    }

    async function endId(publicId: string): Promise<void> {
        endedIds.push(publicId);
        await pool.query('INSERT INTO recipe_retired_public_ids (public_id) VALUES ($1)', [publicId]);
        await pool.query('DELETE FROM recipe_public_ids WHERE public_id = $1', [publicId]);
    }

    async function ask(id: string, lookup: 'retired' | 'address'): Promise<[number, unknown]> {
        const response = await fetch(`${app.baseUrl}/api/v1/public/en-US/recipes/${id}/${lookup}`);

        return [response.status, await response.json()];
    }

    beforeAll(async () => {
        const { appUrl } = recipeDb();
        pool = new pg.Pool({ connectionString: appUrl });
        dal = new PublicAddressDal(createRecipeDrizzle(pool));
        app = await bootRecipeApp({ databaseUrl: appUrl });
    });

    afterAll(async () => {
        await pool.query('DELETE FROM recipes WHERE id = ANY($1::uuid[])', [recipeIds]);
        await pool.query('DELETE FROM recipe_retired_public_ids WHERE public_id = ANY($1::uuid[])', [endedIds]);
        await app.close();
        await pool.end();
    });

    it('says an id ended after it ended, and not for a current, a closed or an unknown one', async () => {
        const current = await makeRecipe();
        const closed = await makeRecipe({ visibility: 'private' });
        const renewed = await makeRecipe();
        await endId(renewed.publicId);

        await expect(ask(renewed.publicId, 'retired')).resolves.toEqual([200, { retired: true }]);

        for (const id of [current.publicId, closed.publicId, '11111111-0000-4000-8000-000000000002']) {
            await expect(ask(id, 'retired')).resolves.toEqual([200, { retired: false }]);
        }
    });

    it('gives no address while the readings are pending', async () => {
        const open = await makeRecipe();

        await expect(ask(open.publicId, 'address')).resolves.toEqual([404, { code: 'NOT_AVAILABLE' }]);
        await expect(ask(open.rowId, 'address')).resolves.toEqual([404, { code: 'NOT_AVAILABLE' }]);
    });

    it('reads a recipe by either id with what the rule takes', async () => {
        const open = await makeRecipe();
        const closed = await makeRecipe({ visibility: 'private' });

        for (const id of [open.rowId, open.publicId]) {
            const found = await dal.findRecipe(id);

            expect(found).toMatchObject({ id: open.rowId, publicId: open.publicId, heldFromReaders: false });
            expect(found && openToWeb({ recipe: found, readings: OPEN_CONTENT_READINGS })).toBe('full');
        }

        const found = await dal.findRecipe(closed.publicId);

        expect(found && openToWeb({ recipe: found, readings: OPEN_CONTENT_READINGS })).toBe('notAvailable');
    });

    it('reads a marked recipe by either id, with its marker, and nothing by an ended id', async () => {
        const marked = await makeRecipe({ owner_id: `erased_${'a'.repeat(32)}`, author_erased: true });

        for (const id of [marked.rowId, marked.publicId]) {
            await expect(dal.findRecipe(id)).resolves.toMatchObject({
                authorErased: true,
                publicId: marked.publicId,
            });
        }

        await endId(marked.publicId);

        await expect(dal.findRecipe(marked.publicId)).resolves.toBeUndefined();
    });
});
