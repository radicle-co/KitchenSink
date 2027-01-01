/**
 * T040 / T140 — the Collections service: CRUD, membership, no-cascade delete, and the visibility
 * toggle (FR-010), all ownership-enforced.
 *
 * Ownership is THE authorization boundary: every read/mutation of a specific collection first resolves
 * it and asserts `collection.ownerId === principal.userId`. A missing collection is a
 * `NotFoundException` (→ 404); a collection owned by someone else is a `RecipeDomainError` NOT_OWNER
 * (→ 403) — matching the OpenAPI 403/404 split so existence is only revealed to the owner.
 *
 * `deleteCollection` is **no-cascade**: it removes the collection (and, via FK, its junction rows) but
 * never the recipes themselves — a recipe in multiple collections survives the delete of any one.
 */
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { RecipeCollectionAddedVia, recipeVisibilitySchema, type RecipeVisibility } from '@kitchensink/recipe-core';

import { assertNotContained } from '../common/containment.error.js';
import type { ActingPrincipal, TieredActingPrincipal } from '../auth/principal.js';
import { toPageEnvelope } from '../common/pagination.js';
import { resolveCdnUrl } from '../photos/photoView.js';
import { RECIPE_PHOTOS_CDN_URL } from '../recipes/recipes.tokens.js';
import type { CollectionRow } from '../database/schema/collections.js';
import { AuthorHandlesDal } from '../authors/dal/authorHandles.dal.js';
import { AnalyticsService } from '../analytics/analytics.service.js';
import { CollectionsDal } from './dal/collections.dal.js';
import { isRecipeViewableBy } from '../recipes/domain/recipeVisibility.js';
import { hiddenReasonOfRow } from '../recipes/mappers/hiddenReasonOfRow.js';
import { recipeRowToDomain } from '../recipes/mappers/recipeRowToDomain.js';
import {
    collectionNotClonedError,
    collectionNotOwnedError,
    invalidVisibilityError,
    privateCollectionNotPermittedError,
    pullDriftError,
    recipeNotFoundError,
} from './collections.errors.js';
import { defaultCollectionVisibility, evaluateCollectionVisibility } from './domain/collectionVisibilityPolicy.js';
import { computePullDiff, pullDiffsAgree } from './domain/pullDiff.js';
import { decodableRows, unreadableOriginLine } from '../recipes/domain/decodableRows.js';
import { COLLECTION_COVER_LIMIT } from './collections.schema.js';
import type {
    CloneCollectionRequest,
    CollectionListItem,
    CollectionListResponse,
    CollectionRecipeMembershipResponse,
    CollectionResponse,
    CollectionWithRecipesResponse,
    CreateCollectionRequest,
    ListCollectionsQuery,
    PullDiff,
    PullFromSourceResponse,
    UpdateCollectionRequest,
} from './collections.schema.js';

/** REQ-049b — the hard cap on collections a single owner may hold, enforced by {@link CollectionsService.createCollection}. */
export const MAX_COLLECTIONS_PER_OWNER = 50;

/**
 * Map a `collections` row to the `Collection` wire shape (ISO dates; nulls → absent).
 *
 * The `visibility` cast crosses the STORAGE→WIRE boundary deliberately and in one direction: the column is
 * `text` (guarded by a DB `CHECK`), and the wire type is `recipe-core`'s `RecipeVisibility`. It is cast to
 * the WIRE type, never to drizzle's `CollectionVisibility` — a storage type must not be what the contract
 * says (the drift this vertical's schema settled). The two value sets are tied together by
 * `COLLECTION_VISIBILITIES … satisfies readonly RecipeVisibility[]` in the drizzle schema, so a divergence
 * fails the build there rather than silently here.
 */
