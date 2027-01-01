/** @module @kitchensink/recipe-core — Shared types and Zod schemas for Commise recipe management */

import { z } from 'zod';

import { boundBySchema, type BoundBy } from './boundBy.js';
import { ingredientQuantitySchema, type IngredientQuantity } from './ingredientQuantity.js';
import {
    foodResolutionStatusSchema,
    lineResolutionStatusSchema,
    type CatalogFoodResolutionStatus,
    type LineResolutionStatus,
} from './foodResolutionStatus.js';
import { PUBLIC_VERSION_JOB_STATES } from './publicVersion/jobStates.js';
import { unresolvedFoodReasonSchema, type UnresolvedFoodReasonCode } from './unresolvedFood.js';

const idSchema = z.string().min(1);
const isoDateTimeStringSchema = z.string().datetime({ offset: true });
const nonNegativeNumberSchema = z.number().finite().nonnegative();
// A strictly-positive measure. ⚠️ This USED to be the ingredient-quantity validator, named for the
// `recipe_ingredients` `CHECK (quantity > 0)` it mirrored; U8 moved that job to `ingredientQuantitySchema`
// and its only remaining caller is `ingredientPortionSchema.gramsPerUnit` — a portion weighing nothing is
// not a portion.
const positiveNumberSchema = z.number().finite().positive();

/*
 * ⛔ A LEGACY-TOLERANT QUANTITY SCHEMA STOOD HERE AND WAS MOVED OUT. Do not reintroduce one.
 *
 * Pre-U8 `recipe_versions.snapshot` JSONB holds `quantity: 2` — a bare number — and a version is immutable
 * by design, so no migration will ever rewrite it. The first attempt at that problem accepted BOTH forms
 * here, via `z.union([ingredientQuantitySchema, z.number().transform(…)])`. The contract generator refused
 * it, correctly and by design: *"Transforms cannot be represented in JSON Schema … server-side
 * normalization is not part of the shape a caller must satisfy — move it out of the published schema and
 * into the handler."*
 *
 * It was right on the merits, not just mechanically. A caller has exactly ONE way to spell a quantity; the
 * old form is a fact about rows this system wrote years ago, and it is the SERVER's job to upgrade one on
 * the way out. That upgrade now lives at the persistence boundary where the blob enters the system —
 * `recipe-service`'s `versions/snapshotUpgrade.ts` — beside `dal/quantityColumns.ts`, which does the same
 * job for the two `numeric` columns.
 */
const positiveIntSchema = z.number().int().positive();
const nonNegativeIntSchema = z.number().int().nonnegative();

/**
 * ISO 8601 date-time string with timezone offset (for example, `2026-04-18T12:34:56.000Z`).
 */
export type IsoDateTimeString = string;

/**
 * Runtime validator for {@link IsoDateTimeString} values.
 */
export const isoDateTimeSchema = isoDateTimeStringSchema;

/**
 * Allowed recipe visibility values.
 */
export const RecipeVisibility = {
    PUBLIC: 'public',
    PRIVATE: 'private',
} as const;

/**
 * Visibility state for a recipe.
 */
export type RecipeVisibility = (typeof RecipeVisibility)[keyof typeof RecipeVisibility];

/**
 * Runtime validator for {@link RecipeVisibility}.
 */
export const recipeVisibilitySchema = z.enum([RecipeVisibility.PUBLIC, RecipeVisibility.PRIVATE]);

/**
 * Publication status of a recipe (W8-a.3 / decision 5). ORTHOGONAL to {@link RecipeVisibility}: a `draft`
 * is visible ONLY to its owner regardless of visibility (a free-tier draft is `public`, so the visibility
 * check alone would leak it). This is a SECURITY boundary — a draft is absent from every non-owner read
 * path and is not rateable (404, like a tombstone). Every existing recipe is `published` (the honest,
 * load-bearing default).
 */
export const RecipeStatus = {
    DRAFT: 'draft',
    PUBLISHED: 'published',
} as const;

/**
 * Publication state for a recipe.
 */
export type RecipeStatus = (typeof RecipeStatus)[keyof typeof RecipeStatus];

/**
 * Runtime validator for {@link RecipeStatus}.
 */
export const recipeStatusSchema = z.enum([RecipeStatus.DRAFT, RecipeStatus.PUBLISHED]);

/**
 * Allowed recipe source types.
 */
export const RecipeSourceType = {
    USER_CREATED: 'user_created',
    IMPORTED_PUBLIC: 'imported_public',
    IMPORTED_PHYSICAL: 'imported_physical',
    IMPORTED_PAID: 'imported_paid',
} as const;

/**
 * Source classification for recipe provenance.
 */
export type RecipeSourceType = (typeof RecipeSourceType)[keyof typeof RecipeSourceType];

/**
 * Runtime validator for {@link RecipeSourceType}.
 */
export const recipeSourceTypeSchema = z.enum([
    RecipeSourceType.USER_CREATED,
    RecipeSourceType.IMPORTED_PUBLIC,
    RecipeSourceType.IMPORTED_PHYSICAL,
    RecipeSourceType.IMPORTED_PAID,
]);

/**
 * What the cook said a copied recipe's source is (ADR-0072 section 9, ADR-0089): a public web page, a book, or a paid site.
 * It is stored beside the label (`sourceType`) because `imported_public` alone cannot tell a web copy (private only) from
 * the curator's public-domain text (kind absent). The ONE statement of the vocabulary: the import tables and their CHECKs
 * mirror it.
 */
export const RECIPE_SOURCE_KINDS = ['public_web', 'book', 'paid_site'] as const;

/** One source kind. */
export type RecipeSourceKind = (typeof RECIPE_SOURCE_KINDS)[number];

/** Runtime validator for {@link RecipeSourceKind}. */
export const recipeSourceKindSchema = z.enum(RECIPE_SOURCE_KINDS);

/**
 * What a client reads a source kind it does not know as. The vocabulary is OPEN on the way out (ADR-0089: "adapted" and
 * "family" wait on the owner), so a newer server's kind must not fail an installed client's whole recipe read. Every rule
 * that reads a kind treats it as the most closed one: private only, and not correctable.
 */
export const UNRECOGNISED_SOURCE_KIND = 'unrecognised';

/** A source kind as a client reads it off the wire: a known kind, or {@link UNRECOGNISED_SOURCE_KIND}. */
export type RecipeSourceKindView = RecipeSourceKind | typeof UNRECOGNISED_SOURCE_KIND;

/**
 * The tolerant wire read of a source kind: a known kind is itself, any other STRING is {@link UNRECOGNISED_SOURCE_KIND}, and
 * a value that is not a string still fails. Only the response read uses it; every request and the database stay closed.
 * A preprocess, not a transform, because the contract fingerprint describes the output side and records a transform as
 * unrepresentable (the same shape as the import's statement view).
 */
export const recipeSourceKindViewSchema = z.preprocess(
    (value) =>
        typeof value === 'string' && !(RECIPE_SOURCE_KINDS as readonly string[]).includes(value)
            ? UNRECOGNISED_SOURCE_KIND
            : value,
    z
        .enum([...RECIPE_SOURCE_KINDS, UNRECOGNISED_SOURCE_KIND])
        .describe(
            `${UNRECOGNISED_SOURCE_KIND} is client-side only: what a client reads for a kind newer than it knows. The server never sends it.`,
        ),
);

/**
 * What the cook stated about a recipe, stored as `recipes.statement_kind` (ADR-0072 section 9, ADR-0095): `authored` is "I wrote
 * this", `source` is any stated source (a web page, a book, a paid site; `source_kind` says which), and `fromPerson` is "from
 * another person" (no source kind: the recipe is the cook's own label and may not be public). `NULL` is no statement. The ONE
 * statement of the vocabulary: the database CHECK mirrors it.
 */
export const RECIPE_STATEMENT_KINDS = ['authored', 'source', 'fromPerson'] as const;

/** One statement kind. */
export type RecipeStatementKind = (typeof RECIPE_STATEMENT_KINDS)[number];

/** Runtime validator for {@link RecipeStatementKind}. Closed: every request and the database use it. */
export const recipeStatementKindSchema = z.enum(RECIPE_STATEMENT_KINDS);

/** What a reader makes of a statement kind it does not know (a newer server's). The server never sends it. */
export const UNRECOGNISED_STATEMENT_KIND = 'unrecognised';

/** A statement kind as a reader holds it: a known kind, or {@link UNRECOGNISED_STATEMENT_KIND}. */
export type RecipeStatementKindView = RecipeStatementKind | typeof UNRECOGNISED_STATEMENT_KIND;

/**
 * The tolerant wire read of a statement kind: a known kind is itself, any other STRING is {@link UNRECOGNISED_STATEMENT_KIND},
 * and a value that is not a string still fails. A preprocess, not a transform, because the contract fingerprint describes the
 * output side and records a transform as unrepresentable (the same shape as `recipeSourceKindViewSchema`).
 */
export const recipeStatementKindViewSchema = z.preprocess(
    (value) =>
        typeof value === 'string' && !(RECIPE_STATEMENT_KINDS as readonly string[]).includes(value)
            ? UNRECOGNISED_STATEMENT_KIND
            : value,
    z
        .enum([...RECIPE_STATEMENT_KINDS, UNRECOGNISED_STATEMENT_KIND])
        .describe(
            `${UNRECOGNISED_STATEMENT_KIND} is client-side only: what a client reads for a statement kind newer than it knows. The server never sends it.`,
        ),
);

/**
 * Allowed recipe difficulty values (CR-001 / FR-001b).
 */
export const RecipeDifficulty = {
    EASY: 'easy',
    MEDIUM: 'medium',
    HARD: 'hard',
} as const;

/**
 * Author-stated difficulty of a recipe.
 *
 * OPTIONAL wherever it appears: "the author did not state a difficulty" is a real state, and there is
 * no honest default for it. Consumers MUST render an absent difficulty as no badge — never as a
 * substituted or assumed value (FR-001b).
 */
export type RecipeDifficulty = (typeof RecipeDifficulty)[keyof typeof RecipeDifficulty];

/**
 * Runtime validator for {@link RecipeDifficulty}.
 */
export const recipeDifficultySchema = z.enum([RecipeDifficulty.EASY, RecipeDifficulty.MEDIUM, RecipeDifficulty.HARD]);

/**
 * When in the day a recipe is eaten (plan U34, owner ruling 2026-08-25).
 *
 * ⛔ **This is the one recipe-classification axis that is a CLOSED vocabulary, and the reason is the axis,
 * not a preference for enums.** "When do you eat this" has a finite, stable answer; the neighbouring axes do
 * not, which is why `CUISINES` (`./cuisine.ts`) is a display list behind a `z.string()` wire type and why `tags` and
 * `dietaryFlags` are `z.array(z.string().min(1))` — a cuisine nobody curated, a tag a cook invents and a diet
 * that emerges next year all have to be expressible. Closing meal type buys a filter facet that cannot rot
 * into seventeen spellings of "dinner"; closing any of the others would reject data that is simply new.
 *
 * ⛔ It is deliberately NOT "course". A dish can be a starter and a side at once and the boundary moves by
 * cuisine, so course is not a closed set and modelling it as one would force a wrong answer on the cook.
 *
 * OPTIONAL wherever it appears, exactly like {@link RecipeDifficulty}: "the author did not say" is a real
 * state and there is no honest default. Consumers render an absent meal type as no chip — never as a guess.
 */
export const RecipeMealType = {
    BREAKFAST: 'breakfast',
    BRUNCH: 'brunch',
    LUNCH: 'lunch',
    DINNER: 'dinner',
    SNACK: 'snack',
    DESSERT: 'dessert',
    DRINK: 'drink',
} as const;

