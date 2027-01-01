/**
 * The reader of the source lists (migration 0119).
 *
 * @pattern Repository over the shared Drizzle client.
 */
import type { RecipeDrizzle } from '../../database/client.js';
import { recipeSourceLists, type SourceList } from '../../database/schema/recipeSourceLists.js';
import type { SourceLists } from '../domain/sourceClassification.js';

/**
 * Reads every row of the source lists.
 *
 * @param db - The recipe database client.
 * @returns The three lists, each empty when it has no row. No cache.
 * @sideEffect One read of `recipe_source_lists`.
 */
export async function readSourceLists(db: RecipeDrizzle): Promise<SourceLists> {
    const rows = await db.select().from(recipeSourceLists);
    const lists: Record<SourceList, Set<string>> = {
        paidSite: new Set(),
        federalPublisher: new Set(),
        honouredLicence: new Set(),
    };

    for (const row of rows) {
        lists[row.list].add(row.value);
    }

    return Object.freeze(lists);
}