function toCollectionResponse(
    row: CollectionRow,
    sourceOwnerUsernames: ReadonlyMap<string, string>,
    recipeCount?: number,
): CollectionResponse {
    const response: CollectionResponse = {
        id: row.id,
        ownerId: row.ownerId,
        name: row.name,
        visibility: row.visibility as RecipeVisibility,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    };

    return {
        ...response,
        ...(row.description !== null ? { description: row.description } : {}),
        ...(row.sourceCollectionId !== null ? { sourceCollectionId: row.sourceCollectionId } : {}),
        ...(row.sourceOwnerDisplayName !== null ? { sourceOwnerDisplayName: row.sourceOwnerDisplayName } : {}),
        ...usernameOf(row, sourceOwnerUsernames),
        ...(row.sourceCollectionName !== null ? { sourceCollectionName: row.sourceCollectionName } : {}),
        ...(row.lastPulledAt !== null ? { lastPulledAt: row.lastPulledAt.toISOString() } : {}),
        ...(recipeCount !== undefined ? { recipeCount } : {}),
    };
}

/** The `sourceOwnerUsername` field for one row, when its source owner has one. Pure. */
function usernameOf(row: CollectionRow, usernames: ReadonlyMap<string, string>): { sourceOwnerUsername?: string } {
    const username = row.sourceCollectionId === null ? undefined : usernames.get(row.sourceCollectionId);

    return username === undefined ? {} : { sourceOwnerUsername: username };
}

/**
 * Whether `viewerId` may see a collection as a clone or pull source: it is public, or the viewer's own.
 * The one rule behind both `cloneCollection` and the pull path. Pure.
 */
function isCollectionVisibleTo(collection: CollectionRow, viewerId: string): boolean {
    return collection.visibility === 'public' || collection.ownerId === viewerId;
}

@Injectable()
export class CollectionsService {
    private readonly logger = new Logger(CollectionsService.name);

    public constructor(
        @Inject(CollectionsDal) private readonly dal: CollectionsDal,
        @Inject(AuthorHandlesDal) private readonly authorHandles: AuthorHandlesDal,
        // Required, not optional: every construction site must decide what analytics receives (the
        // 015 plan's compile-error philosophy for load-bearing new collaborators).
        @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
        // The CDN base a member's cover key resolves against — the one the recipe reads use (`RECIPE_PHOTOS_CDN_URL`).
        @Inject(RECIPE_PHOTOS_CDN_URL) private readonly photosCdnUrl: string,
    ) {}

    /**
     * Create a collection owned by `owner`. Visibility defaults by tier (owner 2026-10-13): `private` for a premium cook
     * (FR-010), `public` for a free-tier one, who may not hold a private collection at all — see
     * {@link evaluateCollectionVisibility}.
     *
     * REQ-049b: an owner may hold at most {@link MAX_COLLECTIONS_PER_OWNER} collections. Delegates to
     * {@link CollectionsDal.createIfUnderCap}, which enforces the cap ATOMICALLY (COUNT + INSERT in one
     * advisory-locked transaction) rather than as two separate round trips — see that method's doc for why
     * a bare "COUNT here, then create" would leave a race two concurrent creates could both slip through.
     *
     * @throws `COLLECTION_LIMIT_REACHED` when the owner already holds {@link MAX_COLLECTIONS_PER_OWNER}
     *   collections.
     */
    public async createCollection(
        owner: TieredActingPrincipal,
        input: CreateCollectionRequest,
    ): Promise<CollectionResponse> {
        const visibility = input.visibility ?? defaultCollectionVisibility(owner);

        assertTierAllows(owner, visibility);

        // ADR-0040: a public collection enters community discovery — refused for a contained test principal.
        assertMayPublish(owner, visibility);

        const row = await this.dal.createIfUnderCap(
            {
                ownerId: owner.userId,
                name: input.name,
                description: input.description,
                visibility,
            },
            MAX_COLLECTIONS_PER_OWNER,
        );

        return toCollectionResponse(row, await this.sourceUsernamesOf([row]));
    }

    /**
     * The source owners' current usernames for the clones among `rows`, in ONE lookup — and none at all when no row
     * is a clone, which is every collection a cook made themselves.
     *
     * @sideEffect Reads the database through the DAL when any row has a source.
     */
    private async sourceUsernamesOf(rows: readonly CollectionRow[]): Promise<ReadonlyMap<string, string>> {
        const sourceIds = [
            ...new Set(rows.flatMap((row) => (row.sourceCollectionId === null ? [] : [row.sourceCollectionId]))),
        ];

        return sourceIds.length === 0 ? new Map() : this.dal.sourceOwnerUsernames(sourceIds);
    }

