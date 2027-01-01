/**
 * The recipe read-scoping predicates as composable Drizzle `SQL` conditions — the single, authoritative
 * SQL source for "which recipe rows may this reader see?", so the rule is not hand-copied across the
 * query-builder DALs (`recipes`, `collections`) and the raw search CTE in two dialects (S-R3).
 *
 * These are the SQL twin of the in-memory `isRecipeViewableBy` (`../domain/recipeVisibility.ts`):
 * the same rule expressed two ways because one filters rows in Postgres and the other decides an
 * already-loaded row. Keeping both here-and-there in lockstep by comment was the drift hazard this module
 * removes — {@link viewableBy} is now the one place the visibility rule lives in SQL, {@link publishedOrOwnedBy}
 * the one place the W8-a.3 draft-status boundary lives, and {@link readableBy} the one place the three read
 * terms (tombstone + visibility + draft) are AND-ed together.
 *
 * The conditions reference the `recipes` table columns (qualified), so they compose into both a Drizzle
 * `.where(...)` and a raw `sql\`... WHERE ${cond}\`` template (every search read is `FROM recipes`).
 *
 * @module
 */
import { and, eq, getTableColumns, isNull, ne, not, or, sql, type SQL } from 'drizzle-orm';

import { PRIVATE_ONLY_SOURCE_KEYS_JSON } from '@kitchensink/recipe-core';

import { recipes, type RecipeRow } from '../../database/schema/index.js';

/** Tombstone filter (C-007): the recipe is not soft-deleted (`deleted_at IS NULL`). */
export function activeRecipe(): SQL {
    return isNull(recipes.deletedAt);
}

/**
 * The read rule's hold (ADR-0105): the database function `recipe_held_from_readers` over the `recipes` row of the query's
 * own FROM, with recipe-core's private-only keys bound as ONE jsonb parameter (never copied into SQL). It is both the
 * term {@link viewableBy} and {@link communityOf} negate AND the value every select feeds `heldFromReaders`, so the rule
 * has one SQL source and no TypeScript twin.
 */
export function heldFromReadersSql(): SQL<boolean> {
    return sql<boolean>`recipe_held_from_readers(${recipes}, ${PRIVATE_ONLY_SOURCE_KEYS_JSON}::jsonb)`;
}

/**
 * The ONE presence fragment: "the read rule hides this row from readers". {@link viewableBy}, {@link communityOf}, every
 * reader select and the owner's `hiddenReason` producers all read it, so a term added to the read rule later (spec 020's
 * source check) changes the readers' answer and the owner's chip together, in one place. Today it is the database function.
 */
export function hiddenFromReadersSql(): SQL<boolean> {
    return heldFromReadersSql();
}

/**
 * {@link hiddenFromReadersSql} selected for the viewer's OWN rows only and `false` for every other row (`CASE`, so a non-owner
 * row never pays for the function): the owner's `hiddenReason` is the only reader of it.
 *
 * @param viewerId - The requesting principal's app-user ULID, bound as a parameter.
 */
export function ownerHeldFromReadersSql(viewerId: string): SQL<boolean> {
    return sql<boolean>`(case when ${recipes.ownerId} = ${viewerId} then ${hiddenFromReadersSql()} else false end)`;
}

/**
 * Whether cook-captured source evidence holds the recipe, selected for the VIEWER'S OWN rows only and `false` for every other
 * row: the owner's reason line (`hiddenReasonOf`) needs it, and nobody else may learn it. `CASE`, not `AND`, because Postgres
 * does not promise the order of `AND`, and a non-owner row must never pay for the probe. The evidence predicate has one source,
 * the database function (migration 0098); there is no TypeScript copy.
 *
 * @param viewerId - The requesting principal's app-user ULID, bound as a parameter.
 */
