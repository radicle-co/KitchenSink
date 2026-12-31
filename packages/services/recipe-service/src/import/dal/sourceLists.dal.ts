/**
 * The reader of the source lists (migration 0119).
 *
 * @pattern Repository over the shared Drizzle client.
 */
import type { RecipeDrizzle } from '../../database/client.js';
import type { SourceList } from '../../database/schema/recipeSourceLists.js';

/** The three lists as one value. */
export type SourceListValues = Readonly<Record<SourceList, ReadonlySet<string>>>;

export async function readSourceLists(_db: RecipeDrizzle): Promise<SourceListValues> {
    throw new Error('not built');
}
