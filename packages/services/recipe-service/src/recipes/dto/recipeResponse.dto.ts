/**
 * T023 — the `Recipe` response shape this vertical serializes (mirrors the `Recipe` shape authored in
 * `../recipes.schema.ts`, from which `packages/schemas/recipe/openapi.yaml` is derived).
 *
 * The recipes vertical owns the golden `recipes` row + its ordered `recipe_steps`, so it fully
 * populates every recipe-level field and `steps`. The relational `ingredients` array is owned by the
 * ingredients vertical; until that vertical composes it into the detail response, this serializer emits
 * an empty `ingredients` array (the denormalized `ingredient_names_text` still drives search). Dates are
 * ISO 8601 strings, and `version` is the row's `currentVersion`.
 */
import type {
    BoundBy,
    RecipeImpact,
    IngredientQuantity,
    IngredientVariant,
    RecipeDifficulty,
    RecipeDetailNutrition,
    RecipePhoto,
    RecipeSourceKind,
    RecipeStatementKind,
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
    LineResolutionStatus,
    UnresolvedFoodReasonCode,
} from '@kitchensink/recipe-core';
import type { HiddenReason, NotKeepableReason } from '@kitchensink/recipe-core/recipe-state';

/** A serialized instruction step (`RecipeStep` in the contract). */
export interface RecipeStepResponse {
    stepNumber: number;
    instruction: string;
    timerSeconds?: number;
}

/** A serialized recipe ingredient line (`RecipeIngredientView` in the contract). */
export interface RecipeIngredientResponse {
    /** The line's binding (`food_lookups`) id. */
    ingredientId: string;
    /** The line's name, derived at read; absent under one of `NAMELESS_LINE_STATUSES` (plan 002 R9). */
    name?: string;
    /** The LIVE root the line resolves to, on detail reads, never for a viewer who may not see it (curated U9). */
    foodId?: string;
    /** The variant the line resolves to, when it resolves to one (curated U9). */
    variant?: IngredientVariant;
    /** Whether the line's root has a live variant — present exactly on a line that shows a root and no variant. */
    hasVariants?: boolean;
    /** Whether the line's food is private or public, from food's live answer (ADR-0029 section 4). */
    foodVisibility?: 'private' | 'public';
    /** Why an unresolved line did not resolve (plan 002 R1, R6). */
    unresolvedReason?: UnresolvedFoodReasonCode;
    /** What the source stated — one value, two bounds, or nothing (U8/KTD-6). Never a bare number. */
    quantity: IngredientQuantity;
    unit?: string;
    displayText?: string;
    note?: string;
    /** How THIS recipe prepares the food (plan U26). ⛔ Never part of {@link name}. */
    preparation?: string;
    /** The section this line belongs to (plan U27). Absent means ungrouped, which is most lines. */
    groupLabel?: string;
    /** True for a line whose name the cook declared (the UI "user-entered" badge). Derived, never stored. */
    isUserEntered: boolean;
    /** How the line's food link stands, after every overlay. */
    resolutionStatus?: LineResolutionStatus;
    /** Who bound the line to its food (ADR-0072 §5). Absent: no recorded origin. Never accepted on a request. */
    boundBy?: BoundBy;
    /**
     * The line as the cook pasted or imported it. ⛔ OWNER-ONLY: set only from `disclosedSourceLine`
     * (`../domain/transcriptionDisclosure.ts`), which is the one rule; verbatim copied text is never on a public
     * form (ADR-0082 §2). Absent for every other viewer and for a line with no transcription.
     */
    sourceLine?: string;
}

/**
 * The recipe response envelope. A superset of the shared `recipe-core` `Recipe` (all of its metadata
 * fields, matching names + non-null times) PLUS the composed `ingredients` + `steps` content — i.e. the
 * `RecipeDetail` shape. Every field name mirrors `recipe-core` so a `Recipe`/`RecipeDetail` parses it.
 */