/** One member of the {@link RecipeMealType} vocabulary. */
export type RecipeMealType = (typeof RecipeMealType)[keyof typeof RecipeMealType];

/**
 * The vocabulary in DISPLAY order — roughly the order of a day, which is the order a cook scans for.
 *
 * DERIVED from {@link RecipeMealType} rather than written out a second time, and asserted equal to it in both
 * directions: a hand-written copy of a list cannot detect that the list is incomplete. `satisfies` pins the
 * membership at compile time; the test pins the completeness at run time.
 */
export const RECIPE_MEAL_TYPES = [
    RecipeMealType.BREAKFAST,
    RecipeMealType.BRUNCH,
    RecipeMealType.LUNCH,
    RecipeMealType.DINNER,
    RecipeMealType.SNACK,
    RecipeMealType.DESSERT,
    RecipeMealType.DRINK,
] as const satisfies readonly RecipeMealType[];

/** Runtime validator for {@link RecipeMealType}. */
export const recipeMealTypeSchema = z.enum(RECIPE_MEAL_TYPES);

/**
 * Sort options supported by recipe search.
 */
export const RecipeSearchSortBy = {
    RELEVANCE: 'relevance',
    RECENT: 'recent',
    TITLE: 'title',
    /** Most-cloned first (W8-a.9 / FR — popularity) — ordered by how many recipes were cloned from it. */
    MOST_CLONED: 'most-cloned',
    /** Quickest first (W8-a.9) — ascending total time (prep + cook + inactive). */
    QUICKEST: 'quickest',
} as const;

/**
 * Sort key for recipe search requests.
 */
export type RecipeSearchSortBy = (typeof RecipeSearchSortBy)[keyof typeof RecipeSearchSortBy];

/**
 * Runtime validator for {@link RecipeSearchSortBy}.
 */
export const recipeSearchSortBySchema = z.enum([
    RecipeSearchSortBy.RELEVANCE,
    RecipeSearchSortBy.RECENT,
    RecipeSearchSortBy.TITLE,
    RecipeSearchSortBy.MOST_CLONED,
    RecipeSearchSortBy.QUICKEST,
]);

/**
 * Recipe-level metadata and ownership record.
 */
export interface Recipe {
    id: string;
    ownerId: string;
    title: string;
    description: string;
    prepTimeMinutes: number;
    cookTimeMinutes: number;
    totalTimeMinutes: number;
    servings: number;
    /**
     * Author-stated difficulty (FR-001b). ABSENT when the author did not state one — consumers render
     * no badge rather than substituting a default. Never fabricated, never computed.
     */
    difficulty?: RecipeDifficulty;
    /**
     * Author-stated meal type (plan U34). ABSENT when the author did not state one — consumers render no
     * chip rather than substituting a default, exactly as for {@link Recipe.difficulty}. Unlike `tags` and
     * `dietaryFlags` beside it, this is a CLOSED vocabulary; see {@link RecipeMealType} for why that is
     * defensible for this axis and for no other.
     */
    mealType?: RecipeMealType;
    visibility: RecipeVisibility;
    /**
     * Publication status (W8-a.3 / decision 5). `draft` recipes are owner-only regardless of `visibility`
     * and are excluded from every non-owner read path (search, list, community, collection-embed) and from
     * rating — a SECURITY boundary, not a display flag. Every recipe has a status (NOT NULL, default
     * `published`). On the owner's own list a `draft` renders a "Draft" badge that REPLACES the visibility
     * badge (never "Public" on a draft, which would mislead).
     */
    status: RecipeStatus;
    /**
     * When the recipe was FIRST published, ISO 8601: ABSENT until then, and set for good once it is (ADR-0058 rule 1,
     * a database trigger owns it). It is the fact a client keys "ever published" on, never `status`: a published recipe
     * set back to draft (`PATCH { status: 'draft' }`) keeps it, and every save of that recipe still makes a version.
     */
    firstPublishedAt?: IsoDateTimeString;
    sourceType: RecipeSourceType;
    /**
     * What the cook said the source is (ADR-0089), ABSENT for a recipe with no statement, the curator's public-domain
     * text included. `public_web` makes the recipe private only ({@link privateRuleOf}). The server only ever writes a kind
     * it knows; a client's wire read ({@link recipeSchema}) reads a newer one as {@link UNRECOGNISED_SOURCE_KIND}.
     */
    sourceKind?: RecipeSourceKindView;
    sourceUrl?: string;
    sourceAttribution?: string;
    clonedFromId?: string;
    hasSubstantiveEdit: boolean;
    cuisine?: string;
    dietaryFlags: string[];
    tags: string[];
    /*
     * ⛔ THERE IS DELIBERATELY NO `leadCaloriesPerServing` HERE, AND ADDING ONE BACK IS THE DRIFT.
     *
     * It was the W8-a.1 denormalization: per-serving calories recomputed at write time into
     * `recipes.lead_calories_per_serving` so list/search/collection-embed cards rendered a figure without an
     * N+1. Migration 0019 dropped the column (U10), and ADR-0021 replaced the card's figure with a DEFERRED
     * lookup — `POST /api/v1/recipes/nutrition-batch`, whose three-state union distinguishes a MEASURED zero
     * from an unaccounted recipe in a way an optional `number | undefined` structurally cannot.
     *
     * The field then survived on the DETAIL read alone, where it was `nutrition.calories` a second time
     * under a second name — two representations of one fact, with no rule for which wins and no mechanism
     * keeping them in step. That is ADR-0021's recorded "Follow-up owed", and this is it being paid: the
     * detail's figure is `RecipeDetail.nutrition`, a card's is the batch endpoint, and there is no third.
     */
    /**
     * The recipe author's display name (W8-a.2 / decision 6) — shown beside the username in the byline. DENORMALIZED
     * from the identity service's `profiles.displayName` at write time (no cross-service read); kept current by the
     * handle-sync fan-out. ABSENT when unknown — the UI renders that state rather than fabricating. Never an
     * authz/join key; `ownerId` stays that.
     */
    authorDisplayName?: string;
    /**
     * The recipe author's Clerk username — the public "@handle" byline (owner ruling 2026-10-13). Denormalized and
     * kept current exactly like {@link authorDisplayName}; ABSENT when the author has none (or was erased).
     */
    authorUsername?: string;
    currentVersion: number;
    /**
     * Mean of this recipe's ratings, 1–5 (FR-013a). READ-ONLY — maintained by a database trigger and
     * never accepted from a client; rate via `PUT /api/v1/recipes/{id}/rating`.
     *
     * ABSENT exactly when {@link ratingCount} is 0. An unrated recipe has NO average — it is never
     * reported as `0`, which would render as a genuine zero-star score.
     */
    averageRating?: number;
    /**
     * Number of ratings contributing to {@link averageRating} (FR-013a). READ-ONLY; `0` when unrated.
     */
    ratingCount: number;
    /**
     * Whether this recipe uses a premium-only capability — the "PRO" badge (FR-003a).
     *
     * DERIVED on projection from `visibility` + `sourceType`; there is NO backing column and no
     * entitlement lookup. Do NOT re-derive this in a mapper, controller, or client: the single
     * authoritative implementation is {@link usesPremiumCapability}, which the list and detail
     * projections both call. When 010 ships real entitlements, that function is the only thing that
     * changes — this field does not.
     */
    usesPremiumCapability: boolean;
    /**
     * Absolute CDN URL of the recipe's cover photo (FR-001c): the small copy of the first photo, by sort order,
     * that has one. Present on the LIST projection so a card renders without an N+1 detail fetch; also present
     * on detail.
     *
     * ABSENT when the recipe has no photo to show — never a placeholder or stock image URL.
     */
    coverPhotoUrl?: string;
    /**
     * Whether any line is bound to a food its author keeps private (ADR-0029 section 4): the recipe is private-only
     * until the food is made public. Present on the cook's OWN list (`GET /api/v1/recipes`) and absent elsewhere
     * (Discover and search do not ask), so a client may use it only on its own list.
     */
    holdsPrivateFood?: boolean;
    /**
     * Why the read rule hides this PUBLIC recipe from every reader but its owner (`hiddenReasonOf`, recipe-state). ⛔ OWNER-ONLY:
     * absent for every other viewer, for a private recipe and for a recipe nothing holds. An OPEN string on the wire, so an
     * older client reads a newer reason as "Hidden, no line" (`knownHiddenReasonOf`).
     */
    hiddenReason?: string;
    /**
     * Why this recipe cannot stay public when the account is erased (`NotKeepableReason`, recipe-state). ⛔ OWNER-ONLY, and
     * only on the owner's own list (`GET /api/v1/recipes`); absent when there is nothing to say. An OPEN string on the wire,
     * so an older client reads a newer word.
     */
    notKeepableReason?: string;
    /**
     * Soft-delete tombstone (C-007). When set, the recipe is excluded from every
     * production read path. Hard removal happens only via the user-initiated
     * GDPR erasure flow.
     */
    deletedAt?: IsoDateTimeString;
    createdAt: IsoDateTimeString;
    updatedAt: IsoDateTimeString;
}

/**
 * Which rule a recipe's Private is under (ADR-0073 section 10, amended by ADR-0077 section 6). The ONE statement of which
 * provenance labels can go private and how; the server's visibility and slot policies, and the client's Private gate,
 * all read it.
 *
 * - `slots`: private within the cook's slots, and it can go public (a recipe the cook wrote, or the curator's public-domain
 *   text).
 * - `privateOnly`: private within the cook's slots, and it can NEVER go public (a book or paid-site recipe, 004 FR-014a,
 *   or a copy of a web page the cook pasted a link for, ADR-0089).
 *
 * There is no Premium-only rule. A rule that was is the exhaustive switch the compiler now checks.
 */
export type PrivateRule = 'slots' | 'privateOnly';

/**
 * The rule a recipe's label and source kind put its Private under. Exhaustive: a new {@link RecipeSourceType} is a compile
 * error here.
 *
 * `sourceKind` is REQUIRED (`null` when the recipe has none), so every caller states which source it judges: a web copy
 * carries the same `imported_public` label as the curator's public-domain text, and only the kind tells them apart
 * (ADR-0089; ADR-0077 section 3 and ADR-0082 section 3 keep a full copy of a web page private).
 *
 * @param sourceType - The recipe's provenance label.
 * @param sourceKind - What the cook said the source is, or `null` when the recipe has no statement.
 * @returns `privateOnly` for a book or paid-site recipe or a web copy, else `slots`. Pure.
 */
export function privateRuleOf(sourceType: RecipeSourceType, sourceKind: RecipeSourceKindView | null): PrivateRule {
    // A kind this client cannot name fails closed: it offers Public for nothing whose rule it does not know.
    if (sourceKind === UNRECOGNISED_SOURCE_KIND) {
        return 'privateOnly';
    }

    switch (sourceType) {
        case RecipeSourceType.IMPORTED_PHYSICAL:
        case RecipeSourceType.IMPORTED_PAID:
            return 'privateOnly';
        case RecipeSourceType.IMPORTED_PUBLIC:
            return sourceKind === 'public_web' ? 'privateOnly' : 'slots';
        case RecipeSourceType.USER_CREATED:
            return 'slots';
    }
}

/**
 * The single authoritative derivation of the "PRO" badge (FR-003a) - whether a recipe uses a capability only a premium
 * user has. Called by BOTH the list and the detail projection so they can never disagree; never inlined elsewhere.
 *
 * Since ADR-0077 section 6 no recipe capability is Premium-only: every private recipe, an imported public-web one
 * included, uses a slot any cook has. So this is `false` for every recipe, and the field stays on the wire because
 * released clients read it. When a real entitlement returns (010), this function is the one place the rule changes.
 * This is deliberately NOT `visibility === 'private'`.
 *
 * @param _recipe - The recipe's visibility and source type (unused until a Premium-only capability exists).
 * @returns Always `false`. Pure.
 */
