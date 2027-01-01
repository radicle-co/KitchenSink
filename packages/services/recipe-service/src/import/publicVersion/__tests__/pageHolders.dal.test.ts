/**
 * How the rows of the holders' query become one holder for each page, with a fake database. The query itself is the LOCAL
 * e2e tier's (`publicPageHolders.e2e.test.ts`).
 */
import { describe, expect, it } from 'vitest';

import { makeFakeDrizzle, methodsOf } from '../../../__testing__/makeFakeDrizzle.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import { firstRecordedOn, holdersOf } from '../pageHolders.dal.js';

const ASKER = { userId: 'cook', ownItems: [] };

describe('holdersOf', () => {
    it('asks nothing for no page keys', async () => {
        const fake = makeFakeDrizzle<RecipeDrizzle>();

        expect(await holdersOf(fake.db, [], ASKER)).toEqual(new Map());
        expect(methodsOf(fake)).toEqual([]);
    });

    it('answers one holder for each page, and a recipe over the job that wrote it', async () => {
        const fake = makeFakeDrizzle<RecipeDrizzle>();
        fake.enqueue([
            { pageKey: 'open', recipeId: 'r1', open: true },
            { pageKey: 'closed', recipeId: null, open: null },
            { pageKey: 'closed', recipeId: 'r2', open: false },
            { pageKey: 'closed', recipeId: null, open: null },
            { pageKey: 'running', recipeId: null, open: null },
        ]);

        const holders = await holdersOf(fake.db, ['open', 'closed', 'running', 'free'], ASKER);

        expect(holders).toStrictEqual(
            new Map([
                ['open', { status: 'published', recipeId: 'r1' }],
                ['closed', { status: 'inReview', recipeId: null }],
                ['running', { status: 'writing', recipeId: null }],
            ]),
        );
    });
});

describe('firstRecordedOn', () => {
    it('asks nothing for no page keys, and maps each row to its day', async () => {
        const fake = makeFakeDrizzle<RecipeDrizzle>();

        expect(await firstRecordedOn(fake.db, [])).toEqual(new Map());
        expect(methodsOf(fake)).toEqual([]);

        fake.enqueue([{ pageKey: 'page', day: '2026-05-31' }]);

        expect(await firstRecordedOn(fake.db, ['page', 'other'])).toStrictEqual(new Map([['page', '2026-05-31']]));
    });
});
