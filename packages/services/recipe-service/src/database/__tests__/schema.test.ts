import { describe, it, expect, expectTypeOf } from 'vitest';
import { getTableColumns, getTableName, type Table } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import {
    RecipeVisibility as RecipeCoreVisibility,
    RecipeSourceType as RecipeCoreSourceType,
    RecipeDifficulty as RecipeCoreDifficulty,
    RecipeStatus as RecipeCoreStatus,
    RecipeCollectionAddedVia as RecipeCoreCollectionAddedVia,
    RecipeVersionArchiveStatus as RecipeCoreVersionArchiveStatus,
} from '@kitchensink/recipe-core';

import * as schema from '../schema/index.js';
import {
    recipes,
    recipeSteps,
    ingredients,
    foodLookups,
    unresolvedFoods,
    recipePhotos,
    recipeRatings,
    authorHandles,
    ownerMediaKeys,
    recipeVersions,
    recipeVersionPendingArchives,
    collections,
    recipeCollections,
    accountErasureJobs,
    RECIPE_VISIBILITIES,
    RECIPE_SOURCE_TYPES,
    RECIPE_DIFFICULTIES,
    RECIPE_STATUSES,
    COLLECTION_VISIBILITIES,
    RECIPE_COLLECTION_ADDED_VIA,
    PENDING_ARCHIVE_STATUSES,
    ERASURE_JOB_STATUSES,
    analyticsEvents,
    recipeImpactSignals,
    ANALYTICS_EVENT_TYPES,
    recipeImports,
    recipeImportItems,
    recipeImportLines,
} from '../schema/index.js';
import type {
    RecipeRow,
    IngredientRow,
    RecipeVersionRow,
    CollectionRow,
    AccountErasureJobRow,
} from '../schema/index.js';

/** Sorted-array set-equality: order-independent, so array authoring order never fails the assertion. */
const expectSetEqual = (actual: readonly string[], expected: readonly string[]): void => {
    expect([...actual].sort()).toEqual([...expected].sort());
};

/** Normalize a column's SQL type (drizzle renders `numeric(8, 2)` with a space; we compare loosely). */
const sqlType = (c: PgColumn): string => c.getSQLType().replace(/\s+/g, '');

/**
 * Assert a Drizzle table's columns match the data-model.md contract EXACTLY: same set of DB column
 * names, same SQL type, same nullability. Keyed by the physical (snake_case) DB column name.
 */
function expectColumns(table: Table, expected: Record<string, { type: string; notNull: boolean }>): void {
    const cols = Object.values(getTableColumns(table)) as PgColumn[];
    const byName = new Map(cols.map((c) => [c.name, c]));

    expect([...byName.keys()].sort(), `${getTableName(table)} column set`).toEqual(Object.keys(expected).sort());

    for (const [name, spec] of Object.entries(expected)) {
        const col = byName.get(name);
        // Existence IS the check here: the set-equality assertion above already guarantees every expected
        // name is present, but this per-column lookup pinpoints exactly WHICH column is missing (with its
        // own labeled failure message) instead of only a whole-set diff, before the two shape assertions
        // below dereference `col` as a `PgColumn`.
        expect(col, `${getTableName(table)}.${name} exists`).toBeDefined();
        expect(sqlType(col as PgColumn), `${getTableName(table)}.${name} sql type`).toBe(spec.type.replace(/\s+/g, ''));
        expect((col as PgColumn).notNull, `${getTableName(table)}.${name} notNull`).toBe(spec.notNull);
    }
}

describe('recipe-service schema — D2: no local users table', () => {
    it('the schema barrel exports NO users table', () => {
        expect(Object.keys(schema)).not.toContain('users');
    });

    it('no exported Drizzle table is named "users"', () => {
        // Widened to `unknown` values first: the barrel also exports non-table members (types, the
        // custom `tsvector` column builder), so `Object.values(schema)` is a union a `v is Table`
        // predicate is not assignable to. Narrowing from `unknown` is what makes the guard legal.
        const tableNames = Object.values(schema as Record<string, unknown>)
            .filter((v): v is Table => typeof v === 'object' && v !== null && Symbol.for('drizzle:Name') in v)
            .map((t) => getTableName(t));
        expect(tableNames).not.toContain('users');
    });

    it('owner_id / created_by are VARCHAR(255) app-user ULIDs (no FK, no users table)', () => {
        expect(getTableColumns(recipes).ownerId.getSQLType()).toBe('varchar(255)');
        expect(getTableColumns(recipes).ownerId.notNull).toBe(true);
        expect(getTableColumns(recipeVersions).createdBy.getSQLType()).toBe('varchar(255)');
        expect(getTableColumns(recipeVersions).createdBy.notNull).toBe(true);
        expect(getTableColumns(collections).ownerId.getSQLType()).toBe('varchar(255)');
        expect(getTableColumns(accountErasureJobs).ownerId.getSQLType()).toBe('varchar(255)');
    });
});

