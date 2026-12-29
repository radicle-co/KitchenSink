/**
 * The cover read of a cook's recipe list: the shared cover rule, pinned by the SQL it sends.
 */
import { describe, expect, it } from 'vitest';

import { makeRecipeRow } from '../../../__fixtures__/index.js';
import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { statements } from '../../../__testing__/statements.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import { RecipesDal } from '../recipes.dal.js';

describe('RecipesDal.findAll covers', () => {
    it('takes the small copy of the first photo that has one, and never another file', async () => {
        const control = makeFakeDrizzle<RecipeDrizzle>();
        control.enqueue([makeRecipeRow()], [{ count: 1 }]);

        await new RecipesDal(control.db).findAll({
            ownerId: '01J000000000000000000FREE0',
            page: 1,
            pageSize: 10,
            sortBy: 'title',
        });

        const covers = statements(control).find(({ text }) => text.includes('cover_photo_key'))?.text ?? '';

        expect(covers).toContain('SELECT p.thumbnail_key AS cover_photo_key');
        expect(covers).toContain('AND p.thumbnail_key IS NOT NULL');
        expect(covers).toContain('ORDER BY p.sort_order, p.created_at, p.id');
        expect(covers).not.toContain('s3_key');
    });
});