    /** List the caller's own collections as a paginated envelope (newest first). */
    public async listCollections(ownerId: string, page: ListCollectionsQuery): Promise<CollectionListResponse> {
        const limit = page.pageSize;
        const offset = (page.page - 1) * page.pageSize;
        const { rows, total } = await this.dal.listByOwner(ownerId, limit, offset);
        // The caller owns every collection listed, so they are the viewer the member summary is scoped to.
        const summaries = await this.dal.memberSummaries(
            rows.map((row) => row.id),
            ownerId,
        );
        const usernames = await this.sourceUsernamesOf(rows);
        const data = rows.map((row): CollectionListItem => {
            const summary = summaries.get(row.id);

            return {
                ...toCollectionResponse(row, usernames),
                recipeCount: summary?.recipeCount ?? 0,
                coverPhotoUrls: (summary?.coverKeys ?? [])
                    .slice(0, COLLECTION_COVER_LIMIT)
                    .map((key) => resolveCdnUrl(this.photosCdnUrl, key)),
            };
        });

        return {
            data,
            ...toPageEnvelope({ total, page: page.page, pageSize: page.pageSize, rowCount: rows.length }),
        };
    }

    /** Get one owned collection with its recipes (non-tombstoned AND viewable by the caller). */
    public async getCollection(ownerId: string, id: string): Promise<CollectionWithRecipesResponse> {
        const collection = await this.requireOwned(ownerId, id);
        // The caller (collection owner) is the viewer: they see public members + their own private ones,
        // never another user's private recipe that was added to (or left in) this collection.
        const recipeRows = await this.dal.listRecipes(id, ownerId);
        // W5 Task 4: carry each member's provenance through onto the embedded recipe (source-indicator
        // checkbox, C3) — the canonical `Recipe` Data Mapper (S-R4) plus the DAL row's `addedVia`, nothing
        // more. `coverPhotoUrl` is deliberately NOT resolved here — no cover LATERAL runs on this embed —
        // so it stays absent; the collection card owns its no-image visual until a cover path is added.
        // This embed emits NO nutrition — see `rowToRecipe` in search.dal.ts for why a pinned "partial"
        // flag was the wrong lie. Fetching it per member would be an N+1 on a collection page; a caller that
        // needs the numbers asks `POST /api/v1/recipes/nutrition-batch` for the page's ids in one call.
        const { read: recipes, skipped } = decodableRows(recipeRows, (row) => {
            // The gate is "the viewer owns THIS RECIPE", never "owns the collection": a member is often another cook's.
            const hiddenReason = hiddenReasonOfRow(row, {
                viewerId: ownerId,
                ownerHeldFromReaders: row.ownerHeldFromReaders,
                hasCookSourceEvidence: row.hasCookSourceEvidence,
            });

            return {
                ...recipeRowToDomain(row),
                addedVia: row.addedVia,
                ...(hiddenReason !== undefined ? { hiddenReason } : {}),
            };
        });

        for (const row of skipped) {
            this.logger.error(unreadableOriginLine(row));
        }

        return {
            ...toCollectionResponse(collection, await this.sourceUsernamesOf([collection]), recipes.length),
            recipes,
        };
    }

    /** Update an owned collection (name/description/visibility). Rejects an invalid visibility (FR-010). */
    public async updateCollection(
        owner: TieredActingPrincipal,
        id: string,
        patch: UpdateCollectionRequest,
    ): Promise<CollectionResponse> {
        if (patch.visibility !== undefined) {
            this.assertVisibility(patch.visibility);
            assertMayPublish(owner, patch.visibility);
        }

        const existing = await this.requireOwned(owner.userId, id);

        if (patch.visibility !== undefined) {
            assertTierAllows(owner, patch.visibility, existing.visibility as RecipeVisibility);
        }

        const row = await this.dal.update(id, patch);

        if (!row) {
            throw new NotFoundException('Collection not found');
        }

        return toCollectionResponse(row, await this.sourceUsernamesOf([row]));
    }

