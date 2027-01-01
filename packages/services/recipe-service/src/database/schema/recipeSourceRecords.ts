/**
 * Drizzle mirror for `recipe_source_records` (migration 0111): what a third-party import read from its page. It never
 * holds the source's text or a cook's id, and the database refuses a change to a row.
 *
 * ⚠️ The hand-authored SQL is the source of truth; its header carries the design.
 */
import { inArray, sql } from 'drizzle-orm';
import {
    bigint,
    check,
    date,
    index,
    jsonb,
    pgTable,
    smallint,
    text,
    timestamp,
    unique,
    uuid,
} from 'drizzle-orm/pg-core';

import { SOURCE_CLASSIFICATIONS } from '@kitchensink/recipe-core';

/** The kind of place a page is, kept for monitoring. It changes no rule. */
export const SOURCE_RECORD_CLASSES = ['site', 'aggregator', 'paid_site'] as const;
/** How the page's text may be used. */
export const SOURCE_RECORD_CLASSIFICATIONS = SOURCE_CLASSIFICATIONS;

export const recipeSourceRecords = pgTable(
    'recipe_source_records',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        /** Not a foreign key: the evidence row leaves with its recipe, and this record stays. */
        evidenceId: uuid('evidence_id'),
        sourceKey: text('source_key').notNull(),
        sourceClass: text('source_class').$type<(typeof SOURCE_RECORD_CLASSES)[number]>().notNull(),
        classification: text('classification').$type<(typeof SOURCE_RECORD_CLASSIFICATIONS)[number]>().notNull(),
        classificationInputs: jsonb('classification_inputs').notNull(),
        fingerprintFormat: smallint('fingerprint_format').notNull(),
        fingerprintKeyVersion: smallint('fingerprint_key_version').notNull(),
        /** Keyed hashes that use all 64 bits, so they are read as `bigint`. */
        stepShingles: bigint('step_shingles', { mode: 'bigint' }).array().notNull(),
        titleShingles: bigint('title_shingles', { mode: 'bigint' }).array().notNull(),
        titleHash: bigint('title_hash', { mode: 'bigint' }).notNull(),
        pageKey: text('page_key').notNull(),
        publishedOn: date('published_on'),
        language: text('language'),
        recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        check('recipe_source_records_source_class_check', inArray(table.sourceClass, [...SOURCE_RECORD_CLASSES])),
        check(
            'recipe_source_records_classification_check',
            inArray(table.classification, [...SOURCE_RECORD_CLASSIFICATIONS]),
        ),
        check('recipe_source_records_language_check', sql`${table.language} ~ '^[a-z]{2,3}$'`),
        unique('recipe_source_records_id_page_key').on(table.id, table.pageKey),
        index('recipe_source_records_page_key_idx').on(table.pageKey),
        index('recipe_source_records_evidence_id_idx').on(table.evidenceId),
    ],
);