export function usesPremiumCapability(_recipe: Pick<Recipe, 'visibility' | 'sourceType'>): boolean {
    return false;
}

/**
 * Runtime validator for {@link Recipe}.
 */
export const recipeSchema = z.object({
    id: idSchema,
    ownerId: idSchema,
    title: z.string().min(1),
    description: z.string().default(''),
    prepTimeMinutes: nonNegativeIntSchema,
    cookTimeMinutes: nonNegativeIntSchema,
    totalTimeMinutes: nonNegativeIntSchema,
    servings: positiveIntSchema,
    difficulty: recipeDifficultySchema.optional(),
    mealType: recipeMealTypeSchema.optional(),
    visibility: recipeVisibilitySchema,
    // Publication status (W8-a.3) — NOT NULL, default 'published'; a draft is owner-only (security boundary).
    status: recipeStatusSchema,
    // Absent until the first publish, kept after (ADR-0058 rule 1) — see the `Recipe` interface above.
    firstPublishedAt: isoDateTimeStringSchema.optional(),
    sourceType: recipeSourceTypeSchema,
    sourceKind: recipeSourceKindViewSchema.optional(),
    sourceUrl: z.string().url().optional(),
    sourceAttribution: z.string().min(1).optional(),
    clonedFromId: idSchema.optional(),
    hasSubstantiveEdit: z.boolean(),
    cuisine: z.string().min(1).optional(),
    dietaryFlags: z.array(z.string().min(1)),
    tags: z.array(z.string().min(1)),
    // ⛔ No `leadCaloriesPerServing` — see the `Recipe` interface above. A card's calorie figure comes from
    // `POST /api/v1/recipes/nutrition-batch`; the detail's comes from `RecipeDetail.nutrition`.
    authorDisplayName: z.string().min(1).optional(),
    authorUsername: z.string().min(1).optional(),
    currentVersion: positiveIntSchema,
    // 1..5 mean; absent (not 0) when ratingCount is 0 — see the Recipe.averageRating docstring.
    averageRating: z.number().finite().min(1).max(5).optional(),
    ratingCount: nonNegativeIntSchema,
    usesPremiumCapability: z.boolean(),
    coverPhotoUrl: z.string().url().optional(),
    holdsPrivateFood: z.boolean().optional(),
    hiddenReason: z.string().optional(),
    notKeepableReason: z.string().optional(),
    deletedAt: isoDateTimeStringSchema.optional(),
    createdAt: isoDateTimeStringSchema,
    updatedAt: isoDateTimeStringSchema,
});

/**
 * A recipe instruction step as returned on the wire (the read projection of {@link RecipeStep} — no
 * persistence ids). `stepNumber` is the 1-based display order; `timerSeconds` is an optional inline timer.
 */
export interface RecipeStepView {
    stepNumber: number;
    instruction: string;
    timerSeconds?: number;
}

/**
 * Runtime validator for {@link RecipeStepView}.
 */
export const recipeStepViewSchema = z.object({
    stepNumber: positiveIntSchema,
    instruction: z.string().min(1),
    timerSeconds: nonNegativeIntSchema.optional(),
});

/**
 * One part of a variant's label (curated plan U9, KTD-15): which attribute it states, and the words — `cut: flat`.
 *
 * ⛔ `attribute` is an OPEN string, as food publishes it: a reader that meets an attribute it does not know still
 * shows the text. The closed vocabulary lives in food's seed format, never on this wire.
 */
export interface IngredientVariantPart {
    /** The attribute the part states, e.g. `cut` or `cookingMethod`. */
    attribute: string;
    /** The part's words, e.g. `flat`. */
    text: string;
}

/** Runtime validator for {@link IngredientVariantPart}. */
export const ingredientVariantPartSchema = z.object({
    attribute: z.string().min(1),
    text: z.string().min(1),
});

/**
 * The variant a recipe line or a picked ingredient is bound to (curated plan U9, R20): its id and its label's parts, in
 * contract order. The name a surface shows beside it is the ROOT's (R24).
 *
 * ⛔ At least one part: a variant is what its parts say, so a variant with none cannot be shown and is not
 * representable. Food sending one is a contract breach the recipe service reads as "food could not be asked".
 */
export interface IngredientVariant {
    /** Food's opaque variant id. */
    id: string;
    /** The label's parts, in contract order. */
    parts: IngredientVariantPart[];
}

/** Runtime validator for {@link IngredientVariant}. */
export const ingredientVariantSchema = z.object({
    id: idSchema,
    parts: z.array(ingredientVariantPartSchema).min(1),
});

/**
 * A recipe ingredient line as returned on the wire (the read projection of {@link RecipeIngredient}). It
 * carries exactly what the recipe-detail UI renders: the line's `name`, the `quantity`/`unit`, an optional
 * `displayText` (the food words the line shows) and `note`, and `isUserEntered` (the "user-entered" badge — a line whose name the cook
 * declared). Per-line nutrition and persistence ids stay server-side.
 */
export interface RecipeIngredientView {
    /**
     * The line's BINDING id (a `food_lookups` row, plan 002 / ADR-0045). The name is kept from when a binding
     * was a catalog row: it still identifies what the line points at, and a save sends it back unchanged.
     */
    ingredientId: string;
    /**
     * The line's name, derived at read by following its binding: the food's name from food-service, or the
     * name that failed to resolve. The recipe database stores none (plan 002 R9).
     *
     * ⛔ ABSENT exactly when {@link resolutionStatus} is one of `NAMELESS_LINE_STATUSES` (`./foodResolutionStatus.ts`): the viewer may
     * not see the food, the food is gone, or food-service could not be asked. There is no fallback name.
     */
    name?: string;
    /**
     * The LIVE ROOT the line resolves to, on root- and variant-bound lines, on detail reads only (plan 002 R46, R47;
     * curated U9). On a variant-bound line it is that variant's root; on a binding food forwarded, the root its forward
     * ends at. Absent for an unresolved line, for a line food could not name, and whenever the viewer may not see the
     * food.
     */
    foodId?: string;
    /**
     * The variant the line resolves to (curated U9, R20, R25): present exactly when the line's food is a variant —
     * bound to one, or bound to an entry food forwarded to one. Never present when the viewer may not see the food.
     */
    variant?: IngredientVariant;
    /**
     * Whether the line's root has a live variant to pick (curated U9; plan U14's `Add details`): present exactly on a
     * line that shows a root and no variant. Read from food's cached nutrition batch, so it may be stale; food
     * unavailable reads `false`.
     */
    hasVariants?: boolean;
    /**
     * Whether the line's food is private to its author or public, from food's LIVE answer on this read (ADR-0029
     * section 4) - not the capture made at bind time, which goes stale when a food is promoted. Absent on a line the
     * viewer may not see, on a declared line, and when food could not be asked.
     */
    foodVisibility?: 'private' | 'public';
    /**
     * Why an unresolved line did not resolve (plan 002 R1, R6): a machine-readable code the client renders
     * localised copy for. Present only on an unresolved line; the server never sends its own message.
     */
    unresolvedReason?: UnresolvedFoodReasonCode;
    /** What the source stated: one value, two bounds, or nothing (U8/KTD-6). Never a bare number. */
    quantity: IngredientQuantity;
    unit?: string;
    /** The food text this line SHOWS (the cook's own words); absent shows the bound food's name. Never a food name. */
    displayText?: string;
    /** A dimension the cook wrote in parentheses after the amount ("9 inch"), shown beside the food. */
    note?: string;
    /**
     * How this recipe prepares the food (plan U26) — `finely chopped`, `at room temperature`.
     *
     * ⛔ NEVER concatenated into {@link RecipeIngredientView.name}. The name is what the catalog says the
     * food IS; this is what this recipe does to it. Absent means the line states no preparation.
     */
    preparation?: string;
    /**
     * The section this line belongs to (plan U27) — `For the marinade`, `Dry ingredients`.
     *
     * ABSENT means ungrouped, and most recipes are: an ungrouped list renders FLAT, with no section chrome
     * at all. Sections are folded from CONSECUTIVE RUNS of equal labels in the stored order, so the order a
     * reader sees is always the order the author stored.
     */
    groupLabel?: string;
    /** Whether the cook declared this line's name. DERIVED from the binding, never stored (plan 002 R15). */
    isUserEntered: boolean;
    /**
     * How this LINE's food link stands (plan U14 / R15). `NEEDS_REVIEW` means the verification gate read the
     * line's raw source text against the food we resolved it to and disagreed, so this line's catalog
     * nutrition is WITHHELD from the recipe's figure.
     *
     * ⚠️ OPTIONAL, and absent is a real state rather than a default: a freeform line has no food link to
     * report on, and `0023_line_verifications.sql` is explicit that ABSENCE OF A VERDICT MEANS PUBLISH — the
     * gate runs off a queue, so an unjudged line must behave exactly as it did before the gate existed.
     *
     * ⛔ PER LINE, never the shared catalog row's status — see {@link foodResolutionStatusSchema}.
     */
    resolutionStatus?: LineResolutionStatus;
    /**
     * Who bound the line to its food (ADR-0072 §5): a confident match (`exact`, `curated`, `review`), the seeded
     * `default`, "pick the best match for me" (`autoBest`), or the cook's own pick (`cook`).
     *
     * ABSENT means no recorded origin: a line kept as written, or one written before bulk import existed. RESPONSE-ONLY —
     * no request carries it, because it is written only by the save path and carried forward by the food alone.
     */
    boundBy?: BoundBy;
    /**
     * The line exactly as the cook pasted or imported it — the text the verification gate judged — so the editor can
     * show "You wrote: …" beside a `NEEDS_REVIEW` line. ⛔ OWNER-ONLY, decided on the server by recipe-service's
     * `transcriptionDisclosure.ts`, never hidden by a client: it is verbatim copied text, and ADR-0082 §2 forbids any
     * line word for word on a public form. Absent for every other viewer, on a line with no transcription, and on a
     * line its owner did not transcribe. Never on a snapshot, a list item, or 003A's `PublicRecipeView`.
     * Response-only: the request field of the same name is create-only (ADR-0023's shape).
     */
    sourceLine?: string;
}

/**
 * Runtime validator for {@link RecipeIngredientView}.
 *
 * ⚠️ NOT `.strict()`, and `resolutionStatus` was added to it as an OPTIONAL key on purpose: a non-strict
 * object lets a client built before this field STRIP it rather than reject the whole recipe, so widening the
 * line view is backward compatible in a way that widening a `.strict()` member never is.
 */
export const recipeIngredientViewSchema = z.object({
    ingredientId: idSchema,
    // Optional (plan 002 R9), and `.min(1)` so absent stays the one spelling of "no name".
    name: z.string().min(1).optional(),
    foodId: idSchema.optional(),
    variant: ingredientVariantSchema.optional(),
    hasVariants: z.boolean().optional(),
    foodVisibility: z.enum(['private', 'public']).optional(),
    unresolvedReason: unresolvedFoodReasonSchema.optional(),
    quantity: ingredientQuantitySchema,
    unit: z.string().min(1).optional(),
    displayText: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
    // U26/U27 — `.min(1)` and NO maximum, matching `displayText` above and for the same two reasons: `''` would be
    // a response no client can read back, and a response must be able to carry a value persisted before the
    // request-side bound existed (the `recipeIngredientDisplayTextSchema` precedent). The bounds live on the
    // REQUEST schemas in `recipeRequestBounds.ts`.
    preparation: z.string().min(1).optional(),
    groupLabel: z.string().min(1).optional(),
    isUserEntered: z.boolean(),
    resolutionStatus: lineResolutionStatusSchema.optional(),
    // ADR-0072 §5 — who bound the line. Response-only and optional, so an older client strips it rather than rejecting the recipe.
    boundBy: boundBySchema.optional(),
    // Owner-only and response-only; see the interface doc. `.min(1)` so absent stays the one spelling of "none".
    sourceLine: z.string().min(1).optional(),
});

