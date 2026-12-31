/**
 * Drizzle mirror for `recipe_source_lists` (migration 0119): the lists that classify a page a recipe came from. The
 * database refuses a write by the service.
 *
 * ⚠️ The hand-authored SQL is the source of truth; its header carries the design.
 */
import { inArray, notInArray, sql } from 'drizzle-orm';
import { check, pgTable, primaryKey, text } from 'drizzle-orm/pg-core';

/** The lists whose values are websites, so they are held to the stored form of one. */
const WEBSITE_LISTS = ['paidSite', 'federalPublisher'] as const;
const SOURCE_LISTS = [...WEBSITE_LISTS, 'honouredLicence'] as const;

export type SourceList = (typeof SOURCE_LISTS)[number];

export const recipeSourceLists = pgTable(
    'recipe_source_lists',
    {
        list: text('list').$type<SourceList>().notNull(),
        /** A website in `siteOf`'s form, or a licence address. */
        value: text('value').notNull(),
    },
    (table) => [
        primaryKey({ name: 'recipe_source_lists_pkey', columns: [table.list, table.value] }),
        check('recipe_source_lists_list_check', inArray(table.list, [...SOURCE_LISTS])),
        check(
            'recipe_source_lists_website_check',
            sql`${notInArray(table.list, [...WEBSITE_LISTS])} OR (${table.value} ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$' AND ${table.value} !~ '^www\\.')`,
        ),
    ],
);