export function cookSourceEvidenceOf(viewerId: string): SQL<boolean> {
    return sql<boolean>`(case when ${recipes.ownerId} = ${viewerId} then recipe_has_cook_source_evidence(${recipes.id}) else false end)`;
}

/** A recipe row plus the read rule's hold, as selected by {@link readableRecipeColumns}. */
export type ReadableRecipeRow = RecipeRow & { readonly heldFromReaders: boolean };

/**
 * The columns of every select that feeds `isRecipeViewableBy`: the whole `recipes` row plus the hold, computed
 * by {@link heldFromReadersSql} and by nothing else. Spread it into `db.select(...)`.
 */
export function readableRecipeColumns(): ReturnType<typeof getTableColumns<typeof recipes>> & {
    heldFromReaders: SQL<boolean>;
} {
    return { ...getTableColumns(recipes), heldFromReaders: hiddenFromReadersSql() };
}

/**
 * Read-visibility rule (FR-003) — the SQL twin of `isRecipeViewableBy`: the recipe is `public` AND not held from
 * readers ({@link heldFromReadersSql}), OR it is owned by `viewerId` (an owner reads their own held recipe).
 * `'public'` is a bound constant, as is the viewer id.
 *
 * @param viewerId - The requesting principal's app-user ULID.
 */
export function viewableBy(viewerId: string): SQL {
    // `or` with two defined conditions is always defined.
    return or(and(eq(recipes.visibility, 'public'), not(hiddenFromReadersSql())), eq(recipes.ownerId, viewerId)) as SQL;
}

/**
 * Draft-status read boundary (W8-a.3 — a SECURITY rule, decision 5): the recipe is `published`, OR it is
 * owned by `viewerId`. ORTHOGONAL to {@link viewableBy}: a `draft` is owner-only REGARDLESS of visibility
 * (a free-tier draft is `visibility='public'`, so the visibility term alone would leak it). `'published'`
 * is an inlined constant; only the viewer id is a bound parameter.
 *
 * @param viewerId - The requesting principal's app-user ULID.
 */
export function publishedOrOwnedBy(viewerId: string): SQL {
    // `or` with two defined conditions is always defined.
    return or(eq(recipes.status, 'published'), eq(recipes.ownerId, viewerId)) as SQL;
}

/**
 * The composed read predicate: {@link activeRecipe} AND {@link viewableBy} AND {@link publishedOrOwnedBy} —
 * a non-owner sees only public, published, non-tombstoned recipes; an owner also sees their own (private
 * and/or draft). This is the single place the three read terms are AND-ed together; a new read path should
 * consume THIS rather than re-listing the terms.
 *
 * @param viewerId - The requesting principal's app-user ULID.
 */
export function readableBy(viewerId: string): SQL {
    return and(activeRecipe(), viewableBy(viewerId), publishedOrOwnedBy(viewerId)) as SQL;
}

/** The terms under which every reader can open a row that is not deleted. No owner widening. */
const everyReaderTerms = (): SQL[] => [
    eq(recipes.visibility, 'public'),
    eq(recipes.status, 'published'),
    not(hiddenFromReadersSql()),
];

/** Whether every reader can open a row that is not deleted: `public`, `published` and not held. */
export function openToEveryReader(): SQL {
    return and(...everyReaderTerms()) as SQL;
}

/**
 * The community read predicate: {@link activeRecipe} AND `visibility = 'public'` AND `status = 'published'` AND NOT held AND NOT
 * owned by `viewerId` — what the Discover surface shows: other cooks' finished, shared recipes. It is STRICTER than
 * {@link readableBy} on purpose (no owner widening), so it can only ever narrow what a viewer may read; it is a
 * relevance scope, not an authorization grant.
 *
 * @param viewerId - The requesting principal's app-user ULID, whose own recipes are excluded.
 */
export function communityOf(viewerId: string): SQL {
    return and(activeRecipe(), ...everyReaderTerms(), ne(recipes.ownerId, viewerId)) as SQL;
}
