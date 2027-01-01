/**
 * Drizzle definitions for the recipe core: the `recipes` golden row (T011) and its ordered
 * `recipe_steps` (T011). Mirrors `specs/001-commise-recipe-app/data-model.md` EXACTLY — every column
 * type, nullability, CHECK, and index. The hand-authored SQL under `../migrations/*.sql` is the DDL the
 * in-VPC migration runner applies; these definitions drive the ORM/query layer and MUST match it.
 *
 * D2 (no local `users` table): `owner_id` stores the app-user ULID (from the token claim) directly as
 * `VARCHAR(255) NOT NULL` — no FK, no user replication. `search_vector` is a plain (nullable) tsvector
 * maintained by a PostgreSQL trigger (see 0001 migration), NOT a generated column.
 */
import { inArray, sql, type InferInsertModel, type InferSelectModel } from 'drizzle-orm';
import {
    boolean,
    check,
    customType,
    foreignKey,
    index,
    integer,
    numeric,
    pgTable,
    smallint,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    varchar,
    type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { RECIPE_SOURCE_KINDS, RECIPE_STATEMENT_KINDS, type RecipeStatementKind } from '@kitchensink/recipe-core';
import { Origin, type OriginValue } from '@kitchensink/recipe-core/recipe-state';
import type {
    RecipeDifficulty,
    RecipeMealType,
    RecipeSourceKind,
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
} from '@kitchensink/recipe-core';

import { recipeSourceRecords } from './recipeSourceRecords.js';

/**
 * Postgres `tsvector` column type (drizzle-orm has no native `tsvector`). Nullable and
 * trigger-maintained on `recipes` (weighted title/description/ingredient_names_text) — NOT a generated
 * column, so the service/trigger owns its contents.
 */
export const tsvector = customType<{ data: string; driverData: string }>({
    dataType() {
        return 'tsvector';
    },
});

// ── Controlled value sets (data-model uses TEXT + CHECK, not pgEnum) ──────────────────────────────
//
// `@kitchensink/recipe-core` is the AUTHORITATIVE source for each of these value sets (S-R5). Every
// array below is tied to its recipe-core type with `as const satisfies readonly <Type>[]`: a rename or
// addition in recipe-core that this file doesn't mirror FAILS THE BUILD here instead of silently
// drifting (see W8-a.3, which added `draft` to the status domain — exactly the drift this guards
// against). The types themselves are RE-EXPORTED from recipe-core below rather than redeclared, so
// there is ONE authoritative `RecipeVisibility`/`RecipeSourceType`/`RecipeDifficulty`/`RecipeStatus`.

/** Recipe visibility (C-004). */
export const RECIPE_VISIBILITIES = ['public', 'private'] as const satisfies readonly RecipeVisibility[];
/** Recipe provenance / source classification (C-004). */
export const RECIPE_SOURCE_TYPES = [
    'user_created',
    'imported_public',
    'imported_physical',
    'imported_paid',
] as const satisfies readonly RecipeSourceType[];
/** Author-stated difficulty (CR-001 / FR-001b). NULL ("not stated") is a first-class state, not in this set. */
export const RECIPE_DIFFICULTIES = ['easy', 'medium', 'hard'] as const satisfies readonly RecipeDifficulty[];
/** Publication status (W8-a.3) — backs `recipes_status_check` below. */
export const RECIPE_STATUSES = ['draft', 'published'] as const satisfies readonly RecipeStatus[];
/**
 * Author-stated meal type (plan U34) — backs `recipes_meal_type_check` below. NULL ("not stated") is a
 * first-class state and is deliberately NOT in this set, exactly as for difficulty.
 *
 * The `satisfies` is the whole point: `tags` and `dietary_flags` beside it are unconstrained `text[]` on
 * purpose, so this is the ONE classification column whose domain the database enforces, and a recipe-core
 * addition this array does not mirror fails the build here rather than passing a CHECK that silently
 * rejects the new value at run time.
 */
export const RECIPE_MEAL_TYPES_DB = [
    'breakfast',
    'brunch',
    'lunch',
    'dinner',
    'snack',
    'dessert',
    'drink',
] as const satisfies readonly RecipeMealType[];

/** The credit a public version carries (0112) — backs `recipes_public_credit_value` below. */
export const RECIPE_PUBLIC_CREDITS = ['free', 'paid'] as const;

// Single authoritative types — re-exported from recipe-core rather than redeclared, so a schema
// consumer importing `RecipeVisibility`/`RecipeSourceType`/`RecipeDifficulty`/`RecipeStatus` FROM THIS
// FILE gets the exact same type as one importing it from `@kitchensink/recipe-core` directly.
export type { RecipeVisibility, RecipeSourceType, RecipeDifficulty, RecipeMealType, RecipeStatus };

// ── recipes: the golden row ───────────────────────────────────────────────────────────────────────

export const recipes = pgTable(
    'recipes',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        // App-user ULID of the owner (from token claim). No FK, no local users table (D2).
        ownerId: varchar('owner_id', { length: 255 }).notNull(),
        title: text('title').notNull(),
        description: text('description'),
        prepTimeMinutes: integer('prep_time_minutes').notNull(),
        cookTimeMinutes: integer('cook_time_minutes').notNull(),
        totalTimeMinutes: integer('total_time_minutes').notNull(),
        servings: integer('servings').notNull(),

        // Difficulty (CR-001 / FR-001b). NULLABLE, NO default — "the author did not state one" is a
        // real state, and there is no honest default. NULL renders as NO badge, never a guess. See the
        // 0010 migration comment for why this deliberately diverges from the servings/times NOT NULL.
        difficulty: text('difficulty'),

        // Meal type (plan U34). NULLABLE, NO default, for exactly the reason difficulty is: "the author did
        // not say" is a real state and there is no honest default. Its sibling classification columns
        // (`tags`, `dietary_flags`) are unconstrained text[] BY DESIGN — see RECIPE_MEAL_TYPES_DB above for
        // why this one axis is closed and those are not.
        mealType: text('meal_type'),

        // Denormalized rating aggregate (CR-001 / FR-013a). Maintained ONLY by the
        // recipe_ratings_aggregate_refresh() trigger (0010 migration) — NEVER written by application
        // code. average_rating IS NULL exactly when rating_count = 0 (an unrated recipe has no average;
        // 0.00 would render as a real zero-star score), enforced by recipes_rating_aggregate_coherent.
        averageRating: numeric('average_rating', { precision: 3, scale: 2 }),
        ratingCount: integer('rating_count').notNull().default(0),

        visibility: text('visibility').$type<RecipeVisibility>().notNull().default('public'),
        // Publication status (W8-a.3 / 0013 migration) — a SECURITY boundary orthogonal to visibility and
        // deleted_at. A draft is owner-only regardless of visibility; NOT NULL default 'published' (every
        // existing row genuinely is published). Domain constrained by recipes_status_check below.
        status: text('status').$type<RecipeStatus>().notNull().default('published'),
        // When the recipe was FIRST published (ADR-0058). NULL exactly while it has never been published, and that
        // is the fact that decides whether a save records a version: a never-published draft is overwritten in place,
        // and versions start at the first publish. ⛔ NOT `status`: a published recipe may be set back to draft, and
        // its saves must keep versioning. ⛔ Never written by application code — the
        // `recipes_first_published_at_ratchet` trigger (0053 migration) sets it on the first publish and refuses to
        // change it after, for every writer, so a demotion cannot reopen in-place overwrites.
        firstPublishedAt: timestamp('first_published_at', { withTimezone: true }),
        // When the recipe's source answer was first confirmed (0092, ADR-0100): the first publish (set by the 0053 trigger), a Make
        // public that carries a statement, or a staff correction. Once set it never changes: the
        // `recipes_source_confirmed_ratchet` trigger refuses it. A cook cannot change a confirmed answer.
        sourceConfirmedAt: timestamp('source_confirmed_at', { withTimezone: true }),
        // True once a staff correction that could itself open a Public path was applied here or to the recipe this one was cloned
        // from (0092). Never cleared (ratchet trigger), copied onto a clone by a BEFORE INSERT trigger, and a held recipe is never
        // public (CHECK below), whichever writer sets `visibility`.
        sourceCorrectionHold: boolean('source_correction_hold').notNull().default(false),
        /**
         * The recipe's origin in one column (0103, ADR-0104): the value recipe-service reads and writes. The triple below is kept
         * in step with it by `recipes_origin_sync` until the contract change drops it; `commiseWritten` reads as a recipe with no stated source.
         */
        origin: text('origin').$type<OriginValue>().notNull().default('unstated'),
        /** @deprecated Written by `recipes_origin_sync` only (ADR-0104); the contract change drops it. */
        sourceType: text('source_type').$type<RecipeSourceType>().notNull().default('user_created'),
        // What the cook said the source is (ADR-0089, 0071 migration): `public_web`, `book` or `paid_site`. NULL: no
        // statement, which includes the curator's public-domain text. The vocabulary is recipe-core's, as the import
        // tables' is; `public_web` is only ever stored with `imported_public` and an address (CHECK below).
        /** @deprecated Written by `recipes_origin_sync` only (ADR-0104); the contract change drops it. */
        sourceKind: text('source_kind').$type<RecipeSourceKind>(),
        // What the cook STATED (0087): `authored` ("I wrote this") or `source` (a stated source, whichever `source_kind` says). NULL:
        // no statement. recipe-core's vocabulary, as `recipe_import_items.statement_kind` uses; CHECKs below.
        /** @deprecated Written by `recipes_origin_sync` only (ADR-0104); the contract change drops it. */
        statementKind: text('statement_kind').$type<RecipeStatementKind>(),
        // When the cook's client first said content was pasted (0087). Written with COALESCE(content_pasted_at, now()): never cleared.
        contentPastedAt: timestamp('content_pasted_at', { withTimezone: true }),
        sourceUrl: text('source_url'),
        sourceAttribution: text('source_attribution'),
        clonedFromId: uuid('cloned_from_id').references((): AnyPgColumn => recipes.id),

        hasSubstantiveEdit: boolean('has_substantive_edit').notNull().default(false),

        cuisine: text('cuisine'),
        dietaryFlags: text('dietary_flags')
            .array()
            .notNull()
            .default(sql`'{}'`),
        tags: text('tags')
            .array()
            .notNull()
            .default(sql`'{}'`),

        // ⛔ NO `lead_calories_per_serving` COLUMN, and this comment is here so nobody adds one back. It
        // existed (0012, W8-a.1) as denormalized per-serving calories recomputed on every write. Migration
        // 0019 DROPPED it: it was a copy of the food service's data that froze at the recipe's last save,
        // with no invalidation. `nutrition.integration.test.ts` asserts against the live `information_schema`
        // that it is gone, because only that tier can. A card's calorie figure now comes from
        // `POST /api/v1/recipes/nutrition-batch` (ADR-0021); the detail read's comes from the same live
        // computation it already performs. Neither is stored, and there is no third source.

        // Denormalized author display-name (W8-a.2 / decision 6 / 0015 migration) — profiles.displayName
        // written at create/clone time so cards render "by @handle" without a cross-service call. NULLABLE:
        // a pre-feature row has none until its next write / the backfill; kept current by the handle-sync
        // consumer's fan-out. The owner_id ULID stays the join/authz key — never the handle.
        authorDisplayName: text('author_handle'),
        // The author's Clerk username — the public byline (0055). Same lifecycle as the display name beside it:
        // seeded at write time, corrected by the handle-sync fan-out, cleared to NULL on erasure (never a pseudonym).
        authorUsername: text('author_username'),
        // 0104 — the cook erased their account. True needs an erasure-token owner and no author name.
        authorErased: boolean('author_erased').notNull().default(false),
        // 0106 — the random key of this recipe's folder of stored objects. No response carries it.
        mediaKey: uuid('media_key').notNull().defaultRandom().unique('recipes_media_key_key'),

        // 0112 — the source record the text derives from: set on a public version and on a cook's copy of one.
        sourceRecordId: uuid('source_record_id'),
        // 0112 — the record's page key, held by a public version only. One page has one public version.
        sourcePageKey: text('source_page_key'),
        publicCredit: text('public_credit').$type<(typeof RECIPE_PUBLIC_CREDITS)[number]>(),
        // 0112 — the engine version that wrote a public version. No reader gets it.
        engineVersion: text('engine_version'),
        // 0112 — the writer's attempts on this recipe.
        publicAttempts: smallint('public_attempts').notNull().default(0),
        // 0112 — the text is too close to its source: the read rule hides the recipe from every reader but its owner.
        wordingHold: boolean('wording_hold').notNull().default(false),
        // 0122 — the name of the person the recipe is from, stored only under a grant that names them (ADR-0109).
        giverName: text('giver_name'),

        currentVersion: integer('current_version').notNull().default(1),

        ingredientNamesText: text('ingredient_names_text').notNull().default(''),

        // Trigger-maintained weighted tsvector (title A > description B > ingredient_names_text C).
        searchVector: tsvector('search_vector'),

        // Soft-delete tombstone (C-007 / T118). NULL = active.
        deletedAt: timestamp('deleted_at', { withTimezone: true }),

        createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        // 0112 — a cook's copy names a record and no page key, so the record has a key of its own beside the pair.
        foreignKey({
            name: 'recipes_source_record_id_fkey',
            columns: [table.sourceRecordId],
            foreignColumns: [recipeSourceRecords.id],
        }),
        foreignKey({
            name: 'recipes_source_record_page_fkey',
            columns: [table.sourceRecordId, table.sourcePageKey],
            foreignColumns: [recipeSourceRecords.id, recipeSourceRecords.pageKey],
        }),
        check(
            'recipes_public_version_has_record',
            sql`${table.origin} <> 'commiseWritten' OR ${table.sourceRecordId} IS NOT NULL`,
        ),
        check(
            'recipes_public_version_has_page_key',
            sql`${table.origin} <> 'commiseWritten' OR ${table.sourcePageKey} IS NOT NULL`,
        ),
        check(
            'recipes_page_key_only_public_version',
            sql`${table.sourcePageKey} IS NULL OR ${table.origin} = 'commiseWritten'`,
        ),
        check(
            'recipes_record_origins',
            sql`${table.sourceRecordId} IS NULL OR ${table.origin} IN ('commiseWritten', 'unstated')`,
        ),
        check(
            'recipes_commise_written_not_clone',
            sql`${table.origin} <> 'commiseWritten' OR ${table.clonedFromId} IS NULL`,
        ),
        check(
            'recipes_wording_hold_public_version',
            sql`NOT ${table.wordingHold} OR ${table.origin} = 'commiseWritten'`,
        ),
        check(
            'recipes_engine_version_public_version',
            sql`${table.engineVersion} IS NULL OR ${table.origin} = 'commiseWritten'`,
        ),
        check('recipes_public_credit_value', inArray(table.publicCredit, [...RECIPE_PUBLIC_CREDITS])),
        check(
            'recipes_public_credit_iff_record',
            sql`(${table.publicCredit} IS NOT NULL) = (${table.sourceRecordId} IS NOT NULL)`,
        ),
        check('recipes_public_attempts_check', sql`${table.publicAttempts} BETWEEN 0 AND 3`),
        check(
            'recipes_giver_name_shape',
            sql`${table.giverName} = btrim(${table.giverName}) AND char_length(${table.giverName}) BETWEEN 1 AND 100`,
        ),
        uniqueIndex('recipes_public_version_page_key_idx')
            .on(table.sourcePageKey)
            .where(sql`${table.sourcePageKey} IS NOT NULL AND ${table.deletedAt} IS NULL`),
        check('recipes_prep_time_nonneg', sql`${table.prepTimeMinutes} >= 0`),
        check('recipes_cook_time_nonneg', sql`${table.cookTimeMinutes} >= 0`),
        check('recipes_total_time_nonneg', sql`${table.totalTimeMinutes} >= 0`),
        check('recipes_servings_positive', sql`${table.servings} > 0`),
        // Difficulty: NULL passes (NULL IN (...) is NULL, not false), so this enforces the enum on stated values.
        check('recipes_difficulty_check', sql`${table.difficulty} IN ('easy', 'medium', 'hard')`),
        // Meal type: NULL passes (NULL IN (...) is NULL, not false), so this enforces the vocabulary on
        // stated values only — same shape as the difficulty check above.
        check(
            'recipes_meal_type_check',
            sql`${table.mealType} IN ('breakfast', 'brunch', 'lunch', 'dinner', 'snack', 'dessert', 'drink')`,
        ),
        // Publication status (W8-a.3) — NOT NULL, so this enforces the full draft|published domain.
        check('recipes_status_check', sql`${table.status} IN ('draft', 'published')`),
        // A published recipe has been published (ADR-0058). The trigger maintains the column; this states the
        // invariant declaratively, so a writer that bypassed the trigger could not leave a published row unversioned.
        check(
            'recipes_published_has_first_published_at',
            sql`${table.status} <> 'published' OR ${table.firstPublishedAt} IS NOT NULL`,
        ),
        // A published recipe has its source answer confirmed (0092). The first-publish trigger sets both.
        check(
            'recipes_first_published_has_source_confirmed',
            sql`${table.firstPublishedAt} IS NULL OR ${table.sourceConfirmedAt} IS NOT NULL`,
        ),
        check('recipes_rating_count_nonneg', sql`${table.ratingCount} >= 0`),
        check(
            'recipes_average_rating_range',
            sql`${table.averageRating} IS NULL OR (${table.averageRating} >= 1 AND ${table.averageRating} <= 5)`,
        ),
        // The incoherent pairing (a count with no average, or an average with no count) is unrepresentable.
        check('recipes_rating_aggregate_coherent', sql`(${table.ratingCount} = 0) = (${table.averageRating} IS NULL)`),
        check(
            'recipes_author_erased_is_anonymous',
            sql`NOT ${table.authorErased}
                OR (${table.ownerId} ~ '^erased_[0-9a-f]{32}$' AND ${table.authorDisplayName} IS NULL AND ${table.authorUsername} IS NULL)`,
        ),
        check('recipes_visibility_check', sql`${table.visibility} IN ('public', 'private')`),
        check(
            'recipes_source_type_check',
            sql`source_type IN ('user_created', 'imported_public', 'imported_physical', 'imported_paid', 'commise_written')`,
        ),
        // The deprecated triple is named as raw columns in these CHECKs: they restate what the database enforces (0103), not read the
        // deprecated model fields.
        // A book or a paid site states its source kind: the legacy shape with none is never produced (0103, KTD3).
        check(
            'recipes_imported_states_its_source',
            sql`source_type NOT IN ('imported_physical', 'imported_paid') OR source_kind IS NOT NULL`,
        ),
        // The one origin column (0103): its eight values, its agreement with the triple, and a web page's link.
        check('recipes_origin_check', inArray(table.origin, [...ORIGIN_VALUES])),
        check(
            'recipes_origin_matches_triple',
            sql`origin = recipe_origin_of(source_type, source_kind, statement_kind)`,
        ),
        check('recipes_origin_web_page_has_link', sql`${table.origin} <> 'webPage' OR ${table.sourceUrl} IS NOT NULL`),
        // The vocabulary is recipe-core's, spelled once, as `recipeImports.ts` does for its own kind column.
        check('recipes_source_kind_check', inArray(table.sourceKind, [...RECIPE_SOURCE_KINDS])),
        // Every kind is paired with its label; a web copy also needs its address (0071).
        check(
            'recipes_source_kind_pairs_source_type',
            sql`${table.sourceKind} IS NULL
                OR (${table.sourceKind} = 'public_web' AND ${table.sourceType} = 'imported_public' AND ${table.sourceUrl} IS NOT NULL)
                OR (${table.sourceKind} = 'book' AND ${table.sourceType} = 'imported_physical')
                OR (${table.sourceKind} = 'paid_site' AND ${table.sourceType} = 'imported_paid')`,
        ),
        check('recipes_statement_kind_check', inArray(table.statementKind, [...RECIPE_STATEMENT_KINDS])),
        // "I wrote this" belongs only to a recipe with no source of its own (0087).
        check(
            'recipes_statement_authored_is_own',
            sql`${table.statementKind} IS DISTINCT FROM 'authored' OR (${table.sourceType} = 'user_created' AND ${table.sourceKind} IS NULL)`,
        ),
        // "From another person" is the same: it states no source, so it belongs to a cook-written recipe with no kind (0087).
        check(
            'recipes_statement_from_person_is_own',
            sql`${table.statementKind} IS DISTINCT FROM 'fromPerson' OR (${table.sourceType} = 'user_created' AND ${table.sourceKind} IS NULL)`,
        ),
        // A stated source kind is paired with the `source` statement, and only it (0087).
        check(
            'recipes_statement_kind_pairs_source_kind',
            sql`(${table.sourceKind} IS NULL) = (${table.statementKind} IS DISTINCT FROM 'source')`,
        ),
        index('idx_recipes_search_vector').using('gin', table.searchVector),
        // T118: partial owner index — every read path filters `deleted_at IS NULL`, so the plain index is
        // superseded by this partial one (created plain in 0001, redefined partial in 0002_soft_delete).
        index('idx_recipes_owner_id')
            .on(table.ownerId)
            .where(sql`${table.deletedAt} IS NULL`),
        index('idx_recipes_visibility').on(table.visibility),
        index('idx_recipes_cuisine').on(table.cuisine),
        index('idx_recipes_cloned_from').on(table.clonedFromId),
        index('idx_recipes_dietary_flags').using('gin', table.dietaryFlags),
        index('idx_recipes_tags').using('gin', table.tags),
        index('idx_recipes_public_recent')
            .on(table.visibility, table.createdAt.desc())
            .where(sql`${table.visibility} = 'public'`),
    ],
);