describe('recipe-service schema — table contracts (T011–T014, T118, T119, T121, T122)', () => {
    it('recipes (T011 + T118 deleted_at)', () => {
        expect(getTableName(recipes)).toBe('recipes');
        expectColumns(recipes, {
            id: { type: 'uuid', notNull: true },
            owner_id: { type: 'varchar(255)', notNull: true },
            title: { type: 'text', notNull: true },
            description: { type: 'text', notNull: false },
            prep_time_minutes: { type: 'integer', notNull: true },
            cook_time_minutes: { type: 'integer', notNull: true },
            total_time_minutes: { type: 'integer', notNull: true },
            servings: { type: 'integer', notNull: true },
            // CR-001: nullable difficulty (no default) + trigger-maintained rating aggregate.
            difficulty: { type: 'text', notNull: false },
            // U34 — nullable with NO default: "the author did not say" is a first-class state, exactly as
            // for `difficulty` above. The seven-member domain is policed by `recipes_meal_type_check`, which
            // this tier cannot see — `__tests__/integration/database/recipeMealType.integration.test.ts` proves
            // the constraint is enforced against a real Postgres.
            meal_type: { type: 'text', notNull: false },
            average_rating: { type: 'numeric(3,2)', notNull: false },
            rating_count: { type: 'integer', notNull: true },
            visibility: { type: 'text', notNull: true },
            origin: { type: 'text', notNull: true },
            source_type: { type: 'text', notNull: true },
            source_kind: { type: 'text', notNull: false },
            // 0087 — what the cook stated, and when the client first said content was pasted. Both nullable, no default.
            statement_kind: { type: 'text', notNull: false },
            content_pasted_at: { type: 'timestampwithtimezone', notNull: false },
            source_url: { type: 'text', notNull: false },
            source_attribution: { type: 'text', notNull: false },
            // 0092 — when the source answer was confirmed, and whether a staff correction holds the recipe off Public.
            source_confirmed_at: { type: 'timestampwithtimezone', notNull: false },
            source_correction_hold: { type: 'boolean', notNull: true },
            cloned_from_id: { type: 'uuid', notNull: false },
            has_substantive_edit: { type: 'boolean', notNull: true },
            cuisine: { type: 'text', notNull: false },
            dietary_flags: { type: 'text[]', notNull: true },
            tags: { type: 'text[]', notNull: true },
            author_handle: { type: 'text', notNull: false },
            author_username: { type: 'text', notNull: false },
            // 0104 — marks a recipe whose cook erased their account.
            author_erased: { type: 'boolean', notNull: true },
            media_key: { type: 'uuid', notNull: true },
            // 0112 — the facts of a public version and of a cook's copy of one.
            source_record_id: { type: 'uuid', notNull: false },
            source_page_key: { type: 'text', notNull: false },
            public_credit: { type: 'text', notNull: false },
            engine_version: { type: 'text', notNull: false },
            public_attempts: { type: 'smallint', notNull: true },
            wording_hold: { type: 'boolean', notNull: true },
            // 0122 — the name of the person the recipe is from (ADR-0109).
            giver_name: { type: 'text', notNull: false },
            status: { type: 'text', notNull: true },
            // ADR-0058 — nullable: NULL exactly while the recipe has never been published. Set and kept by the 0053
            // trigger, which `tests/e2e/draftVersions.e2e.test.ts` proves against a real Postgres.
            first_published_at: { type: 'timestamp with time zone', notNull: false },
            current_version: { type: 'integer', notNull: true },
            ingredient_names_text: { type: 'text', notNull: true },
            search_vector: { type: 'tsvector', notNull: false },
            deleted_at: { type: 'timestamp with time zone', notNull: false },
            created_at: { type: 'timestamp with time zone', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('recipe_steps (T011)', () => {
        expect(getTableName(recipeSteps)).toBe('recipe_steps');
        expectColumns(recipeSteps, {
            id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            step_number: { type: 'integer', notNull: true },
            instruction: { type: 'text', notNull: true },
            timer_seconds: { type: 'integer', notNull: false },
        });
    });

    it('unresolved_foods — the cascade`s failure record (0051)', () => {
        expect(getTableName(unresolvedFoods)).toBe('unresolved_foods');
        expectColumns(unresolvedFoods, {
            id: { type: 'uuid', notNull: true },
            // The food name that FAILED to resolve — the unresolved arm's contribution to a display name.
            name: { type: 'text', notNull: true },
            // The raw phrase `name` came from. Deliberately duplicated with the LINE's `source_phrase`,
            // which is a different grain: the line's is what one cook wrote, this is what the SHARED
            // record stands for.
            source_phrase: { type: 'text', notNull: false },
            normalized_key: { type: 'text', notNull: true },
            status: { type: 'text', notNull: true },
            reason_code: { type: 'text', notNull: true },
            food_handle_id: { type: 'text', notNull: false },
            // ⛔ NOT NULL is load-bearing on the `cascade_unavailable` CHECK, not a tidy default:
            // `cardinality(NULL)` is NULL and a CHECK that evaluates to NULL is SATISFIED, so a nullable
            // column would admit the exact row that constraint refuses.
            tiers_consulted: { type: 'text[]', notNull: true },
            tiers_unavailable: { type: 'text[]', notNull: true },
            // Operator-only free text about one attempt. NEVER on the wire.
            detail: { type: 'text', notNull: false },
            attempts: { type: 'integer', notNull: true },
            first_attempted_at: { type: 'timestamp with time zone', notNull: true },
            last_attempted_at: { type: 'timestamp with time zone', notNull: true },
            // Where a food-service answer settled the failure; NULL while it stands (plan 002 R13).
            settled_lookup_id: { type: 'uuid', notNull: false },
            // The name is a whole line, kept as written (0121).
            is_whole_line: { type: 'boolean', notNull: true },
        });
    });

    it('food_lookups — the binding, carrying NO name and NO discriminator (0051)', () => {
        expect(getTableName(foodLookups)).toBe('food_lookups');
        // ⛔ THE ABSENCES ARE THE CONTRACT, and `expectColumns` asserts the column set EXACTLY, so this is
        // what fails the day somebody re-adds `name`, `kind`, `food_resolution_status`, `is_user_entered`
        // or a ranking column. The arm is READ OFF `food_id` / `food_variant_id` / `unresolved_food_id`
        // under `food_lookups_one_arm`; a discriminator would be a second statement of the same fact, and a
        // second statement can disagree with the first.
        expectColumns(foodLookups, {
            id: { type: 'uuid', notNull: true },
            // Opaque food-service ULID (003). Not a cross-DB FK — ADR-0006 — so it MAY dangle.
            food_id: { type: 'text', notNull: false },
            // The curated catalog's variant id (U20). Opaque and never a cross-DB FK, like `food_id`.
            food_variant_id: { type: 'text', notNull: false },
            unresolved_food_id: { type: 'uuid', notNull: false },
            // R20 (from 0040): the admitting AUTHOR's ULID for a PRIVATE authored food; NULL = shared.
            food_owner_id: { type: 'varchar(255)', notNull: false },
            created_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('ingredients — THE RECIPE LINE, replacing recipe_ingredients (0051)', () => {
        expect(getTableName(ingredients)).toBe('ingredients');
        expectColumns(ingredients, {
            id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            // ⛔ NOT NULL: a line cannot exist without a binding, so there is no such thing as an
            // ingredient that is neither a food nor an unresolved one. ⛔ And `ingredient_name` /
            // `is_user_entered` are ABSENT — both are DERIVED by following this column, and the exact
            // column set asserted here is what fails the day a denormalized copy is re-added.
            food_lookup_id: { type: 'uuid', notNull: true },
            // U8/R41 — NULLABLE since migration 0020: `NULL` is the ONE representation of "the source
            // stated no amount". `quantity_high` carries the upper bound of a stated range (R36).
            quantity: { type: 'numeric(10,3)', notNull: false },
            quantity_high: { type: 'numeric(10,3)', notNull: false },
            unit: { type: 'text', notNull: true },
            display_text: { type: 'text', notNull: false },
            note: { type: 'text', notNull: false },
            // U11/U14 — the RAW line the cook's source stated. NULLABLE, and the null is a STATEMENT rather
            // than missing data: it means the line was AUTHORED, not transcribed, which `decideVerification`
            // reads as `skip: 'no-source-text'`.
            source_line: { type: 'text', notNull: false },
            // ⛔ A SECOND COLUMN, and the pair must stay two. `verificationKey()` hashes the normalized
            // LINE, so merging them changes every key — and because absence of a verdict PUBLISHES
            // (migration 0023), that break would be SILENT rather than an error.
            source_phrase: { type: 'text', notNull: false },
            // ADR-0090 / migration 0072 — whether the recipe's OWNER supplied `source_line`. It, with ownership, decides
            // who is shown the text. NOT NULL with no third state: a line whose writer is unknown is false (hidden).
            source_line_transcribed_by_owner: { type: 'boolean', notNull: true },
            // U7/U11 — what the SOURCE printed, before a historical measure was restated into one the USDA
            // household-portion table carries. Without them the gate is shown `0.5 cup` beside a source
            // reading `one gill of milk` and correctly disagrees with a line we parsed RIGHT.
            stated_quantity: { type: 'numeric(10,3)', notNull: false },
            stated_quantity_high: { type: 'numeric(10,3)', notNull: false },
            stated_unit: { type: 'text', notNull: false },
            // U26/U27 — how this recipe prepares the food, and which section the line sits in. Both
            // NULLABLE, and `NULL` is the ONLY spelling of absent: a CHECK refuses `''` and whitespace-only.
            preparation: { type: 'text', notNull: false },
            group_label: { type: 'text', notNull: false },
            // ADR-0072 §5 / migration 0060 — who bound the line (a closed set, parity-tested against the SQL CHECK in
            // `importSchemaParity.test.ts`) and the bulk-import snapshot line it came from. Both NULLABLE: NULL is "no
            // recorded origin", and a recipe outlives its import.
            bound_by: { type: 'text', notNull: false },
            import_line_id: { type: 'uuid', notNull: false },
            sort_order: { type: 'integer', notNull: true },
            user_calories: { type: 'numeric(8,2)', notNull: false },
            user_protein_g: { type: 'numeric(8,2)', notNull: false },
            user_carbs_g: { type: 'numeric(8,2)', notNull: false },
            user_fat_g: { type: 'numeric(8,2)', notNull: false },
        });
    });

    it('recipe_imports — the bulk import header (0059, ADR-0072)', () => {
        expect(getTableName(recipeImports)).toBe('recipe_imports');
        expectColumns(recipeImports, {
            id: { type: 'uuid', notNull: true },
            user_id: { type: 'varchar(255)', notNull: true },
            match_mode: { type: 'text', notNull: true },
            visibility: { type: 'text', notNull: true },
            cursor_ordinal: { type: 'integer', notNull: true },
            // How many recipes the whole file holds: chunks arrive over many requests, and the cursor is done only at this.
            expected_total: { type: 'integer', notNull: true },
            review_closed_at: { type: 'timestampwithtimezone', notNull: false },
            created_at: { type: 'timestampwithtimezone', notNull: true },
            updated_at: { type: 'timestampwithtimezone', notNull: true },
        });
    });

    it('recipe_import_items — one recipe of an import (0059)', () => {
        expect(getTableName(recipeImportItems)).toBe('recipe_import_items');
        expectColumns(recipeImportItems, {
            import_id: { type: 'uuid', notNull: true },
            ordinal: { type: 'integer', notNull: true },
            // The recipe's title, kept beside the payload so the list can show it without reading the document, and so a saved
            // item still names itself after the payload is shed and its draft deleted.
            title: { type: 'text', notNull: true },
            payload: { type: 'jsonb', notNull: false },
            // Generated (0089): `octet_length(payload::text)`, so the unpaid-byte cap sums it instead of serialising payloads.
            payload_bytes: { type: 'integer', notNull: false },
            stage: { type: 'text', notNull: true },
            review: { type: 'text', notNull: true },
            parse_job_id: { type: 'uuid', notNull: false },
            // Which job the item is on: the job id is derived from (import, ordinal, generation) so a retry finds the same job.
            parse_generation: { type: 'integer', notNull: true },
            // The fence on the save claim: bumped by every write of what an item is saved FROM (statement, visibility, review mark, pick).
            decision_rev: { type: 'integer', notNull: true },
            allowance_spent_at: { type: 'timestampwithtimezone', notNull: false },
            matched_at: { type: 'timestampwithtimezone', notNull: false },
            saved_at: { type: 'timestampwithtimezone', notNull: false },
            recipe_id: { type: 'uuid', notNull: false },
            statement_kind: { type: 'text', notNull: false },
            citation: { type: 'text', notNull: false },
            source_kind: { type: 'text', notNull: false },
            visibility: { type: 'text', notNull: false },
            // What Publish needs (0076): the cook's cuisine, and the revision at which the save held the item for one.
            cuisine: { type: 'text', notNull: false },
            held_at_rev: { type: 'integer', notNull: false },
            // What the cook gives for a file that states none (0078): servings and the two times, each nullable (NULL = none given).
            servings: { type: 'integer', notNull: false },
            prep_time_minutes: { type: 'integer', notNull: false },
            cook_time_minutes: { type: 'integer', notNull: false },
            // Why the import refuses the recipe, set when the item is written (0078). Never leaves `received`.
            refusal: { type: 'text', notNull: false },
            // Why the save held the item, and the cook facts a cook-dependent hold was judged under (0082).
            held_reason: { type: 'text', notNull: false },
            held_cook_key: { type: 'text', notNull: false },
            // Unrecognised save failures in a row at this revision (0084).
            save_failures: { type: 'integer', notNull: true },
            // How the item arrived, and what the public version of its recipe has cost so far.
            channel: { type: 'text', notNull: true },
            // What the pasted page says about itself, and the wording the cook saw beside the statement (0115).
            evidence: { type: 'jsonb', notNull: false },
            statement_wording_version: { type: 'text', notNull: false },
            statement_wording_locale: { type: 'text', notNull: false },
            public_attempts: { type: 'smallint', notNull: true },
            public_writer_calls: { type: 'integer', notNull: true },
            public_writer_cost_micro_usd: { type: 'bigint', notNull: true },
            created_at: { type: 'timestampwithtimezone', notNull: true },
            updated_at: { type: 'timestampwithtimezone', notNull: true },
        });
    });

    it('recipe_import_lines — the snapshot of a match, with NO catalog food name, NO verdict and NO bound_by (0059, 0074)', () => {
        expect(getTableName(recipeImportLines)).toBe('recipe_import_lines');
        expectColumns(recipeImportLines, {
            id: { type: 'uuid', notNull: true },
            import_id: { type: 'uuid', notNull: true },
            ordinal: { type: 'integer', notNull: true },
            line_index: { type: 'integer', notNull: true },
            food_index: { type: 'integer', notNull: true },
            // The line as the file stated it, kept so the wizard and the lists can show it after the payload is shed.
            source_line: { type: 'text', notNull: true },
            line_digest: { type: 'text', notNull: true },
            judgement_digest: { type: 'text', notNull: true },
            phrase: { type: 'text', notNull: true },
            quantity: { type: 'numeric(10,3)', notNull: false },
            quantity_high: { type: 'numeric(10,3)', notNull: false },
            unit: { type: 'text', notNull: true },
            stated_quantity: { type: 'numeric(10,3)', notNull: false },
            stated_quantity_high: { type: 'numeric(10,3)', notNull: false },
            stated_unit: { type: 'text', notNull: false },
            preparation: { type: 'text', notNull: false },
            // The row the editor saves (0074's header): the cook's words, never a name food gave.
            name: { type: 'text', notNull: true },
            display_text: { type: 'text', notNull: false },
            note: { type: 'text', notNull: false },
            matched_by: { type: 'text', notNull: false },
            food_id: { type: 'text', notNull: false },
            food_variant_id: { type: 'text', notNull: false },
            rung: { type: 'text', notNull: false },
            margin: { type: 'double precision', notNull: false },
            candidates: { type: 'jsonb', notNull: true },
            verification_key: { type: 'text', notNull: false },
            // A KEY, never a verdict: where the verdict about the saved line lives (0066's header).
            saved_verification_key: { type: 'text', notNull: false },
            review: { type: 'text', notNull: false },
            picked_food_id: { type: 'text', notNull: false },
            picked_food_variant_id: { type: 'text', notNull: false },
            picked_as_written: { type: 'boolean', notNull: true },
            picked_against_digest: { type: 'text', notNull: false },
            // When a curated contradiction on this line was counted for curation review, once (0080).
            curation_reported_at: { type: 'timestampwithtimezone', notNull: false },
            created_at: { type: 'timestampwithtimezone', notNull: true },
        });
    });

    it('recipe_photos (T013)', () => {
        expect(getTableName(recipePhotos)).toBe('recipe_photos');
        expectColumns(recipePhotos, {
            id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            s3_key: { type: 'text', notNull: true },
            // The cover-thumbnail rendition key (FOLLOW-UP-CR-001-A) — nullable (a row with no copy).
            thumbnail_key: { type: 'text', notNull: false },
            // The large copy — NULL on a row written before it.
            large_key: { type: 'text', notNull: false },
            content_type: { type: 'text', notNull: true },
            size_bytes: { type: 'integer', notNull: false },
            sort_order: { type: 'integer', notNull: true },
            created_at: { type: 'timestamp with time zone', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('recipe_ratings (CR-001 / FR-013)', () => {
        expect(getTableName(recipeRatings)).toBe('recipe_ratings');
        expectColumns(recipeRatings, {
            id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            // The RATER's app-user ULID — no FK, no users table (D2), same as recipes.owner_id.
            user_id: { type: 'varchar(255)', notNull: true },
            stars: { type: 'integer', notNull: true },
            created_at: { type: 'timestamp with time zone', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('recipe_versions (T013)', () => {
        expect(getTableName(recipeVersions)).toBe('recipe_versions');
        expectColumns(recipeVersions, {
            id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            version_number: { type: 'integer', notNull: true },
            snapshot: { type: 'jsonb', notNull: true },
            base_version: { type: 'integer', notNull: false },
            s3_key: { type: 'text', notNull: false },
            created_by: { type: 'varchar(255)', notNull: true },
            change_summary: { type: 'text', notNull: false },
            editor_handle: { type: 'text', notNull: false },
            editor_username: { type: 'text', notNull: false },
            created_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('author_handles (W8-a.2 read model)', () => {
        expect(getTableName(authorHandles)).toBe('author_handles');
        expectColumns(authorHandles, {
            user_id: { type: 'varchar(255)', notNull: true },
            display_name: { type: 'text', notNull: true },
            username: { type: 'text', notNull: false },
            source_timestamp: { type: 'timestamp with time zone', notNull: true },
            erased_at: { type: 'timestamp with time zone', notNull: false },
        });
    });

    it('recipe_version_pending_archives (T121)', () => {
        expect(getTableName(recipeVersionPendingArchives)).toBe('recipe_version_pending_archives');
        expectColumns(recipeVersionPendingArchives, {
            id: { type: 'uuid', notNull: true },
            recipe_version_id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            version_number: { type: 'integer', notNull: true },
            status: { type: 'text', notNull: true },
            attempts: { type: 'integer', notNull: true },
            last_error: { type: 'text', notNull: false },
            next_attempt_at: { type: 'timestamp with time zone', notNull: true },
            sqs_message_id: { type: 'text', notNull: false },
            sqs_receipt: { type: 'text', notNull: false },
            created_at: { type: 'timestamp with time zone', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('collections (T014 + T119 source_collection_id + W5 pull provenance)', () => {
        expect(getTableName(collections)).toBe('collections');
        expectColumns(collections, {
            id: { type: 'uuid', notNull: true },
            owner_id: { type: 'varchar(255)', notNull: true },
            name: { type: 'text', notNull: true },
            description: { type: 'text', notNull: false },
            visibility: { type: 'text', notNull: true },
            source_collection_id: { type: 'uuid', notNull: false },
            // W5 Task 1: pull-refresh provenance (populated by later tasks; nullable, no default).
            last_pulled_at: { type: 'timestamp with time zone', notNull: false },
            source_owner_handle: { type: 'text', notNull: false },
            source_collection_name: { type: 'text', notNull: false },
            created_at: { type: 'timestamp with time zone', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('recipe_collections (T014 + T119 added_via)', () => {
        expect(getTableName(recipeCollections)).toBe('recipe_collections');
        expectColumns(recipeCollections, {
            collection_id: { type: 'uuid', notNull: true },
            recipe_id: { type: 'uuid', notNull: true },
            added_at: { type: 'timestamp with time zone', notNull: true },
            added_via: { type: 'text', notNull: true },
        });
    });

    it('owner_media_keys', () => {
        expect(getTableName(ownerMediaKeys)).toBe('owner_media_keys');
        expectColumns(ownerMediaKeys, {
            owner_id: { type: 'varchar(255)', notNull: true },
            media_key: { type: 'uuid', notNull: true },
        });
    });

    it('account_erasure_jobs (T122)', () => {
        expect(getTableName(accountErasureJobs)).toBe('account_erasure_jobs');
        expectColumns(accountErasureJobs, {
            id: { type: 'uuid', notNull: true },
            owner_id: { type: 'varchar(255)', notNull: true },
            status: { type: 'text', notNull: true },
            attempts: { type: 'integer', notNull: true },
            last_error: { type: 'text', notNull: false },
            // CR-002 / U3b+U3a: the durable DONATE election + the captured removed-recipe set (crash-convergence).
            publish_recipe_ids: { type: 'jsonb', notNull: false },
            removed_recipe_ids: { type: 'jsonb', notNull: false },
            removed_media_keys: { type: 'jsonb', notNull: false },
            // CR-002 / U4a (migration 0018): the R8 audit fields — who/what triggered the erasure and when
            // it was confirmed. trigger_source is NOT NULL (default 'user'); actor/confirmed_at are nullable
            // (backfilled for pre-0018 rows, always written by the app on new rows).
            trigger_source: { type: 'text', notNull: true },
            actor: { type: 'varchar(255)', notNull: false },
            confirmed_at: { type: 'timestamp with time zone', notNull: false },
            created_at: { type: 'timestamp with time zone', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });
});

describe('recipe-service schema — controlled value sets (CHECK enums)', () => {
    it('recipe visibility', () => {
        expect(RECIPE_VISIBILITIES).toEqual(['public', 'private']);
    });
    it('recipe source_type', () => {
        expect(RECIPE_SOURCE_TYPES).toEqual(['user_created', 'imported_public', 'imported_physical', 'imported_paid']);
    });
    it('collection visibility (private by default)', () => {
        expect(COLLECTION_VISIBILITIES).toEqual(['public', 'private']);
    });
    it('recipe_collections added_via provenance', () => {
        expect(RECIPE_COLLECTION_ADDED_VIA).toEqual(['manual', 'clone_seed', 'pull']);
    });
    it('pending-archive status', () => {
        expect(PENDING_ARCHIVE_STATUSES).toEqual(['pending', 'in_flight', 'failed', 'dlq']);
    });
    it('account erasure job status', () => {
        expect(ERASURE_JOB_STATUSES).toEqual(['queued', 'running', 'completed', 'failed']);
    });
});

describe('recipe-service schema — value sets are tied to @kitchensink/recipe-core (S-R5)', () => {
    // Runtime companion to the compile-time `satisfies readonly <RecipeCoreType>[]` tie on each schema
    // array: even if the `satisfies` constraint were ever loosened or bypassed, a value-set divergence
    // from recipe-core's authoritative enums is still caught HERE, at test time. Each pair below MUST
    // set-equal recipe-core's own `Object.values(...)` — never a hand-copied literal — so a rename or
    // addition in recipe-core (e.g. W8-a.3's `draft` status) fails this test the moment it's out of sync.
    it('RECIPE_VISIBILITIES set-equals recipe-core RecipeVisibility', () => {
        expectSetEqual(RECIPE_VISIBILITIES, Object.values(RecipeCoreVisibility));
    });
    it('RECIPE_SOURCE_TYPES set-equals recipe-core RecipeSourceType', () => {
        expectSetEqual(RECIPE_SOURCE_TYPES, Object.values(RecipeCoreSourceType));
    });
    it('RECIPE_DIFFICULTIES set-equals recipe-core RecipeDifficulty', () => {
        expectSetEqual(RECIPE_DIFFICULTIES, Object.values(RecipeCoreDifficulty));
    });
    it('RECIPE_STATUSES set-equals recipe-core RecipeStatus', () => {
        expectSetEqual(RECIPE_STATUSES, Object.values(RecipeCoreStatus));
    });
    it('COLLECTION_VISIBILITIES set-equals recipe-core RecipeVisibility (Collection.visibility reuses it)', () => {
        expectSetEqual(COLLECTION_VISIBILITIES, Object.values(RecipeCoreVisibility));
    });
    it('RECIPE_COLLECTION_ADDED_VIA set-equals recipe-core RecipeCollectionAddedVia', () => {
        expectSetEqual(RECIPE_COLLECTION_ADDED_VIA, Object.values(RecipeCoreCollectionAddedVia));
    });
    it('PENDING_ARCHIVE_STATUSES set-equals recipe-core RecipeVersionArchiveStatus', () => {
        expectSetEqual(PENDING_ARCHIVE_STATUSES, Object.values(RecipeCoreVersionArchiveStatus));
    });
});

describe('recipe-service schema — analytics_events + recipe_impact_signals (analytics plan U1, 0043)', () => {
    it('analytics_events (append-only fact table; anonymize-on-erase nullability)', () => {
        expect(getTableName(analyticsEvents)).toBe('analytics_events');
        expectColumns(analyticsEvents, {
            id: { type: 'bigint', notNull: true },
            event_id: { type: 'uuid', notNull: false },
            event_type: { type: 'text', notNull: true },
            user_id: { type: 'varchar(255)', notNull: false },
            recipe_id: { type: 'uuid', notNull: false },
            query_text: { type: 'text', notNull: false },
            payload: { type: 'jsonb', notNull: true },
            occurred_at: { type: 'timestamp with time zone', notNull: true },
            created_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it("recipe_impact_signals (KTD2: 015's future home — bigint lifetime counts, cook_count provisioned)", () => {
        expect(getTableName(recipeImpactSignals)).toBe('recipe_impact_signals');
        expectColumns(recipeImpactSignals, {
            recipe_id: { type: 'uuid', notNull: true },
            save_count: { type: 'bigint', notNull: true },
            view_count: { type: 'bigint', notNull: true },
            cook_count: { type: 'bigint', notNull: true },
            updated_at: { type: 'timestamp with time zone', notNull: true },
        });
    });

    it('⛔ recipe_impact_signals is VIEWER-LESS — 012-FR-024: no viewer/user column may ever exist here', () => {
        // expectColumns above already pins the whole set; this names the rule so a future "viewer_id"
        // or "user_id" column fails a test that SAYS why, not just a set diff.
        const names = Object.values(getTableColumns(recipeImpactSignals)).map((c) => (c as PgColumn).name);

        for (const name of names) {
            expect(name).not.toMatch(/viewer|user/);
        }
    });

    it('the closed v1 event vocabulary (extension is additive, per origin R8)', () => {
        expect(ANALYTICS_EVENT_TYPES).toEqual(['recipe_saved', 'recipe_viewed', 'query_outcome']);
    });
});

describe('recipe-service schema — inferred row types compile with correct nullability', () => {
    it('RecipeRow: required scalars are non-nullable; optionals are nullable', () => {
        expectTypeOf<RecipeRow['id']>().toEqualTypeOf<string>();
        expectTypeOf<RecipeRow['ownerId']>().toEqualTypeOf<string>();
        expectTypeOf<RecipeRow['title']>().toEqualTypeOf<string>();
        expectTypeOf<RecipeRow['dietaryFlags']>().toEqualTypeOf<string[]>();
        expectTypeOf<RecipeRow['currentVersion']>().toEqualTypeOf<number>();
        expectTypeOf<RecipeRow['description']>().toEqualTypeOf<string | null>();
        expectTypeOf<RecipeRow['deletedAt']>().toEqualTypeOf<Date | null>();
        expectTypeOf<RecipeRow['clonedFromId']>().toEqualTypeOf<string | null>();
    });

    it('IngredientRow / RecipeVersionRow / CollectionRow / AccountErasureJobRow compile', () => {
        // The recipe LINE (0051): bound through its lookup, and carrying no name — a name is derived (R9).
        expectTypeOf<IngredientRow['foodLookupId']>().toEqualTypeOf<string>();
        expectTypeOf<IngredientRow>().not.toHaveProperty('name');
        expectTypeOf<IngredientRow>().not.toHaveProperty('isUserEntered');
        expectTypeOf<RecipeVersionRow['snapshot']>().not.toBeNever();
        expectTypeOf<RecipeVersionRow['createdBy']>().toEqualTypeOf<string>();
        expectTypeOf<CollectionRow['sourceCollectionId']>().toEqualTypeOf<string | null>();
        expectTypeOf<AccountErasureJobRow['status']>().toBeString();
    });

    it('CollectionRow: W5 pull provenance columns are nullable', () => {
        expectTypeOf<CollectionRow['lastPulledAt']>().toEqualTypeOf<Date | null>();
        expectTypeOf<CollectionRow['sourceOwnerDisplayName']>().toEqualTypeOf<string | null>();
        expectTypeOf<CollectionRow['sourceCollectionName']>().toEqualTypeOf<string | null>();

        const fixture: Pick<CollectionRow, 'lastPulledAt' | 'sourceOwnerDisplayName' | 'sourceCollectionName'> = {
            lastPulledAt: null,
            sourceOwnerDisplayName: null,
            sourceCollectionName: null,
        };
        expect(fixture.lastPulledAt).toBeNull();

        const populated: Pick<CollectionRow, 'lastPulledAt' | 'sourceOwnerDisplayName' | 'sourceCollectionName'> = {
            lastPulledAt: new Date('2026-07-24T00:00:00.000Z'),
            sourceOwnerDisplayName: '@chef',
            sourceCollectionName: 'Weeknight Dinners',
        };
        expect(populated.sourceOwnerDisplayName).toBe('@chef');
    });
});
