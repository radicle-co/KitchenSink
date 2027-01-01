/**
 * The address lookup's answer to its caller. Which recipe an address names is proved against PostgreSQL in the LOCAL
 * e2e tier.
 */
import { describe, expect, it } from 'vitest';

import { RecipeAddressDal } from '../recipeAddress.dal.js';
import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import type { RecipeDrizzle } from '../../../database/client.js';

function dalAnswering(rows: { row_id: string | null }[]): RecipeAddressDal {
    return new RecipeAddressDal(makeFakeDrizzle<RecipeDrizzle>({ executeRows: () => rows }).db);
}

describe('RecipeAddressDal.findRowId', () => {
    it('gives the row id the database names', async () => {
        await expect(dalAnswering([{ row_id: 'row-1' }]).findRowId('address')).resolves.toBe('row-1');
    });

    it('gives nothing when the address names no recipe', async () => {
        await expect(dalAnswering([{ row_id: null }]).findRowId('address')).resolves.toBeUndefined();
    });
});