/**
 * A recipe WITH its cookable content: the {@link Recipe} metadata PLUS the composed `ingredients` and
 * `steps`. This is what the single-recipe read paths return (`GET /api/v1/recipes/{id}`, create, update,
 * clone, restore) — everything a cook needs to follow the recipe. List/search/collection endpoints
 * return the lighter {@link Recipe} metadata (no per-item content).
 */
/**
 * Estimated PER-SERVING nutrition for a recipe (FR-007). Summed from each ingredient line — a line's
 * user-entered override (FR-007a) when present, otherwise the food-database per-100g values scaled by the
 * line's mass — then divided by servings. `isComplete` is `false` when any line could not be fully
 * accounted (a food still resolving, a freeform line with no nutrition, or a non-mass unit whose gram
 * weight is not known); the UI shows the estimate with a "partial" caveat rather than a false-precise total.
 */
export interface RecipeNutrition {
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    isComplete: boolean;
    /**
     * Present when at least one contributing line stated a RANGE, naming the bound the figure was taken
     * from (R38) — the sibling of R35's historical-unit marker, `HistoricalUnitConversion` in
     * `@kitchensink/cookbook-import`'s `unitEquivalence.ts`.
     *
     * ⚠️ A sibling in SHAPE, not in placement. That marker is produced at IMPORT time by a tool and is
     * deliberately NOT on this RESPONSE wire, but it is not absent from every wire and every column: migration
     * 0027 persists the pair the source printed on `recipe_ingredients`, and it rides the CREATE request,
     * because U11's verification gate reads it (a gate shown `0.5 cup` beside a source reading `one gill of
     * milk` disagrees with a line we parsed correctly). See `RangeDerivedBound` in `nutrition.ts` — and do not
     * add a historical-unit provenance field here to "match" it. `RecipeIngredient` (the snapshot line) carries no `sourceLine` either, and the stated
     * measure stays write-side provenance the gate reads. The source line alone is returned, to its owner only, as
     * `RecipeIngredientView.sourceLine`, decided once by recipe-service's `transcriptionDisclosure.ts`; that is no
     * reason to put the stated measure on the wire.
     *
     * ⚠️ Load-bearing honesty, not decoration. A total computed from `2 cups` when the line read
     * `2 to 3 cups` is up to a third under and is otherwise indistinguishable from an exact one. Absent
     * means no range was collapsed; there is no "not applicable" value, because the presence of the field
     * IS the disclosure.
     */
    rangeDerivedBound?: 'low' | 'high';
}

/**
 * Runtime validator for {@link RecipeNutrition}.
 */
export const recipeNutritionSchema = z.object({
    calories: nonNegativeNumberSchema,
    proteinG: nonNegativeNumberSchema,
    carbsG: nonNegativeNumberSchema,
    fatG: nonNegativeNumberSchema,
    isComplete: z.boolean(),
    rangeDerivedBound: z.enum(['low', 'high']).optional(),
});

/**
 * Whether a nutrition reading rests on food data fetched for THIS read, or on the recipe service's cached copy
 * served because the food service could not be reached (KTD-3b: "serve stale, MARKED").
 *
 * ONE vocabulary for every wire that marks it — the recipe detail and the deferred nutrition batch — so a card
 * and the detail it opens can never spell the same fact two ways.
 */
export const nutritionFreshnessSchema = z.enum(['fresh', 'stale']);

/** See {@link nutritionFreshnessSchema}. */
export type NutritionFreshness = z.infer<typeof nutritionFreshnessSchema>;

/**
 * The per-serving nutrition a recipe DETAIL read serves: the computed {@link RecipeNutrition} plus how current
 * the food data under it is.
 *
 * ⛔ A DETAIL-ONLY type, deliberately not a field on {@link RecipeNutrition}. `freshness` describes one READ of
 * food data; `computeRecipeNutrition` is a pure function over lines that the recipe editor's running total
 * also calls, with no food lookup behind it — so putting the field on the shared type would make the editor
 * invent a `'fresh'` it has no evidence for.
 *
 * ⛔ REQUIRED. An optional marker's absence would read as "current", which is exactly the defect it closes: a
 * cached figure served during a food outage, reported as if it had just been fetched.
 */
export interface RecipeDetailNutrition extends RecipeNutrition {
    freshness: NutritionFreshness;
}

/**
 * Runtime validator for {@link RecipeDetailNutrition}. `freshness` MUST be in the zod: the base schema is
 * non-strict, so a client parsing without this line would silently STRIP the marker.
 *
 * ⚠️ DEPLOY ORDER — the SERVICE ships before its clients. A required field is safe in one direction only: an
 * older client talking to a newer service drops the unknown key, but a newer client talking to an older service
 * fails every detail parse. It is the wire's form of ADR-0035's expand-first rule.
 */
export const recipeDetailNutritionSchema = recipeNutritionSchema.extend({ freshness: nutritionFreshnessSchema });

/**
 * The recipe's folded lifetime action counts (ADR-0030 §8's count-serving arm; owner instruction
 * 2026-09-01) — read from `recipe_impact_signals`, the delta-fold projection 015's recognition will
 * also consume. LIFETIME and never-decrementing by construction (KD6): not on unsave, not on account
 * erasure, not on retention. Author self-actions COUNT (KD6 as written; OQ2's revision path, if ever
 * wanted, is capture-time filtering — the folded table is deliberately actor-blind, 012-FR-024).
 * `cookCount` is deliberately absent until 015 ships the affordance — a new field then is additive.
 */
export interface RecipeImpact {
    /** Distinct new collection memberships, lifetime (the created-flag rule: replays never count). */
    saveCount: number;
    /** Detail reads, lifetime (server-observed at the detail handler only). */
    viewCount: number;
}

/** Runtime validator for {@link RecipeImpact}. */
export const recipeImpactSchema = z.object({
    saveCount: nonNegativeIntSchema,
    viewCount: nonNegativeIntSchema,
});

export interface RecipeDetail extends Recipe {
    ingredients: RecipeIngredientView[];
    steps: RecipeStepView[];
    /** The recipe's photos in display order (empty until any are uploaded), embedded for a one-round-trip detail. */
    photos: RecipePhoto[];
    /**
     * Estimated per-serving nutrition (FR-007), with an `isComplete` flag when any line is unaccounted and a
     * `freshness` marker when the food data under it was served from cache.
     */
    nutrition: RecipeDetailNutrition;
    /**
     * The VIEWER's OWN rating of this recipe, 1–5 (FR-013). Per-viewer and READ-ONLY — deliberately DISTINCT
     * from {@link Recipe.averageRating}, which is the COMMUNITY score and remains the displayed social-proof
     * value: `viewerRating` is the rating INPUT's pre-selected state, `averageRating` is the DISPLAY. Lets the
     * rating control pre-select the viewer's existing stars and reveal remove-on-load without a second request.
     *
     * ABSENT when the viewer has not rated the recipe (and inherently absent on the viewer's OWN recipe — an
     * owner cannot rate their own). Never `0`: an unrated viewer has no stars, not a zero-star rating. Detail
     * projection ONLY (`GET /api/v1/recipes/{id}` and the rating write's detail response); never on the lighter
     * list/search {@link Recipe} projection, which carries only the community score.
     */
    viewerRating?: number;
    /**
     * What the cook stated about the recipe (`authored` for "I wrote this", `source` for a stated web page, book or paid
     * site, `fromPerson` for "From another person", which no cook write changes or clears), ABSENT when nothing was stated. ⛔ OWNER-ONLY, like the two flags below: it is the cook's own attestation, and
     * it is never sent to anyone else. A client reads a newer server's kind as `unrecognised`.
     */
    statementKind?: RecipeStatementKindView;
    /**
     * Whether Public is refused for this recipe because a third-party source was once stated for it (`sourceConflictOf`).
     * ⛔ OWNER-ONLY and ABSENT for every other viewer: it would reveal that a source was once stated, even after the cook
     * cleared it. The Public card shows a refusal, with no promise of a review.
     */
    publicNeedsCheck?: boolean;
    /**
     * Whether the cook must still say "I wrote this" before this recipe may be left published and Public
     * (`statementRequiredOf`). ⛔ OWNER-ONLY and ABSENT for every other viewer, for the same reason as `publicNeedsCheck`.
     */
    publicNeedsStatement?: boolean;
    /**
     * Whether the cook's answer to "where is this recipe from" is confirmed, so only Commise can change it (ADR-0100).
     * ⛔ OWNER-ONLY and ABSENT for every other viewer; an absent value reads as `false`.
     */
    sourceConfirmed?: boolean;
    /**
     * Whether a staff correction holds this recipe off Public (ADR-0100). ⛔ OWNER-ONLY and ABSENT for every other viewer; an
     * absent value reads as `false`.
     */
    sourceCorrected?: boolean;
    /** Who a public version is credited to, and the free page it was written from. ABSENT or `null` when there is neither. */
    credit?: RecipeCredit | null;
    /** The source record the copy guard reads. ⛔ OWNER-ONLY and ABSENT for every other viewer. */
    sourceRecordId?: string | null;
    /** Whether a source record exists to share a public version from. ⛔ OWNER-ONLY and ABSENT for every other viewer. */
    hasSourceRecord?: boolean;
    /** The latest writing job of this recipe, or `null` for none. ⛔ OWNER-ONLY and ABSENT for every other viewer. */
    publicVersionJob?: PublicVersionJobView | null;
    /**
     * Present only when the owner reads as erased; the read then carries no author name. A client reads a newer
     * server's kind as absent.
     */
    author?: FormerAuthor;
    /**
     * On a CLONE response only — how many lines KEPT their binding to a food the cloner may not see (plan 002:
     * a clone no longer unbinds them, so each reads `RESOLVED_UNAVAILABLE` with no name). The one-time clone
     * banner's number. Absent on every other read and on a clone with no such line.
     */
    clonePrivateFoodLineCount?: number;
    /**
     * The folded lifetime counts (ADR-0030 §8) — DETAIL reads only. ABSENT means UNKNOWN (an analytics
     * read failure, degraded rather than failing the detail; or a pre-counts server) — a fresh recipe
     * is `{ saveCount: 0, viewCount: 0 }`, never an absent field. ⚠️ The served figure typically
     * excludes the very view that fetched it: view capture is fire-and-forget AFTER the read.
     */
    impact?: RecipeImpact;
}

// NB: `recipeDetailSchema` is defined AFTER `recipePhotoSchema` (below) — it references it, and a `const`
// is not hoisted, so defining it here would hit the temporal dead zone at module load.

/**
 * A numbered instruction line within a recipe. `stepNumber` is server-assigned
 * (1-based ordering); `timerSeconds` is an optional inline timer for the step.
 */
export interface RecipeStep {
    id: string;
    recipeId: string;
    stepNumber: number;
    instruction: string;
    timerSeconds?: number;
}

/**
 * Runtime validator for {@link RecipeStep}.
 */
export const recipeStepSchema = z.object({
    id: idSchema,
    recipeId: idSchema,
    stepNumber: positiveIntSchema,
    instruction: z.string().min(1),
    timerSeconds: nonNegativeIntSchema.optional(),
});