    /**
     * Set a collection's visibility (FR-010 / T140): a `public`↔`private` toggle, ownership-enforced,
     * with an invalid value rejected as INVALID_VISIBILITY (→ 400).
     */
    public async setVisibility(
        owner: TieredActingPrincipal,
        id: string,
        visibility: string,
    ): Promise<CollectionResponse> {
        this.assertVisibility(visibility);
        assertMayPublish(owner, visibility);
        const existing = await this.requireOwned(owner.userId, id);

        assertTierAllows(owner, visibility, existing.visibility as RecipeVisibility);
        const row = await this.dal.update(id, { visibility });

        if (!row) {
            throw new NotFoundException('Collection not found');
        }

        return toCollectionResponse(row, await this.sourceUsernamesOf([row]));
    }

    /** Delete an owned collection. No-cascade: the collection's recipes are not deleted. */
    public async deleteCollection(ownerId: string, id: string): Promise<void> {
        await this.requireOwned(ownerId, id);
        await this.dal.deleteById(id);
    }

    /** Add an active recipe to an owned collection (idempotent). */
    public async addRecipe(
        owner: ActingPrincipal,
        collectionId: string,
        recipeId: string,
    ): Promise<CollectionRecipeMembershipResponse> {
        const ownerId = owner.userId;

        await this.requireOwned(ownerId, collectionId);

        const recipe = await this.dal.findActiveRecipe(recipeId);

        // A recipe the caller cannot VIEW must not be addable — otherwise a user could add anyone's
        // private recipe to their own collection and read its body back through `getCollection` (IDOR).
        // Report it as not-found (not 403) so a private recipe's existence is never disclosed to a
        // non-owner. Read-side `listRecipes` re-checks viewability too, so a recipe that goes private
        // AFTER being added is also hidden — this is the fail-fast half of that defense in depth.
        if (!recipe || !isRecipeViewableBy(recipe, { kind: 'user', id: ownerId })) {
            throw recipeNotFoundError(recipeId);
        }

        const { row: membership, created } = await this.dal.addRecipe(
            collectionId,
            recipeId,
            RecipeCollectionAddedVia.MANUAL,
        );

        // U3 save capture — only a genuinely NEW membership is a save event. A replayed add minting
        // credit would diverge save_count from this table permanently (R11) and let a user farm 015's
        // recognition by re-adding the same recipe. Pull/clone paths correctly don't pass through here.
        if (created) {
            // ADR-0040: the ACTING principal, not a bare ULID — the analytics seam decides containment.
            this.analytics.capture({ type: 'recipe_saved', actor: owner, recipeId });
        }

        return {
            collectionId: membership.collectionId,
            recipeId: membership.recipeId,
            addedVia: membership.addedVia as RecipeCollectionAddedVia,
            createdAt: membership.addedAt.toISOString(),
        };
    }

    /** Remove a recipe from an owned collection (no-op if the membership is already absent). */
    public async removeRecipe(ownerId: string, collectionId: string, recipeId: string): Promise<void> {
        await this.requireOwned(ownerId, collectionId);
        await this.dal.removeRecipe(collectionId, recipeId);
    }

