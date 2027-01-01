/**
 * T024 — the recipe data-access layer.
 *
 * Owns every SQL touch of the golden `recipes` row and its ordered `recipe_steps` (both defined in
 * `database/schema/recipes.ts`). It is authorization-agnostic: it filters `findAll` by `ownerId` and
 * always excludes tombstoned rows (`deleted_at IS NULL`), but the NOT_OWNER / VERSION_CONFLICT
 * decisions live in `RecipesService`. Create and version-bumping updates run in a transaction so the
 * recipe row and its steps stay consistent.
 *
 * @sideEffect Every method reads and/or writes Postgres via the injected Drizzle client.
 */
import { and, asc, desc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';

import { PRIVATE_ONLY_SOURCE_KEYS_JSON } from '@kitchensink/recipe-core';

import type { RecipeDrizzle } from '../../database/client.js';
import {
    ingredients,
    recipeSteps,
    recipeVersions,
    recipes,
    type IngredientRow,
    type RecipeRow,
    type RecipeStepRow,
    type RecipeVersionRow,
} from '../../database/schema/index.js';
import { type RecipeTx, type Writer } from '../../database/unitOfWork.js';
import type {
    RecipeDifficulty,
    RecipeMealType,
    RecipeSourceKind,
    RecipeStatementKind,
    RecipeSourceType,
    RecipeStatus,
    RecipeVisibility,
} from '@kitchensink/recipe-core';
import {
    encodeOrigin,
    Origin,
    type NotKeepableReason,
    type OriginSource,
    type OriginValue,
} from '@kitchensink/recipe-core/recipe-state';
import type { RecipeListSortBy } from '../dto/listRecipes.query.dto.js';
import {
    activeRecipe,
    cookSourceEvidenceOf,
    ownerHeldFromReadersSql,
    readableBy,
    readableRecipeColumns,
    type ReadableRecipeRow,
} from './recipePredicates.js';
import { IngredientLinesDal, type IngredientLineInput } from './ingredientLines.dal.js';
import { withDecodedSource } from './decodedSource.js';
import { PrivateSlotsDal } from './privateSlots.dal.js';
import { coverPhotoLateral } from './coverPhotoSql.js';
import type { SlotFacts } from '../domain/privateSlotPolicy.js';
import type { CopyFacts } from '../domain/visibilityPolicy.js';

/** A single instruction line to persist (the DAL assigns 1-based `stepNumber` from array order). */
export interface StepInput {
    instruction: string;
    timerSeconds?: number;
}

/** Everything the DAL needs to insert a new golden recipe row + its steps. */
export interface CreateRecipeInput {
    ownerId: string;
    title: string;
    description?: string;
    cuisine?: string;
    visibility: RecipeVisibility;
    // servings + times are REQUIRED (contract #4/#6: NOT NULL) — every recipe has a serving amount and
    // prep/cook/total time (total is independent, not derived — inactive rest/marinate time counts).
    servings: number;
    prepTimeMinutes: number;
    cookTimeMinutes: number;
    totalTimeMinutes: number;
    /**
     * Author-stated difficulty (FR-001b). OMITTED (undefined) when the author states none — the column is
     * nullable with no default, so an unstated difficulty stays NULL. There is no `null` on create (the
     * clear sentinel is an update-only concern); either a value is set or the field is left off entirely.
     */
    difficulty?: RecipeDifficulty;
    /**
     * Author-stated meal type (plan U34). OMITTED (undefined) when the author states none — the column is
     * nullable with no default, so an unstated meal type stays NULL. There is no `null` on create, for the
     * same reason there is none for `difficulty` above: nothing exists yet to clear.
     */
    mealType?: RecipeMealType;
    /**
     * Publication status (W8-a.3). OMITTED → the column defaults to `published` (a normal create publishes);
     * the wizard's Save-Draft passes `draft`. A clone omits it (a clone is a new published recipe).
     */
    status?: RecipeStatus;
    tags: string[];
    dietaryFlags: string[];
    // ── Provenance (C-004) — omitted on a plain create (DB defaults apply); set when cloning. ──
    /** Recipe provenance classification (defaults to `user_created` when omitted). */
    sourceType?: RecipeSourceType;
    /** What the cook said the source is (ADR-0089), or `null`. Omitted: the column stays NULL. */
    sourceKind?: RecipeSourceKind | null;
    /** What the cook stated (0087): `authored`, `source`, or `null`. Omitted: the column stays NULL. A clone copies it. */
    statementKind?: RecipeStatementKind | null;
    /** When the client first said content was pasted (0087), or `null`. Omitted: NULL. A clone copies it as it is. */
    contentPastedAt?: Date | null;
    /** Original source URL (imported/cloned recipes), or `null`. */
    sourceUrl?: string | null;
    /** Human-readable attribution string (imported/cloned recipes), or `null`. */
    sourceAttribution?: string | null;
    /** The source recipe id when this row is a clone (FR-011). */
    clonedFromId?: string | null;
    /**
     * The source record and credit of a clone of a recipe that derives from one. Such a copy is stored with no stated source
     * (the database allows no other origin for a copy), whatever the source fields say, and never with a page key, an
     * engine version or a wording hold.
     */
    record?: {
        readonly sourceRecordId: string;
        readonly publicCredit: NonNullable<RecipeRow['publicCredit']>;
    };
    /** Whether the recipe already carries a substantive edit (a clone resets this to `false`). */
    hasSubstantiveEdit?: boolean;
    /** Denormalized, space-joined ingredient names — the recipe-owned column that feeds search. */
    ingredientNamesText: string;
    /**
     * The author's denormalized display name (W8-a.2) — the initial value from `deriveDisplayName(claims)`
     * (or the `author_handles` read model). OMITTED when nothing is derivable; the handle-sync fan-out /
     * backfill fills it later. Kept current thereafter by the consumer.
     */
    authorDisplayName?: string;
    /** The author's denormalized Clerk username (0055) — resolved like the display name; absent → NULL. */
    authorUsername?: string;
    /** The recipe's lines, persisted in the same transaction as the recipe. */
    ingredients: readonly IngredientLineInput[];
    steps: StepInput[];
}

/** A partial content update. When `steps`/`ingredients` are present the DAL replaces that full list. */
export interface UpdateRecipeInput {
    /**
     * The version the caller based this edit on. The DAL folds it into the UPDATE's WHERE as an ATOMIC
     * compare-and-swap (`current_version = expectedVersion`), so two concurrent updates from the same base
     * cannot both win — the loser matches 0 rows and the service raises `VERSION_CONFLICT` (T033). A
     * service-layer read-then-check is NOT sufficient: under READ COMMITTED both requests read the same
     * version, both pass the check, and the row lock merely serializes the writes → a silent lost update.
     */
    expectedVersion: number;
    title?: string;
    description?: string;
    /** Three-state, like `difficulty`: absent leaves it, a value sets it, `null` clears it. */
    cuisine?: string | null;
    servings?: number;
    prepTimeMinutes?: number;
    cookTimeMinutes?: number;
    totalTimeMinutes?: number;
    /**
     * Author-stated difficulty (FR-001b) — the three-state update field. `undefined` (absent) leaves the
     * stored value UNCHANGED; a value SETS it; explicit `null` CLEARS it back to "not stated" (the column
     * is nullable, no default). The DAL keys off `!== undefined` so `null` is written through as a real
     * clear — treating `null` as "absent" would make a set difficulty unclearable, which FR-001b forbids.
     */
    difficulty?: RecipeDifficulty | null;
    /**
     * Author-stated meal type (plan U34) — the three-state update field, mirroring `difficulty` above.
     * `undefined` (absent) leaves the stored value unchanged; a VALUE sets it; an explicit `null` CLEARS it
     * back to "not stated". Treating `null` as "absent" would make a set meal type unclearable.
     */
    mealType?: RecipeMealType | null;
    /**
     * Publication status (W8-a.3). `undefined` (absent) leaves it UNCHANGED; a value SETS it (`published` =
     * the Publish action, `draft` = re-draft). Two-state (never `null` — status is NOT NULL).
     */
    status?: RecipeStatus;
    /**
     * Replace the recipe's source (ADR-0089): all four columns are written together, so a web copy can never be half
     * written (`recipes_source_kind_pairs_source_type`). ABSENT leaves the source alone; the service sends it only inside the
     * correction window, which the policy (`evaluateSourceCorrection`) decides, not this DAL.
     */
    provenance?: {
        sourceType: RecipeSourceType;
        sourceKind: RecipeSourceKind | null;
        /** What the cook stated with it (0087): the pairing CHECK ties it to `sourceKind`, so it is written in the same set. */
        statementKind: RecipeStatementKind | null;
        sourceUrl: string | null;
        sourceAttribution: string | null;
    };
    /**
     * The client said content was pasted (0087). ONLY ever `true`: stored as `COALESCE(content_pasted_at, now())`, so a recipe
     * that already has the fact keeps its first instant and nothing can clear it. ABSENT leaves the column alone.
     */
    contentPasted?: true;
    /**
     * Set the visibility in this same write: Private, for a statement that makes a public draft private (ADR-0089) or the cook's
     * `heldSave: 'private'`. ABSENT leaves it alone; every other visibility change goes through {@link RecipesDal.setVisibility}.
     */
    visibility?: RecipeVisibility;
    tags?: string[];
    dietaryFlags?: string[];
    ingredientNamesText?: string;
    /**
     * Flip the substantive-edit flag (C-004 / FR-005). The service sets this to `true` on a
     * content (ingredients/steps) change; it is monotonic (never reset to `false` on update).
     */
    hasSubstantiveEdit?: boolean;
    /** When present, the entire line set is replaced; when absent, the lines are left untouched. */
    ingredients?: readonly IngredientLineInput[];
    steps?: StepInput[];
}

/** The golden recipe row bundled with its ordered steps + lines — the DAL's return unit. */
export interface RecipeAggregate {
    recipe: RecipeRow;
    steps: RecipeStepRow[];
    ingredients: IngredientRow[];
}

/** The aggregate as a READER loads it: its recipe row carries the read rule's hold (`heldFromReaders`). */
export interface ReadableRecipeAggregate extends RecipeAggregate {
    recipe: ReadableRecipeRow;
}

/**
 * The columns a source replacement writes (ADR-0104): `origin` alone for the source, never the deprecated triple, which
 * `recipes_origin_sync` keeps in step. The link and the attribution are not part of the origin and stay as they are.
 *
 * @throws {UnmappedOriginError} For a shape no origin stores, which the product never writes.
 */
function provenanceColumns(provenance: NonNullable<UpdateRecipeInput['provenance']>): {
    origin: OriginValue;
    sourceUrl: string | null;
    sourceAttribution: string | null;
} {
    const { sourceUrl, sourceAttribution, ...source } = provenance;

    return { origin: encodeOrigin(source), sourceUrl, sourceAttribution };
}

/**
 * The origin a create writes, from the parts of the source the caller named. Naming none leaves the column at its default
 * (`unstated`); naming any fills the rest as the old column defaults did (`user_created`, no kind, no statement).
 */
function createOriginColumns(input: CreateRecipeInput): { origin?: OriginValue } {
    if (input.sourceType === undefined && input.sourceKind === undefined && input.statementKind === undefined) {
        return {};
    }

    return {
        origin: encodeOrigin({
            sourceType: input.sourceType ?? 'user_created',
            sourceKind: input.sourceKind ?? null,
            statementKind: input.statementKind ?? null,
        }),
    };
}

/** What {@link RecipesDal.findOwnerHiddenFacts} reads. */
export interface OwnerHiddenFacts {
    readonly ownerHeldFromReaders: boolean;
    readonly hasCookSourceEvidence: boolean;
}

/** A recipe's slot facts, source facts and statement facts, as read under its row lock (`lockSlotFacts`). */
export interface LockedRecipeFacts extends SlotFacts {
    readonly sourceType: OriginSource['sourceType'];
    readonly sourceKind: OriginSource['sourceKind'];
    /** What the cook stated (0087), under the same lock: the statement rule reads it where it is decided. */
    readonly statementKind: OriginSource['statementKind'];
    /** When content was first reported pasted (0087), under the same lock. */
    readonly contentPastedAt: RecipeRow['contentPastedAt'];
    /** The recipe this one was cloned from, under the same lock: what decides if its source can still change. */
    readonly clonedFromId: RecipeRow['clonedFromId'];
    /** The cook's citation (`source_attribution`), under the same lock: a paid site stated again is judged against it. */
    readonly sourceAttribution: RecipeRow['sourceAttribution'];
    /** The stored link (`source_url`), under the same lock: a web link stated again is judged against it. */
    readonly sourceUrl: RecipeRow['sourceUrl'];
    /** When the source answer was confirmed (migration 0092), under the same lock: the lock the cook cannot lift. */
    readonly sourceConfirmedAt: RecipeRow['sourceConfirmedAt'];
    /** Whether a staff correction holds the recipe off Public (migration 0092), under the same lock. */
    readonly sourceCorrectionHold: RecipeRow['sourceCorrectionHold'];
    /** The stored origin and source record, under the same lock: what the copy guard reads. */
    readonly record: CopyFacts;
}

/** The database's two answers about one recipe of a list page. */
type PublicFacts = {
    holds: boolean;
    reason: NotKeepableReason | null;
};

/**
 * A list-page row: the recipe plus the resolved cover-photo object key (CR-001 / FR-001c). The key is resolved
 * for the whole page in ONE cover LATERAL (no N+1); the service maps it to an absolute CDN URL. ABSENT when the
 * recipe has no photos.
 *
 * ⛔ No steps and no lines. The published list item (`recipeSchema`) carries neither, and a line's name now
 * costs a food-service call (plan 002 R9), so loading them for a list would pay for fields no client receives.
 */
export interface ListRecipeRow {
    recipe: RecipeRow;
    /**
     * The read rule's own answer for the row (`recipe_held_from_readers`) and the cook-evidence term, both selected with the page
     * so the owner's `hiddenReason` is decided from the database's answer and never from a TypeScript copy. REQUIRED: a select
     * that forgot them does not compile.
     */
    ownerHeldFromReaders: boolean;
    hasCookSourceEvidence: boolean;
    coverPhotoKey?: string;
    /** Whether any line is bound to a private food (`recipe_holds_private_food`, migration 0064). */
    holdsPrivateFood?: boolean;
    /** Why the recipe cannot stay public (`recipe_not_keepable_reason`, migration 0114); absent when nothing is in the way. */
    notKeepableReason?: NotKeepableReason;
}

/**
 * One recipe's nutrition inputs, as {@link RecipesDal.findNutritionInputs} returns them: the serving count
 * the per-serving figure is divided by, plus the recipe's ingredient link rows in author order.
 *
 * Deliberately NOT a {@link RecipeAggregate} — the deferred read needs neither steps nor the recipe row's
 * ~30 other columns, and selecting them would widen a batch read that runs over up to
 * `MAX_NUTRITION_RECIPE_IDS` recipes at once.
 */
export interface RecipeNutritionInput {
    recipeId: string;
    servings: number;
    lines: IngredientRow[];
}

/** Pagination + sort inputs for {@link RecipesDal.findAll}. */
export interface FindAllOptions {
    ownerId: string;
    page: number;
    pageSize: number;
    sortBy: RecipeListSortBy;
}

/** A page of list rows plus the unpaginated total (for `hasMore` computation upstream). */
export interface FindAllResult {
    rows: ListRecipeRow[];
    total: number;
}

/** Build the `recipe_steps` insert rows, assigning 1-based `stepNumber` from array order. Pure. */
function toStepRows(
    recipeId: string,
    steps: StepInput[],
): { recipeId: string; stepNumber: number; instruction: string; timerSeconds: number | null }[] {
    return steps.map((step, index) => ({
        recipeId,
        stepNumber: index + 1,
        instruction: step.instruction,
        timerSeconds: step.timerSeconds ?? null,
    }));
}

export class RecipesDal {
    /** Owns the recipe's lines; driven inside this DAL's transactions for atomicity. */
    private readonly linkDal = new IngredientLinesDal();

    /** The live private-slot count and its per-user lock (ADR-0073), which every write that can make a recipe private enlists. */
    private readonly slotsDal = new PrivateSlotsDal();

    public constructor(private readonly db: RecipeDrizzle) {}

    /**
     * Take the cook's private-slot lock and count their private recipes, inside the caller's transaction (ADR-0073).
     *
     * ⛔ Taken BEFORE the recipe is written, in the transaction that writes it, and the decision made from the number it
     * returns belongs to that same transaction: a count read anywhere else is the race the lock closes. When this
     * transaction also takes the import allowance lock, that lock comes first.
     *
     * @param tx - The write's open transaction.
     * @param ownerId - The cook (the verified principal, never a request field).
     * @returns The cook's private, published, undeleted recipes.
     * @sideEffect Takes a transaction-scoped advisory lock keyed by the cook.
     */
    public async lockAndCountPrivateSlots(tx: RecipeTx, ownerId: string): Promise<number> {
        return this.slotsDal.lockAndCount(tx, ownerId);
    }

    /**
     * The cook's private, published, undeleted recipes WITHOUT the lock: for the slot-usage display, never for a decision.
     *
     * @param ownerId - The cook.
     */
    public async countPrivateSlots(ownerId: string): Promise<number> {
        return this.slotsDal.count(this.db, ownerId);
    }

    /**
     * An active recipe's CURRENT slot and source facts, read `FOR UPDATE` inside the caller's transaction (ADR-0073,
     * ADR-0089).
     *
     * A visibility decision is made against the values held under the lock, not the ones read before the transaction opened:
     * set-visibility does not bump the version, so a compare-and-swap on `expectedVersion` cannot see a visibility that
     * changed in between, and a status change made by another request must be seen too ("already private and published"
     * means the recipe already holds its slot; a draft holds none). The source is read here for the same reason: a PATCH
     * that states a web link makes the recipe a private-only web copy, and set-visibility must judge that, not the source
     * it read before.
     *
     * @param tx - The open transaction.
     * @param id - The recipe.
     * @returns The facts, or `undefined` when no active recipe has that id.
     * @sideEffect Row-locks the `recipes` row until the transaction ends.
     */
    public async lockSlotFacts(tx: RecipeTx, id: string): Promise<LockedRecipeFacts | undefined> {
        const [row] = await tx
            .select({
                visibility: recipes.visibility,
                status: recipes.status,
                origin: recipes.origin,
                contentPastedAt: recipes.contentPastedAt,
                clonedFromId: recipes.clonedFromId,
                sourceAttribution: recipes.sourceAttribution,
                sourceUrl: recipes.sourceUrl,
                sourceConfirmedAt: recipes.sourceConfirmedAt,
                sourceCorrectionHold: recipes.sourceCorrectionHold,
                sourceRecordId: recipes.sourceRecordId,
            })
            .from(recipes)
            .where(and(eq(recipes.id, id), activeRecipe()))
            .for('update');
        const decoded = withDecodedSource(row);

        if (decoded === undefined) {
            return undefined;
        }

        const { sourceRecordId, ...facts } = decoded;

        return { ...facts, record: { origin: row.origin, sourceRecordId } };
    }

    /**
     * Forget the captured private owner of foods food now reports public (ADR-0029 section 4). Promotion is one-way, so
     * the capture is stale for good; clearing it lets every shared surface and the database's own rule see the food as
     * public. Runs INSIDE the write's transaction, before the recipe is written.
     *
     * @param tx - The open transaction.
     * @param foodIds - Root food ids food reported public.
     * @sideEffect Updates `food_lookups.food_owner_id` to NULL for those foods.
     */
    public async clearPublicFoodOwners(tx: RecipeTx, foodIds: readonly string[]): Promise<void> {
        if (foodIds.length === 0) {
            return;
        }

        await tx.execute(sql`
            UPDATE food_lookups SET food_owner_id = NULL
             WHERE food_id = ANY(${sql.param([...foodIds])}) AND food_owner_id IS NOT NULL
        `);
    }

    /**
     * The recipe's lines bound to a private food, by position, as the database's own rule states it
     * (`recipe_private_food_lines`, migration 0064). The LAST statement of a write that can leave the recipe public: any
     * row aborts the write.
     *
     * @param tx - The open transaction.
     * @param recipeId - The recipe.
     * @returns The refused lines, in line order.
     * @sideEffect Reads.
     */
    public async privateFoodLines(
        tx: RecipeTx,
        recipeId: string,
    ): Promise<{ readonly sortOrder: number; readonly foodId: string }[]> {
        const result = await tx.execute<{ sort_order: number; food_id: string }>(
            sql`SELECT sort_order, food_id FROM recipe_private_food_lines(${recipeId}::uuid)`,
        );

        return result.rows.map((row) => ({ sortOrder: row.sort_order, foodId: row.food_id }));
    }

    /**
     * Run `fn` as one Postgres Unit-of-Work over this DAL's client (S-R1).
     *
     * The seam that lets `RecipesService` commit a recipe and its `recipe_versions` row together — the
     * same shape `CollectionsDal.transaction` already exposes for a clone plus its membership rows.
     *
     * ⛔ A collaborator enlisted in the returned handle must NEVER call `this.db.transaction` itself.
     * Drizzle's `db.transaction` on a pool-backed client takes a SECOND CONNECTION rather than opening a
     * savepoint, so it cannot see the outer transaction's uncommitted rows and does not roll back with
     * it — and against this service's pool (no `max`, so 10; no `connectionTimeoutMillis`, so waiters
     * block forever) that shape deadlocks permanently at ten concurrent saves. Real nesting is
     * `tx.transaction`.
     *
     * @sideEffect Opens a transaction; every write `fn` performs commits or rolls back together.
     */
    public async transaction<T>(fn: (tx: RecipeTx) => Promise<T>): Promise<T> {
        return this.db.transaction(fn);
    }

    /**
     * Insert a golden recipe row and its ordered steps in one transaction.
     *
     * @param input - The recipe to insert.
     * @param enlistIn - An open transaction to join; omitted, this opens its own.
     * @sideEffect Inserts one `recipes` row and 0..n `recipe_steps` rows.
     */
    public async create(input: CreateRecipeInput, enlistIn?: RecipeTx): Promise<RecipeAggregate> {
        const run = async (tx: RecipeTx): Promise<RecipeAggregate> => {
            const [recipe] = await tx
                .insert(recipes)
                .values({
                    ownerId: input.ownerId,
                    title: input.title,
                    description: input.description ?? null,
                    cuisine: input.cuisine ?? null,
                    visibility: input.visibility,
                    servings: input.servings,
                    prepTimeMinutes: input.prepTimeMinutes,
                    cookTimeMinutes: input.cookTimeMinutes,
                    totalTimeMinutes: input.totalTimeMinutes,
                    // Difficulty is set only when the author stated one; omitted otherwise so the column
                    // stays NULL ("not stated"). No default is ever fabricated (FR-001b).
                    ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
                    ...(input.mealType !== undefined ? { mealType: input.mealType } : {}),
                    // Publication status (W8-a.3) — omitted → the column defaults to 'published'.
                    ...(input.status !== undefined ? { status: input.status } : {}),
                    tags: input.tags,
                    dietaryFlags: input.dietaryFlags,
                    ingredientNamesText: input.ingredientNamesText,
                    // Denormalized author handle (W8-a.2) — omitted → NULL until the fan-out/backfill fills it.
                    ...(input.authorDisplayName !== undefined ? { authorDisplayName: input.authorDisplayName } : {}),
                    ...(input.authorUsername !== undefined ? { authorUsername: input.authorUsername } : {}),
                    // Provenance is only present when cloning; omit otherwise so the column defaults apply.
                    ...(input.record === undefined
                        ? createOriginColumns(input)
                        : { origin: Origin.ORIGIN_UNSTATED, ...input.record }),
                    ...(input.contentPastedAt !== undefined ? { contentPastedAt: input.contentPastedAt } : {}),
                    ...(input.sourceUrl !== undefined ? { sourceUrl: input.sourceUrl } : {}),
                    ...(input.sourceAttribution !== undefined ? { sourceAttribution: input.sourceAttribution } : {}),
                    ...(input.clonedFromId !== undefined ? { clonedFromId: input.clonedFromId } : {}),
                    ...(input.hasSubstantiveEdit !== undefined ? { hasSubstantiveEdit: input.hasSubstantiveEdit } : {}),
                })
                .returning();

            if (!recipe) {
                throw new Error('RecipesDal.create: insert returned no recipe row');
            }

            const steps = await this.insertSteps(tx, recipe.id, input.steps);
            const ingredients = await this.linkDal.replaceForRecipe(tx, recipe.id, input.ingredients);

            return { recipe, steps, ingredients };
        };

        return enlistIn ? run(enlistIn) : this.db.transaction(run);
    }

    /**
     * Load one active (non-tombstoned) recipe ROW — no steps, no ingredients.
     *
     * The read an authorization check needs: visibility and ownership are both columns of this row, so a
     * caller that only asks "may this viewer act on this recipe?" pays one primary-key read instead of the
     * aggregate. {@link findById} is built on it, so the two cannot disagree about what a tombstone is.
     *
     * @param id - The recipe id.
     * @returns The row, or `undefined` when no active recipe has that id.
     * @sideEffect Reads `recipes`.
     */
    public async findRowById(id: string): Promise<ReadableRecipeRow | undefined> {
        const [recipe] = await this.db
            .select(readableRecipeColumns())
            .from(recipes)
            .where(and(eq(recipes.id, id), activeRecipe()))
            .limit(1);

        return recipe;
    }

    /**
     * The two facts the OWNER's `hiddenReason` is decided from, for one recipe, by the database's own rule: the read function's
     * answer and the cook-evidence term. One read behind every detail response (create, update and the rest return an aggregate
     * that never carried the hold), so no caller changes.
     *
     * @param id - The recipe id.
     * @param ownerId - The owner reading it; the evidence term is selected for this id's rows only.
     * @returns The facts, or `undefined` when no active recipe has that id.
     * @sideEffect Reads `recipes`.
     */
    public async findOwnerHiddenFacts(id: string, ownerId: string): Promise<OwnerHiddenFacts | undefined> {
        const [facts] = await this.db
            .select({
                ownerHeldFromReaders: ownerHeldFromReadersSql(ownerId),
                hasCookSourceEvidence: cookSourceEvidenceOf(ownerId),
            })
            .from(recipes)
            .where(and(eq(recipes.id, id), activeRecipe()))
            .limit(1);

        return facts;
    }

    /**
     * Load one active (non-tombstoned) recipe + its steps and ingredients.
     *
     * @returns The aggregate, or `undefined` when no active recipe has that id.
     * @sideEffect Reads `recipes`, `recipe_steps` and `ingredients`.
     */
    public async findById(id: string): Promise<ReadableRecipeAggregate | undefined> {
        const recipe = await this.findRowById(id);

        if (!recipe) {
            return undefined;
        }

        const steps = await this.loadSteps(this.db, [recipe.id]);
        const ingredients = await this.linkDal.loadByRecipeIds(this.db, [recipe.id]);

        return { recipe, steps, ingredients };
    }

    /**
     * Read the material for an enriched `409 VERSION_CONFLICT` (W8-a.5) in ONE REPEATABLE READ transaction,
     * so the current server aggregate and the two version rows are read from a single coherent snapshot — a
     * third concurrent writer cannot make the returned `server` a version ahead of the `currentVersion` this
     * reports. Returns the current aggregate plus the `recipe_versions` rows for the client's `expectedVersion`
     * (the conflict base — absent when evicted past the DB retention window) and the current version, which
     * is the one the returned `server` side reports.
     *
     * @returns The conflict material, or `undefined` when the recipe is missing/tombstoned (→ a 404, not a 409).
     * @sideEffect Read-only (reads `recipes`, `recipe_steps`, `ingredients`, `recipe_versions`).
     */
    public async readConflict(
        id: string,
        expectedVersion: number,
    ): Promise<
        { current: RecipeAggregate; baseVersion?: RecipeVersionRow; serverVersion?: RecipeVersionRow } | undefined
    > {
        return this.db.transaction(async (tx) => {
            await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ`);

            const [recipe] = await tx
                .select()
                .from(recipes)
                .where(and(eq(recipes.id, id), activeRecipe()))
                .limit(1);

            if (!recipe) {
                return undefined;
            }

            const steps = await this.loadSteps(tx, [recipe.id]);
            const ingredients = await this.linkDal.loadByRecipeIds(tx, [recipe.id]);

            const versionRows = await tx
                .select()
                .from(recipeVersions)
                .where(
                    and(
                        eq(recipeVersions.recipeId, id),
                        inArray(recipeVersions.versionNumber, [expectedVersion, recipe.currentVersion]),
                    ),
                );

            const baseVersion = versionRows.find((row) => row.versionNumber === expectedVersion);
            const serverVersion = versionRows.find((row) => row.versionNumber === recipe.currentVersion);

            return {
                current: { recipe, steps, ingredients },
                ...(baseVersion !== undefined ? { baseVersion } : {}),
                ...(serverVersion !== undefined ? { serverVersion } : {}),
            };
        });
    }

    /**
     * Load the nutrition inputs for MANY recipes in ONE query, scoped to what `viewerId` may read.
     *
     * ⛔ **AUTHORIZATION IS THE `WHERE` CLAUSE.** The filter is the shared {@link readableBy} predicate, so a
     * recipe the caller may not read is never loaded, and therefore cannot be answered for — which is the
     * deferred-nutrition contract's authorization signal (a recipe absent from the response map means "not
     * yours", never "no data"). Composing the predicate rather than re-listing its three terms is what keeps
     * the W8-a.3 draft boundary in force here: a free-tier draft is `visibility='public'`, so a visibility
     * term alone would leak it.
     *
     * ⛔ **LEFT join, not inner.** A recipe with no ingredient lines is a real state the endpoint reports as
     * `unaccounted{no_resolved_ingredients}`. An inner join would drop it from the result set, where absence
     * means "not visible to you" — turning a data fact into an authorization answer.
     *
     * ONE round trip for the whole batch is the point of the endpoint: the surface asking is a card grid, and
     * a per-recipe read would reintroduce exactly the N+1 the deferred lookup exists to remove.
     *
     * @param recipeIds - The recipes to load (already capped by the request schema).
     * @param viewerId - The requesting principal's app-user ULID.
     * @returns One entry per READABLE recipe, in no guaranteed order; unreadable and unknown ids are absent.
     * @sideEffect Reads `recipes` and `ingredients`.
     */
    public async findNutritionInputs(recipeIds: readonly string[], viewerId: string): Promise<RecipeNutritionInput[]> {
        if (recipeIds.length === 0) {
            return [];
        }

        const rows = await this.db
            .select({ recipe: recipes, line: ingredients })
            .from(recipes)
            .leftJoin(ingredients, eq(ingredients.recipeId, recipes.id))
            .where(and(inArray(recipes.id, [...recipeIds]), readableBy(viewerId)))
            .orderBy(asc(recipes.id), asc(ingredients.sortOrder));

        const byRecipe = new Map<string, RecipeNutritionInput>();

        for (const row of rows) {
            const existing = byRecipe.get(row.recipe.id);
            const input = existing ?? { recipeId: row.recipe.id, servings: row.recipe.servings, lines: [] };

            if (existing === undefined) {
                byRecipe.set(row.recipe.id, input);
            }

            // `null` is the LEFT JOIN's "this recipe has no lines" row, not a line to account for.
            if (row.line !== null) {
                input.lines.push(row.line);
            }
        }

        return [...byRecipe.values()];
    }

    /**
     * List one owner's active recipes, newest-first by default, with pagination. Recipes with an equal sort value come
     * by id, ascending, so every read gives the same order.
     *
     * @sideEffect Reads `recipes` (page + count) and the page's cover photos.
     */
    public async findAll(options: FindAllOptions): Promise<FindAllResult> {
        const { ownerId, page, pageSize, sortBy } = options;
        const where = and(eq(recipes.ownerId, ownerId), activeRecipe());
        const offset = (page - 1) * pageSize;

        const orderBy =
            sortBy === 'title'
                ? asc(recipes.title)
                : sortBy === 'createdAt'
                  ? desc(recipes.createdAt)
                  : desc(recipes.updatedAt);

        const pageRows = await this.db
            .select({
                ...getTableColumns(recipes),
                ownerHeldFromReaders: ownerHeldFromReadersSql(ownerId),
                hasCookSourceEvidence: cookSourceEvidenceOf(ownerId),
            })
            .from(recipes)
            .where(where)
            .orderBy(orderBy, asc(recipes.id))
            .limit(pageSize)
            .offset(offset);

        const countRows = await this.db
            .select({ count: sql<number>`count(*)::int` })
            .from(recipes)
            .where(where);
        const total = countRows[0]?.count ?? 0;

        const ids = pageRows.map((row) => row.id);
        const coverKeys = ids.length > 0 ? await this.loadCoverKeys(ids) : new Map<string, string>();
        const publicFacts = ids.length > 0 ? await this.loadPublicFacts(ids) : new Map<string, PublicFacts>();

        return {
            rows: pageRows.map((selected) => {
                const { ownerHeldFromReaders, hasCookSourceEvidence, ...recipe } = selected;
                const coverPhotoKey = coverKeys.get(recipe.id);
                const facts = publicFacts.get(recipe.id);

                return {
                    recipe,
                    ownerHeldFromReaders,
                    hasCookSourceEvidence,
                    holdsPrivateFood: facts?.holds === true,
                    ...(facts?.reason ? { notKeepableReason: facts.reason } : {}),
                    ...(coverPhotoKey !== undefined ? { coverPhotoKey } : {}),
                };
            }),
            total,
        };
    }

    /**
     * What stands between each of a page's recipes and Public, in ONE query by the database's own rules: whether it holds a
     * private food (`recipe_holds_private_food`, migration 0064) and why it cannot stay public
     * (`recipe_not_keepable_reason`, migration 0114). It goes by the page's ids, not into the page's select, which the
     * database works out for the skipped rows too.
     *
     * @param ids - The page's recipe ids.
     * @returns The two facts by recipe id.
     * @sideEffect Reads.
     */
    private async loadPublicFacts(ids: readonly string[]): Promise<ReadonlyMap<string, PublicFacts>> {
        const result = await this.db.execute<{ id: string } & PublicFacts>(
            sql`SELECT id, recipe_holds_private_food(id) AS holds, recipe_not_keepable_reason(recipes, ${PRIVATE_ONLY_SOURCE_KEYS_JSON}::jsonb) AS reason FROM recipes WHERE id = ANY(${sql.param([...ids])}::uuid[])`,
        );

        return new Map(result.rows.map((row) => [row.id, row]));
    }

    /**
     * Resolve the cover object key for a page of recipes in ONE query (CR-001 / FR-001c), by the cover rule of
     * {@link coverPhotoLateral}. Because `sort_order` is not unique, the tiebreak (`created_at`, then the `id` PK)
     * is part of that rule, so the same recipe yields the same cover across requests. It uses
     * `idx_recipe_photos_recipe_cover`. A recipe with no photo to show is absent from the map.
     *
     * @sideEffect Reads `recipe_photos`.
     */
    private async loadCoverKeys(recipeIds: string[]): Promise<Map<string, string>> {
        const idList = sql.join(
            recipeIds.map((id) => sql`${id}`),
            sql`, `,
        );
        // The lateral correlates on `recipes`, so the table takes no alias here.
        const result = await this.db.execute<{ id: string; cover_photo_key: string }>(sql`
            SELECT recipes.id, cp.cover_photo_key
            FROM recipes
            JOIN ${coverPhotoLateral()} ON true
            WHERE recipes.id IN (${idList})
        `);

        const covers = new Map<string, string>();

        for (const row of result.rows) {
            covers.set(row.id, row.cover_photo_key);
        }

        return covers;
    }

    /**
     * Apply a partial content update to an active recipe, bumping `current_version` by one. When
     * `input.steps` is present the entire step list is replaced.
     *
     * @returns The updated aggregate, or `undefined` when no active recipe has that id.
     * @sideEffect Updates the `recipes` row and (optionally) rewrites `recipe_steps`.
     */
    public async update(
        id: string,
        input: UpdateRecipeInput,
        enlistIn?: RecipeTx,
    ): Promise<RecipeAggregate | undefined> {
        const run = async (tx: RecipeTx): Promise<RecipeAggregate | undefined> => {
            const [recipe] = await tx
                .update(recipes)
                .set({
                    ...(input.title !== undefined ? { title: input.title } : {}),
                    ...(input.description !== undefined ? { description: input.description } : {}),
                    ...(input.cuisine !== undefined ? { cuisine: input.cuisine } : {}),
                    ...(input.servings !== undefined ? { servings: input.servings } : {}),
                    ...(input.prepTimeMinutes !== undefined ? { prepTimeMinutes: input.prepTimeMinutes } : {}),
                    ...(input.cookTimeMinutes !== undefined ? { cookTimeMinutes: input.cookTimeMinutes } : {}),
                    ...(input.totalTimeMinutes !== undefined ? { totalTimeMinutes: input.totalTimeMinutes } : {}),
                    // Three-state difficulty (FR-001b): absent → key omitted (unchanged); a value → set;
                    // explicit `null` → written as NULL (cleared). The `!== undefined` guard is what keeps
                    // "clear" (null) distinct from "leave unchanged" (absent) — do not collapse them.
                    ...(input.difficulty !== undefined ? { difficulty: input.difficulty } : {}),
                    ...(input.mealType !== undefined ? { mealType: input.mealType } : {}),
                    // Publication status (W8-a.3) — absent leaves it unchanged; a value sets it (publish/re-draft).
                    ...(input.status !== undefined ? { status: input.status } : {}),
                    ...(input.provenance !== undefined ? provenanceColumns(input.provenance) : {}),
                    // Once set, never cleared, and the first instant is kept: the rule is only ever made stricter by the flag.
                    ...(input.contentPasted === true
                        ? { contentPastedAt: sql`COALESCE(${recipes.contentPastedAt}, now())` }
                        : {}),
                    ...(input.visibility !== undefined ? { visibility: input.visibility } : {}),
                    ...(input.tags !== undefined ? { tags: input.tags } : {}),
                    ...(input.dietaryFlags !== undefined ? { dietaryFlags: input.dietaryFlags } : {}),
                    ...(input.ingredientNamesText !== undefined
                        ? { ingredientNamesText: input.ingredientNamesText }
                        : {}),
                    ...(input.hasSubstantiveEdit !== undefined ? { hasSubstantiveEdit: input.hasSubstantiveEdit } : {}),
                    currentVersion: sql`${recipes.currentVersion} + 1`,
                    updatedAt: new Date(),
                })
                // Atomic compare-and-swap on the version: the row advances ONLY if it is still at
                // `expectedVersion`. A concurrent update that already bumped it makes this match 0 rows,
                // which the service turns into VERSION_CONFLICT — closing the lost-update race a separate
                // read-then-check leaves open.
                .where(and(eq(recipes.id, id), activeRecipe(), eq(recipes.currentVersion, input.expectedVersion)))
                .returning();

            if (!recipe) {
                return undefined;
            }

            let steps: RecipeStepRow[];

            if (input.steps !== undefined) {
                await tx.delete(recipeSteps).where(eq(recipeSteps.recipeId, id));
                steps = await this.insertSteps(tx, id, input.steps);
            } else {
                steps = await this.loadSteps(tx, [id]);
            }

            // Replace the whole ingredient link set when the patch carries `ingredients`; otherwise leave
            // the existing links untouched and return them as-is.
            const ingredients =
                input.ingredients !== undefined
                    ? await this.linkDal.replaceForRecipe(tx, id, input.ingredients)
                    : await this.linkDal.loadByRecipeIds(tx, [id]);

            return { recipe, steps, ingredients };
        };

        return enlistIn ? run(enlistIn) : this.db.transaction(run);
    }

    /**
     * Soft-delete (tombstone) an active recipe by setting `deleted_at`.
     *
     * @returns `true` when an active row was tombstoned, `false` when none matched (already gone).
     * @sideEffect Sets `deleted_at` on the `recipes` row.
     */
    public async softDelete(id: string): Promise<boolean> {
        const now = new Date();
        const deleted = await this.db
            .update(recipes)
            .set({ deletedAt: now, updatedAt: now })
            .where(and(eq(recipes.id, id), activeRecipe()))
            .returning({ id: recipes.id });

        return deleted.length > 0;
    }

    /**
     * Set an active recipe's visibility WITHOUT bumping `current_version` or touching content — a
     * visibility toggle is a metadata change, not a content revision (C-004 / T050). Authorization and
     * the C-004 policy decision live in `RecipesService`.
     *
     * @param enlistIn - The open transaction to write in. REQUIRED (ADR-0073): a move to private is decided under the per-user
     *   lock in a transaction, and a write that fell back to the base client would commit outside it.
     * @param provenance - A statement the same request made (the source correction, ADR-0089): its columns are written in this
     *   same UPDATE, so "I wrote this" and Make public are one write. ABSENT leaves the source alone.
     * @param confirmsSource - Whether this request confirms the source answer (`confirmsSource`, KTD-3): `source_confirmed_at` is
     *   set in this same UPDATE, once, and the database refuses any later change.
     * @returns The updated aggregate, or `undefined` when no active recipe has that id.
     * @sideEffect Updates the `recipes` row's `visibility` + `updated_at` (and the four source columns, when stated).
     */
    public async setVisibility(
        id: string,
        visibility: RecipeVisibility,
        enlistIn: RecipeTx,
        provenance?: UpdateRecipeInput['provenance'],
        confirmsSource = false,
    ): Promise<RecipeAggregate | undefined> {
        const writer = enlistIn;
        const [recipe] = await writer
            .update(recipes)
            .set({
                ...(provenance !== undefined ? provenanceColumns(provenance) : {}),
                ...(confirmsSource ? { sourceConfirmedAt: sql`COALESCE(${recipes.sourceConfirmedAt}, now())` } : {}),
                visibility,
                updatedAt: new Date(),
            })
            .where(and(eq(recipes.id, id), activeRecipe()))
            .returning();

        if (!recipe) {
            return undefined;
        }

        const steps = await this.loadSteps(writer, [recipe.id]);
        const ingredients = await this.linkDal.loadByRecipeIds(writer, [recipe.id]);

        return { recipe, steps, ingredients };
    }

    /** Insert step rows for a recipe and return them ordered. */
    private async insertSteps(writer: Writer, recipeId: string, steps: StepInput[]): Promise<RecipeStepRow[]> {
        if (steps.length === 0) {
            return [];
        }

        return writer.insert(recipeSteps).values(toStepRows(recipeId, steps)).returning();
    }

    /** Load steps for one or more recipes, ordered by recipe then step number. */
    private async loadSteps(reader: Pick<RecipeDrizzle, 'select'>, recipeIds: string[]): Promise<RecipeStepRow[]> {
        return reader
            .select()
            .from(recipeSteps)
            .where(inArray(recipeSteps.recipeId, recipeIds))
            .orderBy(asc(recipeSteps.recipeId), asc(recipeSteps.stepNumber));
    }
}