/**
 * Canonical ingredient definition, optionally enriched with nutrition per 100g.
 *
 * Nutrition is backed by the source-agnostic food service (003) via its typed
 * client (`@kitchensink/food-service-client`); foods are referenced by the food
 * service's internal id (`foodId`), and resolution is asynchronous. The
 * food↔ingredient link is owned by 001.
 */
/**
 * A household-measure portion for an ingredient, normalized to grams PER ONE unit (e.g. `{ unit: 'cup',
 * gramsPerUnit: 125 }`). Derived from the food service's portions when a food resolves; used to convert a
 * recipe line measured in a volumetric/count unit (cup/tbsp/clove) into grams for nutrition scaling.
 */
export interface IngredientPortion {
    /** The normalized measure unit (lower-case, singular, abbreviations expanded — e.g. `tablespoon`). */
    unit: string;
    /** Grams for ONE of `unit`. */
    gramsPerUnit: number;
}

/**
 * Runtime validator for {@link IngredientPortion}.
 */
export const ingredientPortionSchema = z.object({
    unit: z.string().min(1),
    gramsPerUnit: positiveNumberSchema,
});

export interface Ingredient {
    id: string;
    name: string;
    /**
     * Opaque reference to the food service's internal id (ULID) for the golden
     * food record backing this ingredient. Never a source-specific external
     * identifier, and never a cross-DB foreign key — the food service (003) is
     * source-agnostic and owns its own store; 001 holds only this opaque
     * reference.
     */
    foodId?: string;
    /**
     * The variant this ingredient is bound to (curated U9): present when the picked or resolved food is a variant, in
     * which case {@link foodId} is that variant's root.
     */
    variant?: IngredientVariant;
    /**
     * Async resolution state of {@link foodId} in the food service. Present only
     * for database-backed ingredients (a {@link foodId} is set); absent for
     * user-entered ingredients that carry no food reference.
     *
     * ⛔ The CATALOG subset, so `NEEDS_REVIEW` cannot be assigned here — a verification verdict is about ONE
     * recipe line, and this is a shared, ownerless row. See {@link CatalogFoodResolutionStatus}.
     */
    foodResolutionStatus?: CatalogFoodResolutionStatus;
    isUserEntered: boolean;
    caloriesPer100g?: number;
    proteinGPer100g?: number;
    carbsGPer100g?: number;
    fatGPer100g?: number;
    /** Household-measure portions (normalized to grams-per-unit) — populated when the food resolves. */
    portions?: IngredientPortion[];
    createdAt: IsoDateTimeString;
}

/**
 * Runtime validator for {@link Ingredient}.
 */
export const ingredientSchema = z.object({
    id: idSchema,
    name: z.string().min(1),
    foodId: idSchema.optional(),
    variant: ingredientVariantSchema.optional(),
    foodResolutionStatus: foodResolutionStatusSchema.optional(),
    isUserEntered: z.boolean(),
    caloriesPer100g: nonNegativeNumberSchema.optional(),
    proteinGPer100g: nonNegativeNumberSchema.optional(),
    carbsGPer100g: nonNegativeNumberSchema.optional(),
    fatGPer100g: nonNegativeNumberSchema.optional(),
    portions: z.array(ingredientPortionSchema).optional(),
    createdAt: isoDateTimeStringSchema,
});

/**
 * Ingredient line item linked to a recipe, including optional user-provided nutrition.
 *
 * These are the canonical DOMAIN field names. The REST wire schema
 * (`RecipeIngredient` in `api.openapi.yaml`) exposes a subset under shorter
 * names — the mapping is: domain `ingredientName` ↔ wire `name`, domain
 * `displayText` ↔ wire `displayText`. `quantity`/`unit`/`ingredientId` are shared.
 */
export interface RecipeIngredient {
    id: string;
    recipeId: string;
    ingredientId: string;
    /** What the source stated: one value, two bounds, or nothing (U8/KTD-6). Never a bare number. */
    quantity: IngredientQuantity;
    unit: string;
    /** The food text this line shows (wire field + column: `displayText` / `display_text`). ⛔ Not a preparation — see {@link preparation}. */
    displayText?: string;
    /** A dimension the cook wrote in parentheses after the amount (wire field + column: `note`). Shown beside the food. */
    note?: string;
    /**
     * How this recipe prepares the food (plan U26; wire field: `preparation`, column `preparation`).
     *
     * Carried on the SNAPSHOT shape as well as the view, because a version that cannot restore a
     * preparation silently strips it on restore — the same data loss `sourceLine` had before it was noticed
     * in `toResolvedIngredientLine`.
     */
    preparation?: string;
    /** The section this line belongs to (plan U27; wire field + column: `groupLabel` / `group_label`). */
    groupLabel?: string;
    sortOrder: number;
    /**
     * The line's name as the SAVING cook could see it, frozen into the version (plan 002 R52). A version is
     * history, so a frozen name is not a stored food name in the sense R9 forbids. Absent when the saving cook
     * could not see one (a food they may not read, or food-service unreachable at save).
     */
    ingredientName?: string;
    /**
     * The line's variant parts as the saving cook could see them, frozen into the version beside
     * {@link ingredientName} (curated U9). History, like the name: a restore re-resolves through the binding and never
     * reads them back as a binding. Absent for a line with no variant.
     */
    variantParts?: IngredientVariantPart[];
    /** Whether the cook declared this line's name, frozen at save. */
    isUserEntered: boolean;
    /** The name is a whole line kept as written, frozen at save so a restore declares it with the same mark. */
    isWholeLine?: boolean;
    userCalories?: number;
    userProteinG?: number;
    userCarbsG?: number;
    userFatG?: number;
}

/**
 * Runtime validator for {@link RecipeIngredient}.
 */
export const recipeIngredientSchema = z.object({
    id: idSchema,
    recipeId: idSchema,
    ingredientId: idSchema,
    quantity: ingredientQuantitySchema,
    // NOT `.min(1)`: `recipe_ingredients.unit` is a NOT NULL column whose "unitless" value is the EMPTY
    // STRING ("2 eggs", "1 lemon" — the create/update DTO's `unit` is optional and the service persists
    // `line.unit ?? ''`), and the version snapshot copies the column verbatim. A non-empty constraint here
    // rejected the service's own output, so the ENTIRE version-history list failed client-side parsing for
    // any recipe carrying a unitless line — see `recipe.types.test.ts`'s version-contract suite.
    unit: z.string(),
    displayText: z.string().min(1).optional(),
    // `aggregateToSnapshot` freezes the note and the restorer reads it back; unnamed here, a parse strips it.
    note: z.string().min(1).optional(),
    // U26/U27 — same `.min(1)`, no-maximum reasoning as the view schema above.
    preparation: z.string().min(1).optional(),
    groupLabel: z.string().min(1).optional(),
    sortOrder: nonNegativeIntSchema,
    ingredientName: z.string().min(1).optional(),
    variantParts: z.array(ingredientVariantPartSchema).min(1).optional(),
    isUserEntered: z.boolean(),
    isWholeLine: z.boolean().optional(),
    userCalories: nonNegativeNumberSchema.optional(),
    userProteinG: nonNegativeNumberSchema.optional(),
    userCarbsG: nonNegativeNumberSchema.optional(),
    userFatG: nonNegativeNumberSchema.optional(),
});

/**
 * Per-recipe photo cap (data-model.md / T035) — the single source shared by the server DAL
 * (`recipe-service/src/photos/dal/photos.dal.ts`, which enforces it as `MAX_PHOTOS_EXCEEDED`) and the
 * client photo manager (`@commise/features-recipes`'s `isAtPhotoCap`, which hides the add control at cap).
 */
export const MAX_RECIPE_PHOTOS = 10;

/**
 * The hard per-photo upload size bound: 5 MB (REQ-009/REQ-011). Single source shared by the server's
 * presign/confirm bound (`recipe-service/src/photos/photos.service.ts`'s `MAX_UPLOAD_BYTES`, which
 * re-exports this constant rather than declaring its own literal) and the client's pre-transmission size
 * guard (`@commise/features-recipes`'s `validatePhotoFile`, REQ-011) — identical knowledge on both sides,
 * so it lives in exactly one place.
 */
export const MAX_RECIPE_PHOTO_UPLOAD_BYTES = 5 * 1024 * 1024;

/**
 * The canonical recipe-photo MIME allowlist per REQ-012/REQ-013 — the SINGLE source of truth shared by
 * the CLIENT'S pre-transmission guard (`@commise/features-recipes`'s `validatePhotoFile`, REQ-012) and the
 * SERVER'S magic-byte revalidation allowlist (`recipe-service/src/photos/photos.service.ts`'s
 * `ALLOWED_UPLOAD_CONTENT_TYPES`, REQ-013) — both re-export/consume this constant so the two can never
 * silently drift apart again.
 *
 * HEIC/HEIF are deliberately EXCLUDED, even though the original spec draft (REQ-012/REQ-013 as first
 * written) named all five types: the server's photo pipeline cannot actually deliver them end to end.
 * `file-type` DOES recognize HEIC/HEIF magic bytes, but the recipe-service's installed `sharp` build's
 * `heif` codec decodes AVIF only — it has no HEVC/H.265 decoder (that codec is patent-encumbered and not
 * bundled in prebuilt `sharp`/libvips binaries) — so a real iPhone HEIC upload would pass magic-byte
 * detection and then could not be copied. Rather than let the client accept a format the
 * server would only ever accept and then refuse (a real client/server divergence), HEIC/HEIF support
 * is deferred; see `specs/001-commise-recipe-app/v-model/waivers.md` WAV-001. Widen this list (and the
 * matching `image-content-type` detector) only once the pipeline is verified to genuinely decode + rewrite
 * HEIC/HEIF end to end.
 */
export const ALLOWED_RECIPE_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

/** One of the {@link ALLOWED_RECIPE_PHOTO_MIME_TYPES} the client's pre-transmission guard accepts. */
export type AllowedRecipePhotoMimeType = (typeof ALLOWED_RECIPE_PHOTO_MIME_TYPES)[number];

/**
 * Image asset metadata for a recipe photo. A saved photo is the uploaded object and two copies the server made
 * from it, with no processing lifecycle (data-model.md / T035). The server resolves
 * the full CDN `url` for the object (clients never concatenate a base + key), and `order` is the 1-based
 * display position within the recipe's photos (1…{@link MAX_RECIPE_PHOTOS}).
 */
export interface RecipePhoto {
    id: string;
    recipeId: string;
    /** The object key of the file that {@link RecipePhoto.url} opens: a copy the server made, never the upload. */
    key: string;
    /** The fully-resolved CDN URL the client renders: the large copy, else the small one. */
    url: string;
    /** The content type of the file that {@link RecipePhoto.url} opens. */
    contentType: string;
    /** 1-based display order within the recipe's photos. */
    order: number;
    createdAt: IsoDateTimeString;
}

/**
 * Runtime validator for {@link RecipePhoto}.
 */
export const recipePhotoSchema = z.object({
    id: idSchema,
    recipeId: idSchema,
    key: z.string().min(1),
    url: z.string().url(),
    contentType: z.string().min(1),
    order: positiveIntSchema,
    createdAt: isoDateTimeStringSchema,
});

/** What the reading of a source page says about it; `recipe_source_records.classification` holds the same list. */
export const SOURCE_CLASSIFICATIONS = ['open', 'thirdParty', 'paid'] as const;

/** The names of the cook a public version credits. At least one of them is not blank. */
export const creditCookSchema = z
    .object({ displayName: z.string().min(1).nullable(), username: z.string().min(1).nullable() })
    .refine((cook) => [cook.displayName, cook.username].some((name) => name !== null && name.trim() !== ''), {
        message: 'a credited cook has at least one name',
    });

