import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

/** The two things a public version job can hold on to. */
export interface JobHolders {
    readonly item: { readonly importId: string; readonly ordinal: number };
    readonly recipeId: string;
}

/**
 * Inserts an import with one paste item, and a private recipe, each with a count of attempts used.
 *
 * @param db - The connection to write on.
 * @param seed - Whose they are, and the two counts.
 * @returns The item's key and the recipe's id.
 * @throws {Error} when an insert returns no row.
 * @sideEffect Writes an import, its item and a recipe.
 */
export async function insertJobHolders(
    db: NodePgDatabase,
    seed: { readonly userId: string; readonly itemAttempts?: number; readonly recipeAttempts?: number },
): Promise<JobHolders> {
    const { rows: imports } = await db.execute<{ id: string }>(sql`
        INSERT INTO recipe_imports (user_id, expected_total, match_mode, visibility)
        VALUES (${seed.userId}, 1, 'review', 'private') RETURNING id
    `);
    const importId = imports.at(0)?.id;

    if (importId === undefined) {
        throw new Error('test setup: the import insert returned no id');
    }

    await db.execute(sql`
        INSERT INTO recipe_import_items (import_id, ordinal, title, payload, channel, public_attempts)
        VALUES (${importId}, 0, 'Soup', '{"steps":["Boil"]}', 'paste', ${seed.itemAttempts ?? 0})
    `);
    const { rows: recipes } = await db.execute<{ id: string }>(sql`
        INSERT INTO recipes (owner_id, title, description, prep_time_minutes, cook_time_minutes, total_time_minutes,
                             servings, visibility, source_type, status, public_attempts)
        VALUES (${seed.userId}, 'Private copy', '', 1, 1, 2, 1, 'private', 'user_created', 'draft',
                ${seed.recipeAttempts ?? 0})
        RETURNING id
    `);
    const recipeId = recipes.at(0)?.id;

    if (recipeId === undefined) {
        throw new Error('test setup: the recipe insert returned no id');
    }

    return { item: { importId, ordinal: 0 }, recipeId };
}
