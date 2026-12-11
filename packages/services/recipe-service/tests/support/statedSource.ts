/**
 * Seeds a recipe whose label is a book or a paid site (migration 0103).
 *
 * Since 0103 the database refuses a book or paid-site label with no source kind (`recipes_imported_states_its_source`), and a
 * stated kind needs its evidence row in the SAME transaction (the deferred backstop of migration 0086). A suite that only needs
 * "a private-only label" names the label and gets the rest here, in one place.
 */
import { ORIGIN_STORED_SOURCE } from '@kitchensink/recipe-core/recipe-state';

import type { RecipeDrizzle } from '../../src/database/client.js';
import { recipeSourceEvidence, recipes } from '../../src/database/schema/index.js';

type NewRecipe = typeof recipes.$inferInsert;

const STATED_KIND = {
    imported_physical: ORIGIN_STORED_SOURCE.ORIGIN_BOOK.sourceKind,
    imported_paid: ORIGIN_STORED_SOURCE.ORIGIN_PAID_SITE.sourceKind,
} as const;

/**
 * Inserts the rows, completing each book or paid-site label with its kind, its statement and one evidence row, in ONE
 * transaction.
 *
 * @param db - The recipe database client.
 * @param rows - The recipes to insert.
 * @returns The inserted ids, in row order.
 * @sideEffect Inserts into `recipes` and `recipe_source_evidence`.
 */
export async function insertRecipesWithStatedSources(db: RecipeDrizzle, rows: readonly NewRecipe[]): Promise<string[]> {
    const kinds = rows.map((row) =>
        row.sourceType === 'imported_physical' || row.sourceType === 'imported_paid'
            ? STATED_KIND[row.sourceType]
            : undefined,
    );

    return db.transaction(async (tx) => {
        const completed = rows.map((row, index): NewRecipe =>
            kinds[index] === undefined
                ? row
                : { ...row, sourceKind: row.sourceKind ?? kinds[index], statementKind: row.statementKind ?? 'source' },
        );
        const inserted = await tx.insert(recipes).values(completed).returning({ id: recipes.id });

        const evidence = inserted.flatMap((row, index) => {
            const kind = kinds[index];

            return kind === undefined
                ? []
                : [
                      {
                          recipeId: row.id,
                          capture: 'importFile' as const,
                          sourceKind: kind,
                          citation: 'A cited source',
                          sourceUrl: rows[index]?.sourceUrl ?? null,
                          sourceKey: rows[index]?.sourceUrl ?? null,
                      },
                  ];
        });

        if (evidence.length > 0) {
            await tx.insert(recipeSourceEvidence).values(evidence);
        }

        return inserted.map((row) => row.id);
    });
}