/** See {@link creditCookSchema}. */
export type CreditCook = z.infer<typeof creditCookSchema>;

/**
 * The credit of a public version. `checker` is `null` when no name is shown to this reader, and `basedOn` is `null` when
 * no site is named.
 */
export const recipeCreditSchema = z.object({
    checker: creditCookSchema.nullable(),
    basedOn: z.object({ domain: z.string().min(1), url: z.url({ protocol: /^https?$/u }) }).nullable(),
});

/** See {@link recipeCreditSchema}. */
export type RecipeCredit = z.infer<typeof recipeCreditSchema>;

/** Whether a value is a word that a closed list does not have. Pure. */
export const isNewWord = (value: unknown, words: readonly string[]): boolean =>
    typeof value === 'string' && !words.includes(value);

/**
 * A writing job's state as a RESPONSE reads it. A state that a newer server adds reads as `unrecognised`, never as an
 * error: a job is there, and an older app must not start a second one. The server never sends `unrecognised`.
 */
export const publicVersionJobStateViewSchema = z.preprocess(
    (value) => (isNewWord(value, PUBLIC_VERSION_JOB_STATES) ? 'unrecognised' : value),
    z.enum([...PUBLIC_VERSION_JOB_STATES, 'unrecognised']),
);

/** A writing job as a recipe and an import item name it. */
export const publicVersionJobViewSchema = z.object({ jobId: z.uuid(), state: publicVersionJobStateViewSchema });

/** See {@link publicVersionJobViewSchema}. */
export type PublicVersionJobView = z.infer<typeof publicVersionJobViewSchema>;

/** The one author fact the recipe read states: the owner reads as erased. */
export const formerAuthorSchema = z.object({ kind: z.literal('former') });

/** See {@link formerAuthorSchema}. */
export type FormerAuthor = z.infer<typeof formerAuthorSchema>;

/** Whether a value is an author of a kind this contract does not know. Pure. */
const isLaterAuthor = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    value.kind !== formerAuthorSchema.shape.kind.value;

/**
 * Runtime validator for {@link RecipeDetail}. Defined here (after {@link recipePhotoSchema}) so its
 * `photos` reference resolves — a `const` is not hoisted, so it cannot sit next to the interface above.
 */
export const recipeDetailSchema = recipeSchema.extend({
    ingredients: z.array(recipeIngredientViewSchema),
    steps: z.array(recipeStepViewSchema),
    photos: z.array(recipePhotoSchema),
    nutrition: recipeDetailNutritionSchema,
    // 1..5 whole stars; absent (never 0) when the viewer has not rated — see the RecipeDetail.viewerRating
    // docstring. The schema is non-strict, so without this line the client would silently STRIP the field.
    viewerRating: z.number().int().min(1).max(5).optional(),
    // The owner-only statement facts — see the interface docstring. Non-strict schema: without these lines a client would STRIP them.
    statementKind: recipeStatementKindViewSchema.optional(),
    publicNeedsCheck: z.boolean().optional(),
    publicNeedsStatement: z.boolean().optional(),
    sourceConfirmed: z.boolean().optional(),
    sourceCorrected: z.boolean().optional(),
    credit: recipeCreditSchema.nullable().optional(),
    sourceRecordId: z.uuid().nullable().optional(),
    hasSourceRecord: z.boolean().optional(),
    publicVersionJob: publicVersionJobViewSchema.nullable().optional(),
    author: z
        .preprocess((value) => (isLaterAuthor(value) ? undefined : value), formerAuthorSchema.optional())
        .optional(),
    // U13 — see the interface docstring. Non-strict schema: without this line a client would STRIP it.
    clonePrivateFoodLineCount: nonNegativeIntSchema.optional(),
    // ADR-0030 §8 — same stripping hazard as the two lines above; absent = UNKNOWN, zeros = never.
    impact: recipeImpactSchema.optional(),
});

/**
 * Immutable content snapshot stored for each recipe version.
 */
export interface RecipeSnapshot {
    version: number;
    title: string;
    description: string;
    steps: RecipeStep[];
    ingredients: RecipeIngredient[];
    servings: number;
    prepTimeMinutes: number;
    cookTimeMinutes: number;
}

/**
 * Runtime validator for {@link RecipeSnapshot}.
 */
export const recipeSnapshotSchema: z.ZodType<RecipeSnapshot> = z.object({
    version: positiveIntSchema,
    title: z.string().min(1),
    description: z.string().default(''),
    steps: z.array(recipeStepSchema),
    ingredients: z.array(recipeIngredientSchema),
    servings: positiveIntSchema,
    prepTimeMinutes: nonNegativeIntSchema,
    cookTimeMinutes: nonNegativeIntSchema,
});

/**
 * Version history record for a recipe, including snapshot storage metadata.
 */
export interface RecipeVersion {
    id: string;
    recipeId: string;
    versionNumber: number;
    snapshot: RecipeSnapshot;
    baseVersion?: number;
    s3Key?: string;
    createdBy: string;
    changeSummary?: string;
    /**
     * The version editor's display name (W8-a.2 / decision 6) — the "by @handle" the version-history
     * attribution renders. DENORMALIZED from `profiles.displayName` at write time and kept current by the
     * handle-sync fan-out (a mutable column, NOT frozen in the snapshot). ABSENT for a pre-feature version;
     * the editor is `createdBy` (the ULID), always the authoritative identity.
     */
    editorDisplayName?: string;
    /** The version editor's Clerk username, kept current like {@link editorDisplayName}; absent when none. */
    editorUsername?: string;
    createdAt: IsoDateTimeString;
}

/**
 * Runtime validator for {@link RecipeVersion}.
 */
export const recipeVersionSchema = z.object({
    id: idSchema,
    recipeId: idSchema,
    versionNumber: positiveIntSchema,
    snapshot: recipeSnapshotSchema,
    baseVersion: positiveIntSchema.optional(),
    s3Key: z.string().min(1).optional(),
    createdBy: idSchema,
    changeSummary: z.string().min(1).optional(),
    editorDisplayName: z.string().min(1).optional(),
    editorUsername: z.string().min(1).optional(),
    createdAt: isoDateTimeStringSchema,
});

/**
 * One side of a version conflict (W8-a.5) — a full content snapshot at a version, plus its identifying
 * metadata. Used for BOTH the `base` (the version the client edited from) and the `server` (the current
 * winning version) so the conflict UI can 3-way merge without a second round-trip.
 */
export interface VersionConflictSide {
    /** The version number this snapshot is at. */
    versionNumber: number;
    /** When this version was written (ISO-8601). */
    updatedAt: IsoDateTimeString;
    /** The full recipe content at this version. */
    snapshot: RecipeSnapshot;
}

/**
 * Runtime validator for {@link VersionConflictSide}.
 */
export const versionConflictSideSchema = z.object({
    versionNumber: positiveIntSchema,
    updatedAt: isoDateTimeStringSchema,
    snapshot: recipeSnapshotSchema,
});

/**
 * The `details` payload of a `409 VERSION_CONFLICT` (W8-a.5 / FR-007c). Beyond the two version NUMBERS,
 * it carries the `server` (current winning) snapshot and — when still within the DB retention window — the
 * `base` (the version the client edited from), read COHERENTLY with the rejected optimistic-concurrency
 * guard so a third concurrent writer cannot make `server` a version ahead of the one the guard compared
 * against. `currentVersion` is the concurrency token the resolve write echoes back as `expectedVersion`;
 * `base` is present so the OQ-1 in-editor rebase needs no extra fetch. A NON-owner update never produces
 * this body — it gets a plain 404 (W8-a.4).
 */
export interface VersionConflictDetails {
    /** The recipe's current (winning) version — the token the resolve CAS echoes as `expectedVersion`. */
    currentVersion: number;
    /** The stale version the client based its edit on (its `expectedVersion`). */
    conflictingVersion: number;
    /** The current winning version's snapshot + metadata. */
    server: VersionConflictSide;
    /** The version the client edited from, when still retained in the DB window (else absent → S3 via W8-a.7). */
    base?: VersionConflictSide;
}

/**
 * Runtime validator for {@link VersionConflictDetails}.
 */
export const versionConflictDetailsSchema = z.object({
    currentVersion: positiveIntSchema,
    conflictingVersion: positiveIntSchema,
    server: versionConflictSideSchema,
    base: versionConflictSideSchema.optional(),
});

// ⛔ `RestoreVersionResponse` / `restoreVersionResponseSchema` USED TO BE HERE and were MOVED to
// `packages/services/recipe-service/src/versions/versions.schema.ts`, published as `@kitchensink/schema-recipe`.
//
// It is an endpoint RESPONSE ENVELOPE — the body of exactly one route — not a domain entity, so it belongs to
// the service that serves it (ADR-0014 / §15). The tell is in its own shape: it is `{ recipe, restoredFromVersion,
// currentVersion }`, a description of what ONE operation returns, and nothing in the recipe DOMAIN has that
// shape. `RecipeDetail` and `RecipeVersion` — the entities it is assembled from — stay here, which is the line
// GR-007 and GR-015 draw between them.
//
// It is also the reason the line is worth drawing: while it lived here, a change to the restore response moved
// no `CONTRACT_HASH`, so drift layer 3 could not see it.

/**
 * One user's star rating of one recipe (CR-001 / FR-013).
 *
 * Owned by the RATER (`userId`), not by the rated recipe's owner — which makes ratings the third
 * owner-scoped root GDPR erasure must reach, and the only one that routinely lives on another user's
 * row (FR-013b). At most one rating per (recipe, user): re-rating REPLACES.
 */
export interface RecipeRating {
    id: string;
    recipeId: string;
    /** App-user ULID of the RATER (not the recipe owner). */
    userId: string;
    /** Whole stars, 1–5 inclusive. */
    stars: number;
    createdAt: IsoDateTimeString;
    updatedAt: IsoDateTimeString;
}

/**
 * Runtime validator for {@link RecipeRating}.
 */
export const recipeRatingSchema = z.object({
    id: idSchema,
    recipeId: idSchema,
    userId: idSchema,
    stars: z.number().int().min(1).max(5),
    createdAt: isoDateTimeStringSchema,
    updatedAt: isoDateTimeStringSchema,
});

// ⛔ `SetRecipeRatingInput` / `setRecipeRatingInputSchema` USED TO BE HERE and are GONE. The request ENVELOPE is
// authored by the service in `packages/services/recipe-service/src/ratings/ratings.schema.ts`
// (`setRatingRequestSchema`, now `z.strictObject` per GR-017 §17-c); the VALUE constraint it composes is
// `recipeRatingStarsSchema` in `./recipeRequestBounds.ts`, which is where a bounded domain value belongs.
//
// Keeping a whole request body here is what `recipeRequestBounds.ts`'s header forbids, and it had a concrete
// cost: the rating body could not be made strict without changing a schema every other consumer of the domain
// type shares. The docstring it carried is also the record of why the ruling changed — it explained that a
// spoofed `userId` "parses to `{ stars }` only", i.e. the caller was told `200`.

/**
 * User-owned collection used to organize recipes.
 */
export interface Collection {
    id: string;
    ownerId: string;
    name: string;
    /**
     * Reuses {@link RecipeVisibility} (`'public' | 'private'`) rather than a separate
     * collection-scoped union — the server's `CollectionVisibility` enum has the identical
     * value set, and the two concepts are the same thing at different layers. Always present:
     * the server sends it on every collection read (list and single).
     */
    visibility: RecipeVisibility;
    description?: string;
    /**
     * Set when this collection was cloned from another collection (FR-011).
     * Pull-from-source updates are explicit and opt-in; this field never causes
     * implicit re-sync of recipe membership.
     */
    sourceCollectionId?: string;
    createdAt: IsoDateTimeString;
    updatedAt: IsoDateTimeString;
    /** Member recipe count; present only on single-collection reads (absent on list reads). */
    recipeCount?: number;
}