    /**
     * Clone a collection into the caller's account as a point-in-time snapshot (FR-011).
     *
     * The seed set is read through the CLONER's eyes — `listRecipes(sourceId, clonerId)` scopes to
     * `public OR owner_id = cloner`, so private recipes the cloner cannot access are excluded exactly
     * as FR-011 requires. Passing the source's owner as the viewer here would leak their private
     * recipes into a stranger's collection, so the cloner is the viewer, always.
     *
     * The clone is fully the cloner's: their ownership, `private` by default (FR-010 — a clone of a
     * public collection is not itself published), and no listener links it back to the source. Later
     * source edits reach it only through an explicit {@link pullFromSource}.
     *
     * **Source attribution is FROZEN at clone time** (W5 Task 2): the source's name and its owner's
     * CURRENT display name (resolved once, here, via {@link AuthorHandlesDal.findByline}) are copied
     * onto the clone row and never resynced — a later rename of the source owner does NOT propagate
     * (CR-003: this is deliberate, not a missed sync). When the handle cannot be resolved yet (no
     * `author_handles` row for that owner), attribution degrades gracefully to the name only.
     *
     * @param clonerId - The app-user ULID performing the clone; becomes the clone's owner.
     * @param sourceId - The collection being cloned.
     * @param overrides - Optional `name` / `description` for the clone (`CloneCollectionRequest`);
     *   absent fields inherit the source's, so a plain clone needs no body at all.
     * @returns The new collection.
     * @throws NotFoundException when the source is missing, or is private and not the caller's own — a
     *   private collection is not discoverable, so its existence is never revealed.
     * @sideEffect Inserts a `collections` row plus one `recipe_collections` row per seeded recipe.
     */
    public async cloneCollection(
        cloner: TieredActingPrincipal,
        sourceId: string,
        overrides: CloneCollectionRequest = {},
    ): Promise<CollectionResponse> {
        const clonerId = cloner.userId;
        const source = await this.dal.findById(sourceId);

        // 404 (not 403) for someone else's private collection: FR-011 clones PUBLIC collections, and a
        // private one must not even be revealed to exist.
        if (!source || !isCollectionVisibleTo(source, clonerId)) {
            throw new NotFoundException('Collection not found');
        }

        // ADR-0040 — AFTER the 404, so containment never confirms a private collection exists: a contained test
        // principal may clone only its own. A foreign clone freezes a real user's handle onto a test row and ties it
        // into that user's erasure (which rewrites every clone's source handle).
        if (source.ownerId !== clonerId) {
            assertNotContained(cloner, 'cloneForeign');
        }

        const seedRecipes = await this.dal.listRecipes(sourceId, clonerId);
        // Frozen attribution (W5 Task 2): resolved ONCE, at clone time, from the CURRENT read model —
        // never re-read on a later source-owner rename (CR-003).
        const sourceOwnerDisplayName = (await this.authorHandles.findByline(source.ownerId))?.displayName;

        // S-R1: the create + the bulk membership seed run in ONE transaction — a mid-seed failure (a
        // constraint violation, a dropped connection) must roll back the collection insert too, never
        // leaving an orphaned `collections` row with zero or a partial membership set behind.
        const clone = await this.dal.transaction(async (tx) => {
            const created = await this.dal.create(
                {
                    ownerId: clonerId,
                    name: overrides.name ?? source.name,
                    description: overrides.description ?? source.description ?? undefined,
                    // A clone takes the cloner's tier default regardless of the source's visibility: private for a
                    // premium cook (publishing is their own, separate decision, FR-010), public for a free-tier
                    // one, who cannot hold a private collection (owner 2026-10-13).
                    visibility: defaultCollectionVisibility(cloner),
                    sourceCollectionId: sourceId,
                    sourceOwnerDisplayName: sourceOwnerDisplayName ?? null,
                    sourceCollectionName: source.name,
                },
                tx,
            );

            await this.dal.addRecipes(
                created.id,
                seedRecipes.map((recipe) => recipe.id),
                RecipeCollectionAddedVia.CLONE_SEED,
                tx,
            );

            return created;
        });

        return toCollectionResponse(clone, await this.sourceUsernamesOf([clone]), seedRecipes.length);
    }

