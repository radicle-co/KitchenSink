/**
 * Drizzle mirror for `recipe_giver_permissions` (migration 0122): the append-only record of the confirmation that the person a
 * recipe is from agreed, its withdrawal and the removal of that person's name (ADR-0109).
 *
 * ⚠️ The hand-authored SQL in `src/database/migrations/0122_recipe_giver_permissions.sql` is the SOURCE OF TRUTH. A trigger
 * writes `family_ref` and `recorded_at`, whatever the insert sends.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, pgTable, text, timestamp, unique, uuid, varchar } from 'drizzle-orm/pg-core';

import { recipes } from './recipes.js';

export const recipeGiverPermissions = pgTable(
    'recipe_giver_permissions',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        /** The recipe's id for good. */
        recipeRef: uuid('recipe_ref').notNull(),
        /** The recipe, while it exists. NULL once it is hard-deleted; the row stays. */
        recipeId: uuid('recipe_id').references(() => recipes.id, { onDelete: 'set null' }),
        /** Keeps the recipes of one family together when a copy link is gone. */
        familyRef: uuid('family_ref').notNull(),
        act: text('act').$type<'granted' | 'revoked' | 'namingWithdrawn'>().notNull(),
        /** The account that acted (`erased_` plus 32 hex once erased). */
        actorAccountId: varchar('actor_account_id', { length: 255 }).notNull(),
        recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull(),
        wordingVersion: text('wording_version'),
        locale: text('locale'),
        termsVersion: text('terms_version'),
        namesGiver: boolean('names_giver'),
        revokeReason: text('revoke_reason').$type<'giverWithdrew' | 'notice' | 'staffError'>(),
    },
    (table) => [
        check('recipe_giver_permissions_act_check', sql`${table.act} IN ('granted', 'revoked', 'namingWithdrawn')`),
        check(
            'recipe_giver_permissions_ref_matches',
            sql`${table.recipeId} IS NULL OR ${table.recipeId} = ${table.recipeRef}`,
        ),
        check(
            'recipe_giver_permissions_actor_shape',
            sql`${table.actorAccountId} !~ '^erased_' OR ${table.actorAccountId} ~ '^erased_[0-9a-f]{32}$'`,
        ),
        check(
            'recipe_giver_permissions_grant_fields',
            sql`num_nonnulls(${table.wordingVersion}, ${table.locale}, ${table.termsVersion}, ${table.namesGiver}) = CASE WHEN ${table.act} = 'granted' THEN 4 ELSE 0 END`,
        ),
        check(
            'recipe_giver_permissions_revoke_fields',
            sql`(${table.act} = 'revoked') = (${table.revokeReason} IS NOT NULL)`,
        ),
        check('recipe_giver_permissions_wording_check', sql`${table.wordingVersion} ~ '^[a-z][A-Za-z0-9]*\\.v[0-9]+$'`),
        check(
            'recipe_giver_permissions_locale_check',
            sql`length(${table.locale}) BETWEEN 2 AND 35 AND ${table.locale} ~ '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$'`,
        ),
        check('recipe_giver_permissions_terms_check', sql`length(${table.termsVersion}) BETWEEN 1 AND 64`),
        check(
            'recipe_giver_permissions_reason_check',
            sql`${table.revokeReason} IN ('giverWithdrew', 'notice', 'staffError')`,
        ),
        unique('recipe_giver_permissions_one_act').on(table.recipeRef, table.act),
        index('recipe_giver_permissions_recipe_idx').on(table.recipeId),
        index('recipe_giver_permissions_family_idx').on(table.familyRef),
    ],
);
