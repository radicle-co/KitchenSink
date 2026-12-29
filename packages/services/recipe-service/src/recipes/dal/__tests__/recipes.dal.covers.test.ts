/**
 * The cover read of a cook's recipe list: the shared cover rule, pinned by the SQL it sends.
 */
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';

import { makeRecipeRow } from '../../../__fixtures__/index.js';
import { makeFakeDrizzle } from '../../../__testing__/makeFakeDrizzle.js';
import { statements } from '../../../__testing__/statements.js';
import type { RecipeDrizzle } from '../../../database/client.js';
import { coverPhotoLateral } from '../coverPhotoSql.js';
import { RecipesDal } from '../recipes.dal.js';

describe('RecipesDal.findAll covers', () => {
    it('takes a cover by the one shared cover rule', async () => {
        const control = makeFakeDrizzle<RecipeDrizzle>();
        control.enqueue([makeRecipeRow()], [{ count: 1 }]);

        await new RecipesDal(control.db).findAll({
            ownerId: '01J000000000000000000FREE0',
            page: 1,
            pageSize: 10,
            sortBy: 'title',
        });

        const covers = statements(control).find(({ text }) => text.includes('cover_photo_key'))?.text ?? '';

        expect(covers).toContain(new PgDialect().sqlToQuery(coverPhotoLateral()).sql);
    });
});
