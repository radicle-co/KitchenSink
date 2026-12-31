/**
 * The reader of the source lists (migration 0119).
 *
 * @pattern Repository over the shared Drizzle client.
 */
import type { RecipeDrizzle } from '../../database/client.js';
import { recipeSourceLists, type SourceList } from '../../database/schema/recipeSourceLists.js';

/** The three lists as one value. */
export type SourceListValues = Readonly<Record<SourceList, ReadonlySet<string>>>;

/**
 * Reads every row of the source lists.
 *
 * @param db - The recipe database client.
 * @returns The three lists, each empty when it has no row. No cache.
 * @sideEffect One read of `recipe_source_lists`.
 */
export async function readSourceLists(db: RecipeDrizzle): Promise<SourceListValues> {
    const rows = await db.select().from(recipeSourceLists);
    const valuesOn = (list: SourceList): ReadonlySet<string> =>
        new Set(rows.filter((row) => row.list === list).map((row) => row.value));

    return Object.freeze({
        paidSite: valuesOn('paidSite'),
        federalPublisher: valuesOn('federalPublisher'),
        honouredLicence: valuesOn('honouredLicence'),
    });
}