/** The eight values `recipes.origin` stores, from recipe-core's registry. */
export const ORIGIN_VALUES: readonly OriginValue[] = Object.values(Origin);

/** A `recipes` row as selected. */
export type RecipeRow = InferSelectModel<typeof recipes>;
/** A `recipes` row for insert. */
export type NewRecipeRow = InferInsertModel<typeof recipes>;

// ── recipe_steps: ordered instructions (FK → recipes ON DELETE CASCADE) ───────────────────────────

export const recipeSteps = pgTable(
    'recipe_steps',
    {
        id: uuid('id').primaryKey().defaultRandom(),
        recipeId: uuid('recipe_id')
            .notNull()
            .references(() => recipes.id, { onDelete: 'cascade' }),
        stepNumber: integer('step_number').notNull(),
        instruction: text('instruction').notNull(),
        // Optional per-step timer in seconds (contract `timerSeconds`); NULL = no timer.
        timerSeconds: integer('timer_seconds'),
    },
    (table) => [
        check('recipe_steps_step_number_positive', sql`${table.stepNumber} > 0`),
        check('recipe_steps_timer_seconds_positive', sql`${table.timerSeconds} IS NULL OR ${table.timerSeconds} > 0`),
        uniqueIndex('recipe_steps_recipe_step_unique').on(table.recipeId, table.stepNumber),
        index('idx_recipe_steps_recipe_id').on(table.recipeId),
    ],
);

/** A `recipe_steps` row as selected. */
export type RecipeStepRow = InferSelectModel<typeof recipeSteps>;
/** A `recipe_steps` row for insert. */
export type NewRecipeStepRow = InferInsertModel<typeof recipeSteps>;