/**
 * Runtime validator for {@link Collection}.
 */
export const collectionSchema = z.object({
    id: idSchema,
    ownerId: idSchema,
    name: z.string().min(1),
    visibility: recipeVisibilitySchema,
    description: z.string().min(1).optional(),
    sourceCollectionId: idSchema.optional(),
    createdAt: isoDateTimeStringSchema,
    updatedAt: isoDateTimeStringSchema,
    recipeCount: z.number().int().nonnegative().optional(),
});

/**
 * Provenance of how a recipe entered a collection (FR-011).
 */
export const RecipeCollectionAddedVia = {
    MANUAL: 'manual',
    CLONE_SEED: 'clone_seed',
    PULL: 'pull',
} as const;

export type RecipeCollectionAddedVia = (typeof RecipeCollectionAddedVia)[keyof typeof RecipeCollectionAddedVia];

export const recipeCollectionAddedViaSchema = z.enum([
    RecipeCollectionAddedVia.MANUAL,
    RecipeCollectionAddedVia.CLONE_SEED,
    RecipeCollectionAddedVia.PULL,
]);

/**
 * Join record linking a recipe to a collection.
 */
export interface RecipeCollection {
    collectionId: string;
    recipeId: string;
    addedAt: IsoDateTimeString;
    addedVia: RecipeCollectionAddedVia;
}

/**
 * Runtime validator for {@link RecipeCollection}.
 */
export const recipeCollectionSchema = z.object({
    collectionId: idSchema,
    recipeId: idSchema,
    addedAt: isoDateTimeStringSchema,
    addedVia: recipeCollectionAddedViaSchema,
});

/**
 * Lifecycle status of a pending S3 archive for a recipe version (FR-007b-i).
 */
export const RecipeVersionArchiveStatus = {
    PENDING: 'pending',
    IN_FLIGHT: 'in_flight',
    FAILED: 'failed',
    DLQ: 'dlq',
} as const;

export type RecipeVersionArchiveStatus = (typeof RecipeVersionArchiveStatus)[keyof typeof RecipeVersionArchiveStatus];

export const recipeVersionArchiveStatusSchema = z.enum([
    RecipeVersionArchiveStatus.PENDING,
    RecipeVersionArchiveStatus.IN_FLIGHT,
    RecipeVersionArchiveStatus.FAILED,
    RecipeVersionArchiveStatus.DLQ,
]);

/**
 * Tracks a recipe-version snapshot that has been written to PostgreSQL but not
 * yet archived to S3. The recipe save transaction is the source of truth; S3
 * archiving is asynchronous and retried via SQS until success (FR-007b-i).
 */
export interface RecipeVersionPendingArchive {
    id: string;
    recipeVersionId: string;
    recipeId: string;
    versionNumber: number;
    status: RecipeVersionArchiveStatus;
    attempts: number;
    lastError?: string;
    nextAttemptAt: IsoDateTimeString;
    sqsMessageId?: string;
    sqsReceipt?: string;
    createdAt: IsoDateTimeString;
    updatedAt: IsoDateTimeString;
}

/**
 * Runtime validator for {@link RecipeVersionPendingArchive}.
 */
export const recipeVersionPendingArchiveSchema = z.object({
    id: idSchema,
    recipeVersionId: idSchema,
    recipeId: idSchema,
    versionNumber: positiveIntSchema,
    status: recipeVersionArchiveStatusSchema,
    attempts: nonNegativeIntSchema,
    lastError: z.string().min(1).optional(),
    nextAttemptAt: isoDateTimeStringSchema,
    sqsMessageId: z.string().min(1).optional(),
    sqsReceipt: z.string().min(1).optional(),
    createdAt: isoDateTimeStringSchema,
    updatedAt: isoDateTimeStringSchema,
});

// ── Recipe write inputs: TYPES here, the BOUNDS in `recipeRequestBounds.ts`, the ENVELOPE in the service ──
//
// ⚠️ The four whole-BODY request schemas that used to sit alongside these interfaces —
// `createRecipeInputSchema`, `updateRecipeInputSchema`, `createRecipeIngredientInputSchema` and
// `createRecipeStepInputSchema` — HAVE BEEN REMOVED, and must not be reinstated here. They were a strictly
// LOOSER second representation of rules the recipe service enforces: no `title` maximum against the
// service's 200, no `ingredientId` UUID check, no ingredient-quantity bounds, no array caps, and no upper
// bound on any of the five int4-backed numbers. The looser twin is the trap, not the convenience — the
// published OpenAPI document was generated from it and therefore told integrators that `title` had no
// maximum while the service rejected at 201.
//
// Note precisely WHAT was wrong with them, because the fix is not "no zod in recipe-core": it is that there
// were TWO representations of one rule and the weaker one got published. Ownership now splits so that each
// rule exists exactly once —
//
//   • the BOUNDS (how long a title may be, how large a serving count may be) live in
//     `./recipeRequestBounds.ts`, per the owner's ruling, so both apps and the service inherit ONE number;
//   • the ENVELOPE (which fields a create body has, which are optional, the `visibility` omit, the
//     three-state `difficulty`) is AUTHORED BY THE SERVICE in
//     `packages/services/recipe-service/src/recipes/recipes.schema.ts` and published as
//     `@kitchensink/schema-recipe` — CODING_STANDARDS §15.2, "the service OWNS its wire types".
//
// ⛔ So a whole request BODY schema still does not belong in this package. A single bounded FIELD does, and
// the service composes it by reference (asserted by identity in that service's `recipes.schema.test.ts`).
//
// ⛔ AND NEITHER DOES A WHOLE REQUEST BODY INTERFACE. `CreateRecipeInput`, `UpdateRecipeInput`,
// `CreateRecipeIngredientInput` and `CreateRecipeStepInput` lived here and are GONE (ADR-0014 / §15 rule 4),
// as is `SetRecipeRatingInput` further down.
//
// They were the TYPE half of a twin whose ZOD half had already been removed, and the argument that kept them —
// "a z.infer of the service schema is asserted mutually assignable, so they cannot drift in silence" — was
// weaker than it read. Mutual assignability is not identity, and TypeScript's excess-property check does not
// apply to a SPREAD: a projection annotated with one of these interfaces could send a field the wire schema
// does not accept and still compile.
//
// That is not hypothetical. `toUpdateRecipeInput` was sending `visibility` on the PATCH body,
// `updateRecipeRequestSchema` does not accept it, the service silently STRIPPED it, and a test PINNED the
// resulting behaviour as correct. Two representations plus an assignability check is what let that live.
//
// The replacements are the published wire types, and there is exactly one of each: `CreateRecipeRequest`,
// `UpdateRecipeRequest`, `RecipeIngredientInput`, `RecipeStepInput` and `SetRatingRequest` from
// `@kitchensink/schema-recipe`. A consumer whose shape genuinely differs DERIVES it (`Pick`/`Omit`/`Partial`)
// rather than declaring it — see `packages/apps/commise/features/recipes/src/filters/model.ts`.
//
// ⛔ AND THE SAME NOW GOES FOR THE SEARCH QUERY. `RecipeSearchParams` and `recipeSearchParamsSchema` sat five
// lines below this banner while describing exactly what it forbids, which is why the rule is restated rather
// than assumed: the note above says "request BODY", and a query bag read as a different category kept the pair
// alive through the create/update convergence. `GET /api/v1/search/recipes` accepts a request either way.
//
// The zod half had ZERO callers anywhere — never parsed, never inferred from — while the interface half was the
// client's request type, so the only representation in USE was the one nothing validated. It was also strictly
// LOOSER than the contract it shadowed (mutable arrays, no integer/range bounds, no `max` on `pageSize`, no
// blank-as-absent), so a caller could type-check against a shape the service refuses. The replacement is
// `RecipeSearchQuery` / `recipeSearchQuerySchema` from `@kitchensink/schema-recipe`, authored at
// `packages/services/recipe-service/src/search/search.schema.ts`.
//
// `RecipeSearchSortBy` below STAYS here and is not affected: it is a domain value object (GR-007), the authored
// wire schema COMPOSES it by reference, and there is one declaration of it.

/**
 * Single ranked hit in a recipe search response. An object-per-hit envelope (not a bare `Recipe`) so
 * future per-result metadata is an ADDITIVE field, never a breaking reshape. `rank` is the relevance
 * score, present only for a text query (omitted in browse mode).
 */
export interface RecipeSearchResult {
    recipe: Recipe;
    rank?: number;
}

/**
 * Runtime validator for {@link RecipeSearchResult}.
 */
export const recipeSearchResultSchema = z.object({
    recipe: recipeSchema,
    rank: z.number().finite().optional(),
});

/**
 * One facet bucket in a search response: a facet value and how many sampled matches carry it. An
 * object-per-bucket (not a `{ value: count }` map) so a bucket can grow additional metadata — a display
 * label, a selected flag, an explicit order — without a breaking reshape.
 */
export interface RecipeFacetCount {
    value: string;
    count: number;
}

/**
 * Runtime validator for {@link RecipeFacetCount}.
 */
export const recipeFacetCountSchema = z.object({
    value: z.string().min(1),
    count: nonNegativeIntSchema,
});

/**
 * Generic paginated API envelope shared by web, mobile, and API consumers.
 */