    /**
     * Reconcile a clone with its source's current state — opt-in, per invocation (FR-011).
     *
     * **Additive by design.** New source recipes the caller can see arrive as `added_via = 'pull'`.
     * Recipes the SOURCE owner has since removed from the source are left in place: the clone is the
     * cloner's property and source curation does not reach into it (data-model.md §Clone semantics).
     * Recipes already present are skipped, so a recipe the cloner added themselves keeps its `manual`
     * provenance and is never overwritten (FR-011).
     *
     * FR-011 also says a pull removes "recipes the cloner can no longer access". That need is already
     * met, continuously and without a pull: `listRecipes` filters every membership read by
     * `readableBy` (`recipes/dal/recipePredicates.ts`), so a recipe that goes private or is held from readers vanishes from the
     * clone on the next read. Deleting those rows here would be strictly worse — irreversible, and a
     * recipe restored to public could never return.
     *
     * @param ownerId - The app-user ULID of the clone's owner.
     * @param collectionId - The clone to reconcile.
     * @returns The resulting collection plus the recipe ids this pull added (empty when the source has
     *   nothing new) — the `PullFromSourceResponse` shape fixed by `collections.schema.ts`, this
     *   service's authored zod.
     * @throws NotFoundException when the collection is missing; NOT_OWNER (403) when not the caller's;
     *   COLLECTION_NOT_CLONED (400) when it has no source, or its source no longer exists.
     * @sideEffect Inserts `recipe_collections` rows for newly-pulled recipes.
     */
    public async pullFromSource(
        ownerId: string,
        collectionId: string,
        previewedDiff?: PullDiff,
    ): Promise<PullFromSourceResponse> {
        const { sourceCollectionId } = await this.resolvePullContext(ownerId, collectionId);

        // Read BOTH memberships in one read-only, coherent snapshot and derive the diff via the SAME pure fn
        // the preview used — so the "what will change" the caller confirmed is computed identically here.
        const { cloneIds, sourceIds } = await this.dal.previewMembershipIds(collectionId, sourceCollectionId, ownerId);
        const diff = computePullDiff(sourceIds, cloneIds);

        // Decision 7 drift guard: if the caller echoed the diff they previewed and it no longer matches the
        // live one — because the SOURCE drifted OR the caller changed their OWN clone membership since the
        // preview — do NOT silently apply a different set. Return 409 with the fresh diff so the UI re-previews.
        if (previewedDiff !== undefined && !pullDiffsAgree(previewedDiff, diff)) {
            throw pullDriftError(collectionId, diff);
        }

        // S-R1: the bulk seed + the `last_pulled_at` stamp run in ONE transaction — a failure between the
        // two (or inside the bulk insert itself) must roll back any memberships already written, never
        // leaving a pull half-applied (some new recipes seeded, the "last synced" stamp not advanced, or
        // vice versa). `addRecipes` is idempotent (ON CONFLICT DO NOTHING), so a benign concurrent
        // double-submit inside the tx is still safe.
        const touched = await this.dal.transaction(async (tx) => {
            await this.dal.addRecipes(collectionId, diff.added, RecipeCollectionAddedVia.PULL, tx);

            // W5 Task 3: "last pulled" means the user SYNCED, not "something changed" — stamp it even
            // when `diff.added` is empty.
            return this.dal.touchLastPulled(collectionId, tx);
        });

        return {
            collection: toCollectionResponse(
                touched,
                await this.sourceUsernamesOf([touched]),
                cloneIds.length + diff.added.length,
            ),
            addedRecipeIds: diff.added,
        };
    }

    /**
     * Compute the read-only pull PREVIEW (W8-a.8 / decision 7): the `{ added, removed, unchanged }` diff the
     * client shows before committing. Runs entirely through the DAL's READ-ONLY transaction and the shared
     * pure {@link computePullDiff}, so it CANNOT mutate and is derived identically to the commit. The client
     * echoes this diff back on commit as the drift baseline.
     */
    public async previewPull(ownerId: string, collectionId: string): Promise<PullDiff> {
        const { sourceCollectionId } = await this.resolvePullContext(ownerId, collectionId);

        const { cloneIds, sourceIds } = await this.dal.previewMembershipIds(collectionId, sourceCollectionId, ownerId);

        return computePullDiff(sourceIds, cloneIds);
    }

