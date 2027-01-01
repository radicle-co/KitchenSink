/**
 * @module Which source pages a public version already holds.
 *
 * @pattern Repository over the shared Drizzle client.
 */
import { and, eq, inArray, isNotNull, not, or, sql, type SQL } from 'drizzle-orm';

import { PUBLIC_VERSION_LIVE_JOB_STATES } from '@kitchensink/recipe-core';

import type { RecipeDrizzle } from '../../database/client.js';
import { publicVersionJobs } from '../../database/schema/publicVersionJobs.js';
import { recipeSourceRecords } from '../../database/schema/recipeSourceRecords.js';
import { recipes } from '../../database/schema/index.js';
import { activeRecipe, openToEveryReader } from '../../recipes/dal/recipePredicates.js';
import type { PageHolder } from './offer.js';

/** The cook who asks, and the items shown: a live job of one of these items is the cook's own, and holds nothing. */
export interface HolderAsker {
    readonly userId: string;
    readonly ownItems: readonly { readonly importId: string; readonly ordinal: number }[];
}

/**
 * The holder of each page that has one, in one statement. A recipe that every reader can open is `published`; any other
 * live public version is `inReview`, so that no link leads nowhere; a live job alone is `writing`.
 *
 * @param db - The recipe database client.
 * @param pageKeys - The page keys of the shown items.
 * @param asker - The cook and the shown items.
 * @returns The holders by page key; a free page has no entry. No query for no page keys.
 * @sideEffect One read of `recipes` and `public_version_jobs`.
 */
export async function holdersOf(
    db: RecipeDrizzle,
    pageKeys: readonly string[],
    { userId, ownItems }: HolderAsker,
): Promise<ReadonlyMap<string, PageHolder>> {
    const holders = new Map<string, PageHolder>();

    if (pageKeys.length === 0) {
        return holders;
    }

    const ownJob = and(
        eq(publicVersionJobs.userId, userId),
        // A job with no item is never one of these; without this the row comparison is NULL and drops the job.
        isNotNull(publicVersionJobs.importItemImportId),
        or(
            ...ownItems.map((item) =>
                and(
                    eq(publicVersionJobs.importItemImportId, item.importId),
                    eq(publicVersionJobs.importItemOrdinal, item.ordinal),
                ),
            ),
        ),
    ) as SQL; // `and` with defined conditions is always defined.
    const rows = await db
        .select({
            pageKey: sql<string>`${recipes.sourcePageKey}`,
            recipeId: sql<string | null>`${recipes.id}`,
            open: sql<boolean | null>`(${openToEveryReader()})`,
        })
        .from(recipes)
        .where(and(activeRecipe(), inArray(recipes.sourcePageKey, [...pageKeys])))
        .unionAll(
            db
                .select({
                    pageKey: sql<string>`${publicVersionJobs.pageKey}`,
                    recipeId: sql<string | null>`null::uuid`,
                    open: sql<boolean | null>`null::boolean`,
                })
                .from(publicVersionJobs)
                .where(
                    and(
                        inArray(publicVersionJobs.pageKey, [...pageKeys]),
                        inArray(publicVersionJobs.state, [...PUBLIC_VERSION_LIVE_JOB_STATES]),
                        ownItems.length === 0 ? undefined : not(ownJob),
                    ),
                ),
        );

    for (const row of rows) {
        if (row.recipeId !== null) {
            // A recipe wins over the job that wrote it.
            holders.set(
                row.pageKey,
                row.open === true
                    ? { status: 'published', recipeId: row.recipeId }
                    : { status: 'inReview', recipeId: null },
            );
        } else if (!holders.has(row.pageKey)) {
            holders.set(row.pageKey, { status: 'writing', recipeId: null });
        }
    }

    return holders;
}

/**
 * The UTC day each page was first imported, by any cook: the earliest source record of its key (FR-017).
 *
 * @param db - The recipe database client.
 * @param pageKeys - The page keys asked about.
 * @returns `YYYY-MM-DD` by page key; a page with no record has no entry. No query for no page keys.
 * @sideEffect One read of `recipe_source_records`.
 */
export async function firstRecordedOn(
    db: RecipeDrizzle,
    pageKeys: readonly string[],
): Promise<ReadonlyMap<string, string>> {
    if (pageKeys.length === 0) {
        return new Map();
    }

    const rows = await db
        .select({
            pageKey: recipeSourceRecords.pageKey,
            day: sql<string>`to_char(min(${recipeSourceRecords.recordedAt}) at time zone 'UTC', 'YYYY-MM-DD')`,
        })
        .from(recipeSourceRecords)
        .where(inArray(recipeSourceRecords.pageKey, [...pageKeys]))
        .groupBy(recipeSourceRecords.pageKey);

    return new Map(rows.map((row) => [row.pageKey, row.day]));
}
