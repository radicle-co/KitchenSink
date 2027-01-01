/** The shape of the two reads' answers. Which rows they match is proved against PostgreSQL in the LOCAL e2e tier. */
import { describe, expect, it } from 'vitest';

import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import { PublicAddressDal } from '../publicAddress.dal.js';

function dalAnswering(rows: unknown[]): PublicAddressDal {
    const fake = makeFakeDrizzle<RecipeDrizzle>();

    fake.enqueue(rows);

    return new PublicAddressDal(fake.db);
}

describe('PublicAddressDal', () => {
    it('says an id ended when the list holds it, and not when it does not', async () => {
        await expect(dalAnswering([{ publicId: 'id' }]).isRetired('id')).resolves.toBe(true);
        await expect(dalAnswering([]).isRetired('id')).resolves.toBe(false);
    });

    it('gives the row that the database names, or nothing', async () => {
        await expect(dalAnswering([{ id: 'row' }]).findRecipe('id')).resolves.toEqual({ id: 'row' });
        await expect(dalAnswering([]).findRecipe('id')).resolves.toBeUndefined();
    });
});