    /**
     * Resolve the owner-gated collection + its live source id for a pull (preview or commit). Shared so both
     * enforce the identical ownership + source-exists preconditions.
     *
     * @throws NotFoundException / NOT_OWNER (via requireOwned); COLLECTION_NOT_CLONED (400) when the
     *   collection has no source, or the source no longer exists.
     */
    private async resolvePullContext(
        ownerId: string,
        collectionId: string,
    ): Promise<{ collection: CollectionRow; sourceCollectionId: string }> {
        const collection = await this.requireOwned(ownerId, collectionId);

        if (!collection.sourceCollectionId) {
            throw collectionNotClonedError(collectionId);
        }

        // The pointer is ON DELETE SET NULL, but a clone read mid-delete can still carry a stale one —
        // treat a vanished source as "nothing to pull from" rather than dereferencing it.
        const source = await this.dal.findById(collection.sourceCollectionId);

        if (!source) {
            throw collectionNotClonedError(collectionId);
        }

        // The source may have gone private since the clone was made. Same rule and same 404 as `cloneCollection`:
        // a pull must not hand out what a clone would not, and must not reveal that the private source exists.
        if (!isCollectionVisibleTo(source, ownerId)) {
            throw new NotFoundException('Collection not found');
        }

        return { collection, sourceCollectionId: collection.sourceCollectionId };
    }

    /** Resolve a collection and assert the caller owns it; 404 if missing, NOT_OWNER (403) if not owned. */
    private async requireOwned(ownerId: string, id: string): Promise<CollectionRow> {
        const collection = await this.dal.findById(id);

        if (!collection) {
            throw new NotFoundException('Collection not found');
        }

        if (collection.ownerId !== ownerId) {
            throw collectionNotOwnedError(id);
        }

        return collection;
    }

    /**
     * Throw INVALID_VISIBILITY unless `value` is one of the allowed `public` | `private` values.
     *
     * WRITTEN AS A TYPE ASSERTION, and that is the point. The wire schema now narrows `visibility` to the
     * enum, so it is tempting to read this check as dead — it is not: it is the service's INDEPENDENT
     * enforcement of FR-010 / T140, and it is what keeps a caller that bypasses the validation pipe (a
     * direct service call, a future internal path) from writing an unchecked value. Declaring it `asserts`
     * means the runtime guard INFORMS the type system instead of contradicting it, which is what the old
     * raw-`string` input type was really reaching for.
     *
     * The value set comes from `recipe-core`'s `recipeVisibilitySchema` rather than the drizzle
     * `COLLECTION_VISIBILITIES` array: the domain owns the enum, and the drizzle constant already defers to
     * it via `satisfies`.
     */
    private assertVisibility(value: string): asserts value is RecipeVisibility {
        if (!recipeVisibilitySchema.safeParse(value).success) {
            throw invalidVisibilityError(value);
        }
    }
}

/**
 * Refuse a contained test principal's PUBLIC collection (ADR-0040). A no-op for any other visibility or principal.
 *
 * @param owner - The acting principal.
 * @param visibility - The visibility being set.
 * @throws {HttpException} `TEST_PRINCIPAL_CONTAINED` (403) when a contained test principal requests `public`.
 */
function assertMayPublish(owner: ActingPrincipal, visibility: string): void {
    if (visibility !== 'public') {
        return;
    }

    assertNotContained(owner, 'publish');
}

/**
 * Refuse a visibility the cook's tier does not allow (owner 2026-10-13: a private collection is Premium). The rule is
 * `evaluateCollectionVisibility`; this only turns its refusal into the 400.
 *
 * @param owner - The acting principal and its tier.
 * @param visibility - The visibility being set.
 * @param current - The collection's current visibility, on an update.
 * @throws `INVALID_VISIBILITY` (400) carrying `requiredEntitlement: 'premium'` when the tier forbids it.
 */
function assertTierAllows(
    owner: TieredActingPrincipal,
    visibility: RecipeVisibility,
    current?: RecipeVisibility,
): void {
    const decision = evaluateCollectionVisibility({
        principalKind: owner.principalKind,
        containment: owner.containment,
        isPremium: owner.isPremium,
        requested: visibility,
        ...(current !== undefined ? { current } : {}),
    });

    if (!decision.allowed) {
        throw privateCollectionNotPermittedError(decision.reason);
    }
}