export interface RecipeResponse {
    id: string;
    ownerId: string;
    title: string;
    description?: string;
    cuisine?: string;
    visibility: RecipeVisibility;
    /**
     * Publication status (W8-a.3). A `draft` is owner-only (excluded from every non-owner read path); the
     * owner's own list renders a "Draft" badge off this. Always present (NOT NULL column, default published).
     */
    status: RecipeStatus;
    sourceType: RecipeSourceType;
    /** What the cook said the source is (ADR-0089). ABSENT: no statement. `public_web` makes the recipe private only. */
    sourceKind?: RecipeSourceKind;
    sourceUrl?: string;
    sourceAttribution?: string;
    clonedFromId?: string;
    hasSubstantiveEdit: boolean;
    /*
     * ⛔ NO `leadCaloriesPerServing`. It was the W8-a.1 denormalization, and its own docstring gave the game
     * away — "on detail it agrees with `nutrition.calories`" is a statement that one fact had two wire
     * representations. Migration 0019 dropped the column behind it and ADR-0021 moved a card's figure to
     * `POST /api/v1/recipes/nutrition-batch`; what remained was the detail read echoing its own
     * `nutrition.calories` back under a second name. Removed (ADR-0021's "Follow-up owed"). The detail's
     * calorie figure is `nutrition`, and there is no other.
     */
    ingredients: RecipeIngredientResponse[];
    /**
     * U13 (R20): on a CLONE response only — how many lines are bound to a food this viewer may not see
     * (another author's private food). The clone keeps those bindings, and the lines render as unavailable to
     * the cloner. The one-time banner's number; absent on every other read, and on a clone with none.
     */
    clonePrivateFoodLineCount?: number;
    /**
     * What the cook stated (`authored`, `source`); ABSENT when nothing was. ⛔ OWNER-ONLY, DETAIL only: absent for every other
     * viewer and on every list item. Never `content_pasted_at`: that fact is an input to the rule and is not on any response.
     */
    statementKind?: RecipeStatementKind;
    /** Whether Public is refused by the evidence rule (`sourceConflictOf`). ⛔ OWNER-ONLY, DETAIL only: it would reveal that a source was once stated. */
    publicNeedsCheck?: boolean;
    /** Whether the cook must still say "I wrote this" (`statementRequiredOf`). ⛔ OWNER-ONLY, DETAIL only. */
    publicNeedsStatement?: boolean;
    /** Whether the source answer is confirmed, so the cook can no longer change it (`source_confirmed_at`, ADR-0100). ⛔ OWNER-ONLY, DETAIL only. */
    sourceConfirmed?: boolean;
    /** Whether a staff correction holds the recipe off Public (`source_correction_hold`, ADR-0100). ⛔ OWNER-ONLY, DETAIL only. */
    sourceCorrected?: boolean;
    steps: RecipeStepResponse[];
    servings: number;
    prepTimeMinutes: number;
    cookTimeMinutes: number;
    totalTimeMinutes: number;
    /** Author-stated difficulty (FR-001b). ABSENT when the author stated none — never a fabricated default. */
    difficulty?: RecipeDifficulty;
    tags: string[];
    dietaryFlags: string[];
    currentVersion: number;
    /**
     * Mean of this recipe's ratings, 1–5 (FR-013a). Trigger-maintained, READ-ONLY. ABSENT exactly when
     * {@link ratingCount} is 0 — an unrated recipe has no average, never reported as `0`.
     */
    averageRating?: number;
    /** Number of ratings behind {@link averageRating} (FR-013a). `0` when unrated. */
    ratingCount: number;
    /**
     * The VIEWER's OWN rating of this recipe, 1–5 (FR-013). Per-viewer and READ-ONLY — distinct from the
     * community {@link averageRating}, which stays the displayed score. Lets the rating control pre-select
     * the viewer's existing stars (and reveal remove-on-load) without a second round-trip. Populated ONLY
     * on the single-recipe DETAIL read (`getById`, and the rating write's detail response); ABSENT when the
     * viewer has not rated the recipe (and inherently absent on the owner's own recipe — an owner cannot
     * rate their own). Never emitted on the list projection (that shows the community score, not per-viewer
     * state — and a per-row lookup there would be an N+1).
     */
    viewerRating?: number;
    /**
     * The derived "PRO" badge (FR-003a) — DERIVED on projection via the single authoritative
     * `usesPremiumCapability()` in `recipe-core`, never stored, never re-derived elsewhere.
     */
    usesPremiumCapability: boolean;
    /**
     * Absolute CDN URL of the cover photo (FR-001c): the small copy of the first photo, by sort order, that has
     * one. Present on list (resolved via a cover LATERAL, no N+1) and on detail. ABSENT when the recipe has no
     * photo to show.
     */
    coverPhotoUrl?: string;
    /** Whether any line is bound to a private food - the cook's own list only (ADR-0029 section 4). */
    holdsPrivateFood?: boolean;
    /** Why the read rule hides this PUBLIC recipe from readers (`hiddenReasonOf`). ⛔ OWNER-ONLY, on detail and on the owner's list, search and collection items; absent for everyone else. A held public DRAFT carries one too: the client's chip order is Draft, then Hidden. */
    hiddenReason?: HiddenReason;
    /** Why the recipe cannot stay public when its cook erases the account. ⛔ OWNER-ONLY, on the owner's list only. */
    notKeepableReason?: NotKeepableReason;
    createdAt: string;
    updatedAt: string;
    /** Soft-delete tombstone (C-007); present only when deleted, absent otherwise (never `null`). */
    deletedAt?: string;
    /**
     * The recipe's photos, embedded on the single-recipe DETAIL reads (get/create/update/clone/restore)
     * so the client renders the recipe in one round-trip. ABSENT on list/search (metadata) reads.
     */
    photos?: RecipePhoto[];
    /** Estimated per-serving nutrition (FR-007). Present on the DETAIL reads; absent on list/search. */
    nutrition?: RecipeDetailNutrition;
    /**
     * The folded lifetime counts (ADR-0030 §8) — DETAIL reads only, composed by the controller from
     * `recipe_impact_signals`. ABSENT means UNKNOWN (the analytics read degraded); a never-saved,
     * never-viewed recipe is `{ saveCount: 0, viewCount: 0 }`.
     */
    impact?: RecipeImpact;
}

/**
 * A LIST item (`recipeSchema` in the contract): the detail response without its lines, steps and clone banner,
 * which the published list item does not carry.
 */
export type RecipeSummaryResponse = Omit<
    RecipeResponse,
    | 'ingredients'
    | 'steps'
    | 'clonePrivateFoodLineCount'
    | 'statementKind'
    | 'publicNeedsCheck'
    | 'publicNeedsStatement'
    | 'sourceConfirmed'
    | 'sourceCorrected'
>;

/** A paginated list of recipes (`PaginatedResponse<Recipe>` in the contract). */
export interface PaginatedRecipesResponse {
    data: RecipeSummaryResponse[];
    total: number;
    page: number;
    pageSize: number;
    hasMore: boolean;
}