export interface PaginatedResponse<T> {
    data: T[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
}

/**
 * Factory for runtime validators of {@link PaginatedResponse} payloads.
 */
export const paginatedResponseSchema = <T extends z.ZodType<unknown>>(itemSchema: T) =>
    z.object({
        data: z.array(itemSchema),
        total: nonNegativeIntSchema,
        page: positiveIntSchema,
        pageSize: positiveIntSchema,
        hasMore: z.boolean(),
    });

/**
 * Allowed recipe-domain error codes.
 */
export const RecipeErrorCode = {
    RECIPE_NOT_FOUND: 'RECIPE_NOT_FOUND',
    RECIPE_TOMBSTONED: 'RECIPE_TOMBSTONED',
    NOT_OWNER: 'NOT_OWNER',
    VERSION_CONFLICT: 'VERSION_CONFLICT',
    MAX_PHOTOS_EXCEEDED: 'MAX_PHOTOS_EXCEEDED',
    INVALID_VISIBILITY: 'INVALID_VISIBILITY',
    PHOTO_PROCESSING_FAILED: 'PHOTO_PROCESSING_FAILED',
    ARCHIVE_PENDING: 'ARCHIVE_PENDING',
    ARCHIVE_DLQ: 'ARCHIVE_DLQ',
    COLLECTION_NOT_CLONED: 'COLLECTION_NOT_CLONED',
    /**
     * A pull-from-source commit was rejected because the diff drifted since the client's preview (W8-a.8 /
     * decision 7) — the source membership OR the caller's own clone membership changed. A 409; `details`
     * carries the fresh `{ added, removed, unchanged }` so the client can re-preview rather than silently
     * applying a different set than the user confirmed.
     */
    PULL_DRIFT: 'PULL_DRIFT',
    /**
     * REQ-049b — the caller already owns the maximum of 50 (non-deleted) collections, so a further
     * `POST /api/v1/collections` is rejected before any row is written. A 409, matching `MAX_PHOTOS_EXCEEDED`'s
     * treatment of a resource-count cap; `details` carries the `limit` for the client.
     */
    COLLECTION_LIMIT_REACHED: 'COLLECTION_LIMIT_REACHED',
    ERASURE_IN_PROGRESS: 'ERASURE_IN_PROGRESS',
    UNKNOWN_INGREDIENT: 'UNKNOWN_INGREDIENT',
    /**
     * The caller tried to rate their own recipe (FR-013) — always a 403, never a 404.
     *
     * Note the deliberate asymmetry with the other rating rejection: rating a recipe the caller cannot
     * SEE must return `RECIPE_NOT_FOUND` (404), because a 403 there would confirm the recipe exists.
     * Here the caller owns the recipe, so they already know it exists and there is nothing to leak.
     */
    CANNOT_RATE_OWN_RECIPE: 'CANNOT_RATE_OWN_RECIPE',
    /**
     * Plan U9 — no parse job with that id owned by the caller (or no such line index on it). Always a 404
     * for a stranger, never a 403: a 403 would confirm another user's job id exists.
     */
    PARSE_JOB_NOT_FOUND: 'PARSE_JOB_NOT_FOUND',
    /**
     * Plan U9 — the parse job passed its TTL and the sweep closed it; retry and line edits are refused
     * (409). The remedy is a fresh `POST /recipe-parse-jobs` with the same text.
     */
    PARSE_JOB_EXPIRED: 'PARSE_JOB_EXPIRED',
    /**
     * Plan 002 R52 — a version restore would drop a line: a snapshot line whose binding is gone and which froze no
     * name, so nothing can stand in for it. A 409; `details.positions` names those lines by their 0-based
     * position in the snapshot. The whole restore is refused, because restoring the rest would silently return a
     * recipe missing a line the cook asked to get back.
     */
    VERSION_LINE_UNRESTORABLE: 'VERSION_LINE_UNRESTORABLE',
    /**
     * A write that would leave a recipe PUBLISHED without something Publish needs (owner rulings 2026-10-13): a
     * cuisine, unless the recipe is a public-domain import, at least one ingredient, and at least one step. A 400;
     * `details.missing` names every gap (`publishRequirementsUnmetDetailsSchema`), so a client shows its own copy for
     * each instead of parsing a message. A draft is never refused this way.
     */
    PUBLISH_REQUIREMENTS_UNMET: 'PUBLISH_REQUIREMENTS_UNMET',
    /**
     * 004 FR-022 — the caller's daily import allowance is spent. A 429 with its OWN code, not the throttler's
     * `TOO_MANY_REQUESTS`: a burst limit clears in seconds and is worth retrying, a spent allowance stays spent for hours
     * and is not. `details.resetsAt` (an ISO instant) says when the allowance reopens, and is always present.
     */
    IMPORT_QUOTA_EXCEEDED: 'IMPORT_QUOTA_EXCEEDED',
    /**
     * ADR-0072 — no bulk import with that id owned by the caller. Always a 404 for a stranger, never a 403: a 403 would
     * confirm another user's import id exists.
     */
    IMPORT_NOT_FOUND: 'IMPORT_NOT_FOUND',
    /**
     * ADR-0072 — the wizard's cursor is not where the caller said it was: another device moved it. A 409;
     * `details.cursorOrdinal` is where it is now (`null` when it is done), so the caller can resync without a second read.
     */
    IMPORT_CURSOR_MOVED: 'IMPORT_CURSOR_MOVED',
    /**
     * ADR-0072 — the item's recipe was already saved, and an item is saved once. A 409 that tells a retrying client its
     * earlier request landed; `details.ordinal` names the item.
     */
    IMPORT_ITEM_ALREADY_SAVED: 'IMPORT_ITEM_ALREADY_SAVED',
    /**
     * ADR-0073 - a free cook has no private slot left, so the recipe cannot be made (or kept as a new) private. A 403, NOT a 409:
     * the recipe client reads any 409 code it does not know as a version conflict, so an installed build that predates this code
     * would open the conflict view for a slot refusal. `details.used` and `details.limit` are always present (a downgraded cook
     * can hold more than the limit, and `used` says so).
     */
    PRIVATE_SLOTS_FULL: 'PRIVATE_SLOTS_FULL',
    /**
     * A write that would leave a recipe PUBLISHED and PUBLIC while a line is bound to a food its author keeps private
     * (ADR-0029 section 4; owner rulings 2026-11-08). A 400, beside `PUBLISH_REQUIREMENTS_UNMET` and not a 409: a 409
     * is a version conflict to the outbox. `details.lines` names EVERY such line by `sortOrder` and `foodId`
     * (`privateFoodLinesDetailsSchema`); a client matches by `foodId` and breaks ties by `sortOrder`.
     */
    PRIVATE_FOODS_ON_PUBLIC_RECIPE: 'PRIVATE_FOODS_ON_PUBLIC_RECIPE',
    /**
     * ADR-0072 §3 — a DIFFERENT recipe was sent for an item that is past `received`. Once an item has paid its allowance
     * unit, holds a parse job or has a match snapshot, the recipe it holds is what those were made from, so replacing it
     * would orphan a paid parse. A 409; `details.ordinal` names the item and `details.stage` where it stands. (A saved item
     * is `IMPORT_ITEM_ALREADY_SAVED`; this is the not-yet-saved refusal the wire contract left for the service lane to name.)
     */
    IMPORT_ITEM_LOCKED: 'IMPORT_ITEM_LOCKED',
    /**
     * ADR-0072 §1 — the client-minted import id is already an import of the caller's with DIFFERENT choices (match mode,
     * visibility or expected total). A replay of the same body is not this: it answers the same import. A 409 with no
     * details. (An id some OTHER cook holds is `IMPORT_NOT_FOUND`: a different answer would confirm the id exists.)
     */
    IMPORT_ID_IN_USE: 'IMPORT_ID_IN_USE',
    /**
     * ADR-0072 §2 — the cook already holds as many UNPAID import bytes as one cook may (`IMPORT_MAX_UNPAID_BYTES`): the recipes
     * of every import that have not yet spent an allowance unit. A 409 with no details, and NOT a `413`: a client halves its
     * chunk on `413`, and a smaller chunk does not help here. What helps is payment (an `advance`) or deleting an import. The
     * size of a FILE is never capped; the bytes a cook may hold waiting to be paid for are.
     */
    IMPORT_STORAGE_FULL: 'IMPORT_STORAGE_FULL',
    /**
     * ADR-0106 - a staff clear of a correction hold was refused because of the state it found: the recipe is not held, the
     * correction staff saw is no longer the newest, or a row lock deadlocked. A 409 on a staff-only route; no cook client calls it.
     * `details.reason` is one of {@link HOLD_CLEAR_CONFLICT_REASONS}.
     */
    HOLD_CLEAR_CONFLICT: 'HOLD_CLEAR_CONFLICT',
} as const;

/** The `details.reason` of a `HOLD_CLEAR_CONFLICT` (ADR-0106). */
export const HOLD_CLEAR_CONFLICT_REASONS = ['HOLD_NOT_SET', 'CORRECTION_NOT_LATEST', 'LOCK_CONFLICT'] as const;

/** One reason a staff hold clear conflicts with the state it found. */
export type HoldClearConflictReason = (typeof HOLD_CLEAR_CONFLICT_REASONS)[number];

/**
 * Error code emitted by recipe-domain operations.
 */
export type RecipeErrorCode = (typeof RecipeErrorCode)[keyof typeof RecipeErrorCode];

/**
 * Machine-readable `code` the recipe API returns on a `401` when the session token verified but carried
 * **no `external_id`** (app-user ULID) claim — the *first-token sync race* (a just-created user whose
 * ULID identity (002) has not yet backfilled to Clerk). Deliberately distinct from a hard auth failure:
 * clients detect this specific code to **refresh the token and retry with backoff** (giving the identity
 * webhook time to sync) rather than surfacing an error. The server `AuthMiddleware` sets it; the
 * `RecipeServiceClient` retries on it. Not a {@link RecipeErrorCode} — it is an auth/transport signal,
 * never a recipe-domain error, and the owner key still NEVER falls back to the Clerk `sub`.
 */
export const IDENTITY_SYNC_PENDING_CODE = 'IDENTITY_SYNC_PENDING';

/**
 * Runtime validator for {@link RecipeErrorCode}.
 */
export const recipeErrorCodeSchema = z.enum([
    RecipeErrorCode.RECIPE_NOT_FOUND,
    RecipeErrorCode.RECIPE_TOMBSTONED,
    RecipeErrorCode.NOT_OWNER,
    RecipeErrorCode.VERSION_CONFLICT,
    RecipeErrorCode.MAX_PHOTOS_EXCEEDED,
    RecipeErrorCode.INVALID_VISIBILITY,
    RecipeErrorCode.PHOTO_PROCESSING_FAILED,
    RecipeErrorCode.ARCHIVE_PENDING,
    RecipeErrorCode.ARCHIVE_DLQ,
    RecipeErrorCode.COLLECTION_NOT_CLONED,
    RecipeErrorCode.PULL_DRIFT,
    RecipeErrorCode.COLLECTION_LIMIT_REACHED,
    RecipeErrorCode.ERASURE_IN_PROGRESS,
    RecipeErrorCode.UNKNOWN_INGREDIENT,
    RecipeErrorCode.CANNOT_RATE_OWN_RECIPE,
    RecipeErrorCode.PARSE_JOB_NOT_FOUND,
    RecipeErrorCode.PARSE_JOB_EXPIRED,
    RecipeErrorCode.VERSION_LINE_UNRESTORABLE,
    RecipeErrorCode.PUBLISH_REQUIREMENTS_UNMET,
    RecipeErrorCode.IMPORT_QUOTA_EXCEEDED,
    RecipeErrorCode.IMPORT_NOT_FOUND,
    RecipeErrorCode.IMPORT_CURSOR_MOVED,
    RecipeErrorCode.IMPORT_ITEM_ALREADY_SAVED,
    RecipeErrorCode.PRIVATE_SLOTS_FULL,
    RecipeErrorCode.PRIVATE_FOODS_ON_PUBLIC_RECIPE,
    RecipeErrorCode.IMPORT_ITEM_LOCKED,
    RecipeErrorCode.IMPORT_ID_IN_USE,
    RecipeErrorCode.IMPORT_STORAGE_FULL,
    RecipeErrorCode.HOLD_CLEAR_CONFLICT,
]);

/**
 * Where an `IMPORT_ITEM_LOCKED` item stands (its `details.stage`): past `received`, not yet `saved`. The ONE statement of the
 * vocabulary, read by the service's error schema and factory and by the client's error.
 */
export const IMPORT_LOCKED_STAGES = ['parsing', 'matched'] as const;

/** One stage an item can be locked at. */
export type ImportLockedStage = (typeof IMPORT_LOCKED_STAGES)[number];

/**
 * Structured domain error contract for recipe operations.
 */
export interface RecipeError {
    code: RecipeErrorCode;
    message: string;
    details?: Record<string, unknown>;
}

/**
 * Runtime validator for {@link RecipeError}.
 */
export const recipeErrorSchema = z.object({
    code: recipeErrorCodeSchema,
    message: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Type guard for {@link RecipeError}. Because `RecipeError` is a structural
 * contract (not an `Error` subclass), the check is structural: a value is a
 * `RecipeError` when it carries a known {@link RecipeErrorCode} `code` and a
 * non-empty `message`. This deliberately rejects a plain `Error` (which has a
 * `message` but no domain `code`), `null`/`undefined`, and primitives, so the
 * API exception filter can distinguish thrown domain errors from everything
 * else and map them to the correct HTTP status.
 */
export const isRecipeError = (value: unknown): value is RecipeError => recipeErrorSchema.safeParse(value).success;
