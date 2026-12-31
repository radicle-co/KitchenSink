/**
 * The reader of the source lists, with the database MOCKED (`docs/CODING_STANDARDS.md` section 7.1a). That the table
 * holds what a migration wrote is the LOCAL e2e tier's (`recipeSourceLists.e2e.test.ts`).
 */
import { describe, expect, it } from 'vitest';

import { makeFakeDrizzle, methodsOf } from '../../../src/__testing__/makeFakeDrizzle.js';
import type { RecipeDrizzle } from '../../../src/database/client.js';
import { recipeSourceLists } from '../../../src/database/schema/index.js';
import { readSourceLists } from '../../../src/import/dal/sourceLists.dal.js';

describe('readSourceLists', () => {
    it('puts each row on its own list, from one read of the whole table', async () => {
        const fake = makeFakeDrizzle<RecipeDrizzle>();
        fake.enqueue([
            { list: 'paidSite', value: 'paid.example' },
            { list: 'federalPublisher', value: 'agency.example' },
            { list: 'paidSite', value: 'other.example' },
            { list: 'honouredLicence', value: 'https://example.org/licences/by/4.0/' },
        ]);

        const lists = await readSourceLists(fake.db);

        expect(lists).toEqual({
            paidSite: new Set(['paid.example', 'other.example']),
            federalPublisher: new Set(['agency.example']),
            honouredLicence: new Set(['https://example.org/licences/by/4.0/']),
        });
        expect(Object.isFrozen(lists)).toBe(true);
        expect(methodsOf(fake)).toEqual(['select', 'from']);
        expect(fake.calls[1]?.args).toEqual([recipeSourceLists]);
    });

    it('answers three empty lists for an empty table', async () => {
        const fake = makeFakeDrizzle<RecipeDrizzle>();
        fake.enqueue([]);

        expect(await readSourceLists(fake.db)).toEqual({
            paidSite: new Set(),
            federalPublisher: new Set(),
            honouredLicence: new Set(),
        });
    });
});
