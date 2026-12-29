/**
 * Drizzle mirror for `public_version_jobs` (migration 0111): the writing of one public version. The state machine lives
 * in the service; the database holds the shape of each state.
 *
 * ⚠️ The hand-authored SQL is the source of truth; its header carries the design.
 */
import { inArray, sql } from 'drizzle-orm';
import {
    bigint,
    check,
    foreignKey,
    index,
    integer,
    jsonb,
    pgTable,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    varchar,
} from 'drizzle-orm/pg-core';

import {
    PUBLIC_VERSION_JOB_PATHS,
    PUBLIC_VERSION_JOB_REFUSALS,
    PUBLIC_VERSION_JOB_STATES,
    PUBLIC_VERSION_LIVE_JOB_STATES,
    type PublicVersionJobPath,
    type PublicVersionJobRefusal,
    type PublicVersionJobState,
} from '@kitchensink/recipe-core/public-version/job-expiry';

import { recipeImportItems } from './recipeImports.js';
import { recipeSourceRecords } from './recipeSourceRecords.js';
import { recipes } from './recipes.js';

export const publicVersionJobs = pgTable(
    'public_version_jobs',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        sourceRecordId: uuid('source_record_id').notNull(),
        /** The record's page key, held to it by the paired foreign key. One live job exists for a page. */
        pageKey: text('page_key').notNull(),
        userId: varchar('user_id', { length: 255 }).notNull(),
        importItemImportId: uuid('import_item_import_id'),
        importItemOrdinal: integer('import_item_ordinal'),
        privateRecipeId: uuid('private_recipe_id'),
        privateDigest: text('private_digest'),
        state: text('state').$type<PublicVersionJobState>().notNull(),
        path: text('path').$type<PublicVersionJobPath>().notNull(),
        refusal: text('refusal').$type<PublicVersionJobRefusal>(),
        publicWriterCalls: integer('public_writer_calls').notNull().default(0),
        publicWriterCostMicroUsd: bigint('public_writer_cost_micro_usd', { mode: 'number' }).notNull().default(0),
        engineVersion: text('engine_version'),
        factsSnapshot: jsonb('facts_snapshot'),
        sourceSteps: jsonb('source_steps'),
        output: jsonb('output'),
        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        claimedAt: timestamp('claimed_at', { withTimezone: true }),
        stateChangedAt: timestamp('state_changed_at', { withTimezone: true }).notNull().defaultNow(),
        finishedAt: timestamp('finished_at', { withTimezone: true }),
    },
    (table) => [
        foreignKey({
            name: 'public_version_jobs_private_recipe_fkey',
            columns: [table.privateRecipeId],
            foreignColumns: [recipes.id],
        }).onDelete('set null'),
        foreignKey({
            name: 'public_version_jobs_source_record_fkey',
            columns: [table.sourceRecordId, table.pageKey],
            foreignColumns: [recipeSourceRecords.id, recipeSourceRecords.pageKey],
        }),
        foreignKey({
            name: 'public_version_jobs_import_item_fkey',
            columns: [table.importItemImportId, table.importItemOrdinal],
            foreignColumns: [recipeImportItems.importId, recipeImportItems.ordinal],
        }).onDelete('set null'),
        check('public_version_jobs_state_check', inArray(table.state, [...PUBLIC_VERSION_JOB_STATES])),
        check('public_version_jobs_path_check', inArray(table.path, [...PUBLIC_VERSION_JOB_PATHS])),
        check('public_version_jobs_refusal_check', inArray(table.refusal, [...PUBLIC_VERSION_JOB_REFUSALS])),
        check(
            'public_version_jobs_refusal_iff_check_refused',
            sql`(${table.refusal} IS NOT NULL) = (${table.state} = 'checkRefused')`,
        ),
        check('public_version_jobs_private_digest_check', sql`${table.privateDigest} ~ '^[0-9a-f]{64}$'`),
        check(
            'public_version_jobs_ended_keeps_no_text',
            sql`${table.state} NOT IN ('published', 'cancelled', 'budgetSpent') OR (${table.finishedAt} IS NOT NULL AND ${table.sourceSteps} IS NULL AND ${table.factsSnapshot} IS NULL AND ${table.output} IS NULL)`,
        ),
        check(
            'public_version_jobs_live_has_no_end',
            sql`${table.state} NOT IN ('pending', 'writing', 'ready') OR ${table.finishedAt} IS NULL`,
        ),
        check(
            'public_version_jobs_item_pair',
            sql`num_nonnulls(${table.importItemImportId}, ${table.importItemOrdinal}) IN (0, 2)`,
        ),
        check(
            'public_version_jobs_public_no_private_recipe',
            sql`${table.path} <> 'public' OR ${table.privateRecipeId} IS NULL`,
        ),
        check(
            'public_version_jobs_later_no_item',
            sql`${table.path} <> 'later' OR ${table.importItemImportId} IS NULL`,
        ),
        uniqueIndex('public_version_jobs_live_page_idx')
            .on(table.pageKey)
            .where(inArray(table.state, [...PUBLIC_VERSION_LIVE_JOB_STATES])),
        index('public_version_jobs_user_created_idx').on(table.userId, table.createdAt),
        index('public_version_jobs_private_recipe_idx').on(table.privateRecipeId, table.createdAt.desc()),
        index('public_version_jobs_item_idx').on(
            table.importItemImportId,
            table.importItemOrdinal,
            table.createdAt.desc(),
        ),
        index('public_version_jobs_finished_idx')
            .on(table.finishedAt)
            .where(sql`${table.finishedAt} IS NOT NULL`),
    ],
);
