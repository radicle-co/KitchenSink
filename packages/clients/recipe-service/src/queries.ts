/**
 * `queryOptions` factory module for `@kitchensink/recipe-service-client` (W9/P5 — the Repository read
 * seam). Each factory method returns a plain v5 `queryOptions`/`infiniteQueryOptions` object (key +
 * fetcher + cache policy) built from a {@link RecipeServiceClient}; `hooks.ts` is the ONLY current
 * consumer (`useQuery(recipeQueries(client).detail(id))`), but the object is a self-contained,
 * hook-independent value — a future non-hook caller (`queryClient.prefetchQuery`, a loader) can reuse it
 * without re-deriving the key or re-deciding the cache policy.
 *
 * This module owns two things hooks.ts used to own directly:
 *
 *  - {@link recipeServiceKeys} — the query-key factory. It moved here (not to hooks.ts) because the
 *    factories in THIS file build on it; hooks.ts now imports it (and re-exports it, so every existing
 *    `import { recipeServiceKeys } from '../hooks.js'` / `@kitchensink/recipe-service-client/hooks`
 *    keeps working unchanged). Keeping it here also avoids a hooks.ts ⇄ queries.ts import cycle: this
 *    module has no dependency on hooks.ts, hooks.ts depends on this module.
 *  - {@link recipeProjections} — the invalidation REGISTRY a recipe-row write stales: that recipe's own
 *    subtree, every recipe list, the recipe-search namespace, and (DA2) every collection embed.
 *    `hooks.ts`'s `invalidateRecipeProjections` is now a thin loop over this list, so the registry and the
 *    factories read off the exact same four regions — they cannot drift apart.
 *
 * **Per-domain cache policy — a stated decision, not a library default left by omission.** `staleTime`
 * varies by how often the underlying data actually changes:
 *  - Recipe detail/list/photos (`RECIPE_STANDARD_STALE_TIME_MS`, 30s): a recipe's projected fields (title,
 *    cover, rating) change only on an explicit write (edit/rate/photo), never in the background.
 *  - Recipe search (`RECIPE_SEARCH_STALE_TIME_MS`, 15s): shorter, because a search result also reflects
 *    OTHER users' writes (public recipes), so the client should reconcile more often than for its own data.
 *  - Recipe versions/version snapshot (`RECIPE_VERSIONS_STALE_TIME_MS`, 60s): a version list only grows on
 *    a save, and a single version SNAPSHOT is immutable once created — both are the least likely to change
 *    of anything this module reads, so they get the longest policy.
 *  - Collections (`COLLECTION_STALE_TIME_MS`, 30s): same cadence as recipe detail — a collection's own
 *    fields (name/description) and its `recipes` embed change only on an explicit collection write or a
 *    member recipe's write (both already invalidate it explicitly).
 *  - Ingredient search (`INGREDIENT_SEARCH_STALE_TIME_MS`, 15s): typeahead over a catalog that resolves in
 *    the background (async food resolution), so it shares search's tighter policy.
 *  - Ingredient status: left at the library default (`staleTime: 0`, no override). It is governed entirely by its
 *    `refetchInterval` below — a `staleTime` here would fight that mechanism, not complement it.
 *
 * `gcTime` is left at the library default (5 minutes) for every method here: overriding it without a stated
 * eviction-timing requirement would be tuning without a target. `useAllOwnerRecipes` states one and sets its own.
 */
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import type { QueryKey } from '@tanstack/react-query';
import { anySignal, type ClearableSignal } from 'any-signal';

import { FoodResolutionStatus } from '@kitchensink/recipe-core';
import type { Ingredient } from '@kitchensink/recipe-core';
import type {
    IngredientFoodNutritionRequest,
    ParseJobResponse,
    PublicVersionJobResponse,
    RecipeSearchQuery,
} from '@kitchensink/schema-recipe';

import type { RecipeServiceClient } from './client.js';
import { isNotFoundError, isSourceUnavailableError } from './errors.js';
import { shouldRetryRecipeServiceFailure } from './retryPolicy.js';
import { fetchLibraryChunk, type LibraryChunk } from './libraryChunk.js';
import type { ListCollectionsParams, ListRecipesParams, RecipeListSortBy } from './types.js';

/** What the whole-library read is keyed by: only the server's sort — the paging is the read's own. */
export interface LibraryParams {
    readonly sortBy?: RecipeListSortBy;
}

/** One food ref of the batch food nutrition read: a root or a variant. */
type FoodNutritionRef = IngredientFoodNutritionRequest['refs'][number];

/** A ref's identity. The kind is part of it, because a root and a variant may share an id. Pure. */
function foodNutritionRefKey(ref: FoodNutritionRef): string {
    return `${ref.kind}:${ref.id}`;
}

/**
 * The distinct refs, sorted by identity: the one list both the cache key names and the request sends, so a shared
 * cache entry is in one order whoever filled it. Pure.
 *
 * @param refs - The refs a caller asked about, in any order, possibly repeated.
 * @returns The canonical list.
 */
function canonicalFoodNutritionRefs(refs: readonly FoodNutritionRef[]): FoodNutritionRef[] {
    const byKey = new Map(refs.map((ref) => [foodNutritionRefKey(ref), ref] as const));

    return [...byKey.entries()].sort(([a], [b]) => byCodeUnits(a, b)).map(([, ref]) => ref);
}

/** Code-unit order: the order `Array.prototype.sort` gives strings by default, independent of locale. Pure. */
function byCodeUnits(a: string, b: string): number {
    if (a === b) {
        return 0;
    }

    return a < b ? -1 : 1;
}

// ─── Query-key factory ──────────────────────────────────────────────────────────────────────────

/** The segment every nutrition batch is keyed under. */
const RECIPE_NUTRITIONS = ['recipe-service', 'recipes', 'nutrition'] as const;

/**
 * Stable query-key factory for every recipe-service query (use its prefixes for invalidation).
 *
 * Keys nest so that a prefix names exactly one region of the cache: `recipes` covers every recipe query,
 * `recipe(id)` covers one recipe's whole subtree (its detail, versions, and photos), and `recipeLists` /
 * `recipeSearches` cover the params-addressed families whose individual keys a mutation cannot enumerate
 * (it does not know which filters or search terms a screen has cached). Note that `recipeSearches` is NOT
 * under the `recipes` prefix — search is its own namespace, so staling it always takes an explicit call.
 */
export const recipeServiceKeys = {
    all: ['recipe-service'] as const,
    recipes: ['recipe-service', 'recipes'] as const,
    /** Prefix over every `recipeList(params)` — the address for "every cached recipe list, whatever its filters". */
    recipeLists: ['recipe-service', 'recipes', 'list'] as const,
    recipeList: (params: ListRecipesParams = {}) => ['recipe-service', 'recipes', 'list', params] as const,
    /**
     * The "load more" read of the same list — its OWN entry under `recipeLists`, never `recipeList(params)`.
     *
     * ⛔ A flat read and an infinite read of the same params are NOT one cache entry, whatever the params say.
     * TanStack holds ONE `data` per key: an infinite observer stores `{ pages, pageParams }`, a flat observer
     * stores the bare page body, and whichever populates the key first decides what the other is handed —
     * `queryKeyShapes.test.ts` reproduces a "Load more" surface receiving a page with no `pages`. The
     * `'infinite'` segment sits BEFORE the params so the entry still lives under the `recipeLists` prefix every
     * broad invalidation addresses; it is a different SHAPE of the same region, not a different region.
     */
    recipeListInfinite: (params: ListRecipesParams = {}) =>
        ['recipe-service', 'recipes', 'list', 'infinite', params] as const,
    /**
     * The whole-library read My recipes filters on the device (`libraryChunk.ts`): chunks of up to 500 recipes, a
     * third SHAPE of the same region, so its own segment, still under `recipeLists` for every broad invalidation.
     */
    recipeLibrary: (params: LibraryParams = {}) => ['recipe-service', 'recipes', 'list', 'library', params] as const,
    /**
     * The caller's private-slot standing (`GET /api/v1/recipes/private-slots`, ADR-0073).
     *
     * Under the `recipes` prefix on purpose: every write that moves a recipe in or out of private is a recipe write that
     * already invalidates that prefix (create, delete), and the two that do not (a visibility flip, a clone) invalidate this
     * key explicitly. NOT under `recipe(id)`: it is the cook's, not a recipe's.
     */
    recipePrivateSlots: ['recipe-service', 'recipes', 'private-slots'] as const,
    recipe: (id: string) => ['recipe-service', 'recipes', 'detail', id] as const,
    recipeVersions: (id: string) => ['recipe-service', 'recipes', 'detail', id, 'versions'] as const,
    recipeVersion: (id: string, versionNumber: number) =>
        ['recipe-service', 'recipes', 'detail', id, 'versions', versionNumber] as const,
    recipePhotos: (id: string) => ['recipe-service', 'recipes', 'detail', id, 'photos'] as const,
    collections: ['recipe-service', 'collections'] as const,
    collectionList: (params: ListCollectionsParams = {}) => ['recipe-service', 'collections', 'list', params] as const,
    /** The "load more" read of the collection list — its own entry, for the reason `recipeListInfinite` gives. */
    collectionListInfinite: (params: ListCollectionsParams = {}) =>
        ['recipe-service', 'collections', 'list', 'infinite', params] as const,
    collection: (id: string) => ['recipe-service', 'collections', 'detail', id] as const,
    /**
     * One deferred nutrition batch (`POST /api/v1/recipes/nutrition-batch`), keyed by the recipes asked about.
     *
     * ⚠️ THE IDS ARE SORTED INTO THE KEY, and that is the point rather than tidiness: a list page and a
     * search page showing the same recipes in different orders are ONE logical read, and an order-sensitive
     * key would fetch twice, cache twice, and let the two views disagree about the same recipe's calories.
     * It is the client-side twin of the canonicalization food applies to its own nutrition URL.
     *
     * Its own `nutrition` segment under the `recipes` prefix, so `recipeLists`/`recipe(id)` invalidation does
     * NOT stale these figures: they are derived from FOOD's data, which a recipe write does not change.
     */
    recipeNutrition: (recipeIds: readonly string[]) =>
        [...RECIPE_NUTRITIONS, [...recipeIds].sort(byCodeUnits)] as const,
    /** Prefix over every `recipeNutrition(ids)` — the address for "every cached batch". */
    recipeNutritions: RECIPE_NUTRITIONS,
    /** Prefix over every `recipeSearch(params)` — the address for "every cached recipe search, whatever the terms". */
    recipeSearches: ['recipe-service', 'search', 'recipes'] as const,
    recipeSearch: (params: RecipeSearchQuery = {}) => ['recipe-service', 'search', 'recipes', params] as const,
    /** The "load more" read of the same search — its own entry, for the reason `recipeListInfinite` gives. */
    recipeSearchInfinite: (params: RecipeSearchQuery = {}) =>
        ['recipe-service', 'search', 'recipes', 'infinite', params] as const,
    /**
     * Prefix over every `ingredientSearch(query, limit)` — "every cached ingredient search, whatever the terms". An
     * ingredient write (add-by-name, add-by-food, resolve) changes the bindings the read projects, so one
     * invalidation stales them all.
     */
    ingredientSearches: ['recipe-service', 'search', 'ingredients'] as const,
    /**
     * One typed name's suggestions (`GET /api/v1/ingredients/by-name/proposals`). Under `ingredients`, not `search`: it
     * is not the bound-foods typeahead, so an ingredient write that stales every search leaves it alone.
     */
    ingredientNameProposals: (name: string) => ['recipe-service', 'ingredients', 'name-proposals', name] as const,
    ingredientSearch: (query: string, limit?: number) =>
        ['recipe-service', 'search', 'ingredients', query, limit ?? null] as const,
    /**
     * One batch food nutrition read (`POST /api/v1/ingredients/food-nutrition`), keyed by the canonical refs: the same
     * foods in another order, or repeated, are one logical read.
     */
    ingredientFoodNutrition: (refs: readonly FoodNutritionRef[]) =>
        [
            'recipe-service',
            'ingredients',
            'food-nutrition',
            canonicalFoodNutritionRefs(refs).map(foodNutritionRefKey),
        ] as const,
    /** One ingredient's async-resolution poll (`GET /api/v1/ingredients/{id}/status`). */
    ingredientStatus: (id: string) => ['recipe-service', 'ingredients', 'detail', id, 'status'] as const,
    /**
     * One async ingredient-parse job (`GET /api/v1/recipe-parse-jobs/{id}`).
     *
     * ⛔ ITS OWN NAMESPACE, deliberately NOT under the `recipes` prefix. R19: a parse binds nothing — the
     * reviewed draft goes through the ordinary `POST /api/v1/recipes` — so a recipe write changes no parse
     * job and a parse job changes no recipe. Nesting it under `recipes` would make every recipe write
     * refetch every open job (and, once a review creates a recipe, do it at the worst possible moment).
     *
     * There is deliberately NO list prefix: a job is addressed by the id its own create returned, the
     * service publishes no list endpoint, and a prefix nothing invalidates would be a key nobody can use.
     */
    parseJob: (id: string) => ['recipe-service', 'parse-jobs', 'detail', id] as const,
    /** Prefix over every read of an import. A command that knows only a job's id stales them all. */
    imports: ['recipe-service', 'imports'] as const,
    /** Prefix over every read of ONE import. */
    importEntries: (importId: string) => ['recipe-service', 'imports', importId] as const,
    /** One item of an import, by its ordinal. */
    importItem: (importId: string, ordinal: number) => ['recipe-service', 'imports', importId, ordinal] as const,
    /** One public-version job. Its own namespace, like `parseJob`; a key holds ids only, never recipe text. */
    publicVersionJob: (jobId: string) => ['recipe-service', 'public-version-jobs', jobId] as const,
    /** The later route's offer for one saved recipe. */
    publicVersionOffer: (recipeId: string) => ['recipe-service', 'public-version-offer', recipeId] as const,
    /** The same offer as asked under one version that is ready. */
    publicVersionOfferFor: (recipeId: string, jobId: string, attempts: number | undefined) =>
        ['recipe-service', 'public-version-offer', recipeId, jobId, attempts] as const,
} as const;

// ─── Cache policy (per-domain staleTime — see the module doc for the rationale behind each value) ──

const RECIPE_STANDARD_STALE_TIME_MS = 30_000;
const RECIPE_SEARCH_STALE_TIME_MS = 15_000;
const RECIPE_VERSIONS_STALE_TIME_MS = 60_000;
const COLLECTION_STALE_TIME_MS = 30_000;
const INGREDIENT_SEARCH_STALE_TIME_MS = 15_000;

/** Default poll cadence (ms) for {@link ingredientQueries}`.status` — spaced so a `PENDING` food does not hammer. */
export const DEFAULT_INGREDIENT_POLL_INTERVAL_MS = 2500;

/**
 * Default poll cadence (ms) for a RUNNING parse job — work is in progress and the count is climbing.
 *
 * Deliberately NOT the ingredient poll's 2.5s: that number watches ONE food resolve. This watches a job
 * that fans out one SQS message and one worker invocation PER LINE (up to `MAX_PARSE_JOB_LINES` = 200),
 * each going through a CRF Lambda. The cook is watching a progress count settle, not waiting on a single
 * figure, so a coarser cadence costs nothing legible and cuts the request count most on the longest jobs —
 * which are exactly the ones that stay `running` longest.
 */
export const DEFAULT_PARSE_JOB_POLL_INTERVAL_MS = 4000;

/**
 * Poll cadence (ms) for a parse job that is SETTLING (`partial`) or STALLED — watched, but slowly.
 *
 * ⛔ `partial` IS NOT QUITE TERMINAL. A `failed_retryable` line comes from the producer's enqueue-failure mark or from
 * a worker landing that no engine answered; `claimLine` only claims a `pending` line, so a message arriving after the
 * mark is refused — but a worker that claimed BEFORE the mark still lands (its `UPDATE` has no status predicate) and
 * the aggregate re-derives the job. That race is narrow, so the cadence is slow, and a line left retryable waits on
 * the cook.
 *
 * ⛔ AND IT IS THE BACK-OFF FOR A STALLED PASTE (plan 2026-10-15-011). There is no time limit (owner ruling
 * 2026-10-13), so a `running` job whose every pending line reads `stalled` is still watched until it moves or expires
 * — at this cadence, so an editor left open on a stuck paste does not poll every few seconds for a day.
 */
export const PARSE_JOB_SETTLING_POLL_INTERVAL_MS = 20_000;

/**
 * ⛔ THE OVERALL DEADLINE for one deferred-nutrition read, and the reason the client's own timeout is not
 * enough.
 *
 * `RecipeServiceClient` bounds each ATTEMPT (ky's `timeout`, 10s). It does NOT bound the CALL: `send()` may
 * replay a request up to four times — three identity-sync retries with backoff, plus one expired-token
 * retry — so the worst-case wait is several multiples of the per-attempt bound. Every one of those attempts
 * is individually reasonable, and the sum is not.
 *
 * That matters HERE more than anywhere else in this client, because this is the read a card grid renders a
 * skeleton for. The wire union deliberately has no `pending` member so that no server can pin a spinner
 * forever — but that guarantee is only as good as the promise the spinner waits on settling. This is what
 * makes it settle: 12s, comfortably past one healthy attempt plus a retry, and far inside any human's
 * patience for a figure that is decoration on an already-rendered card.
 *
 * A rejection is the CORRECT outcome, not a regression: the caller falls back to rendering the recipes with
 * their nutrition unaccounted, which is exactly the state the contract already has a name for.
 */
export const NUTRITION_BATCH_DEADLINE_MS = 12_000;

/**
 * Compose a caller's cancellation with a FINITE deadline, returning a signal that is guaranteed to abort.
 *
 * Extracted as its own function rather than inlined for one reason: inlined, its removal is undetectable.
 * A test can only observe that SOME `AbortSignal` reached the transport, which the query's own signal
 * satisfies — so deleting the deadline (the thing that makes the promise settle at all) passes every
 * assertion. As a named function with the deadline as a parameter, the behaviour is directly testable at a
 * millisecond scale, and the factory's use of it is observable by identity.
 *
 * ⛔ Not `AbortSignal.any`: Next 16 builds the web app for Chrome 111, Firefox 111 and Safari 16.4
 * (`next/dist/shared/lib/modern-browserslist-target.js`), and `AbortSignal.any` arrived in Chrome 116, Firefox 124 and
 * Safari 17.4, with no polyfill. `AbortSignal.timeout` is in all of them. (On native, Expo's runtime adds both.)
 *
 * @param signal - TanStack's per-query signal (aborts on unmount / key change), when there is one.
 * @param deadlineMs - The overall bound, after which the request is abandoned regardless.
 * @returns A signal that aborts when EITHER fires. `clear()` removes its listener from `signal`; use
 *   {@link readWithinDeadline}, which calls it once the read settles.
 */
export function withDeadline(signal: AbortSignal | undefined, deadlineMs: number): ClearableSignal {
    return anySignal([signal, AbortSignal.timeout(deadlineMs)]);
}

/**
 * Run one read under {@link withDeadline}, and release the composed signal once the read settles.
 *
 * @pattern Execute Around — the composed signal lives exactly as long as the read.
 * @param signal - TanStack's per-query signal, when there is one.
 * @param deadlineMs - The overall bound.
 * @param read - The read, given the composed signal.
 * @returns The read's answer.
 * @sideEffect Runs `read`.
 */
export async function readWithinDeadline<T>(
    signal: AbortSignal | undefined,
    deadlineMs: number,
    read: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
    const composed = withDeadline(signal, deadlineMs);

    try {
        return await read(composed);
    } finally {
        composed.clear();
    }
}

/**
 * Retries for the deferred nutrition read. ONE, deliberately.
 *
 * The app-level default (3, with exponential backoff) would stack on top of the transport's own retries and
 * push the worst case past {@link NUTRITION_BATCH_DEADLINE_MS} — at which point the deadline, not the retry
 * policy, decides the outcome, and the retries are pure latency. One retry covers the single dropped
 * connection this is actually worth defending against.
 */
const NUTRITION_BATCH_RETRIES = 1;

/**
 * This read's retry rule: the app-wide classification, NARROWED to {@link NUTRITION_BATCH_RETRIES}.
 *
 * ⛔ A PREDICATE, NOT THE BARE NUMBER IT USED TO BE. TanStack's `retry` is one option, so a numeric override
 * REPLACES the client-level predicate rather than tightening it — this was the one query in either app that
 * still spent a retry on a `400`, invisibly, because the composition point cannot see a per-query override.
 * A narrowing has to restate what it narrows.
 *
 * @param failureCount - How many attempts have already failed.
 * @param error - The value the read rejected with.
 * @returns `true` while another attempt is both within this read's own bound and worth making.
 */
function shouldRetryNutritionBatch(failureCount: number, error: unknown): boolean {
    return failureCount < NUTRITION_BATCH_RETRIES && shouldRetryRecipeServiceFailure(error);
}

/**
 * Retries for the ingredient-search typeahead. ONE, for a dropped connection to recipe-service.
 *
 * ⛔ Never for `SOURCE_UNAVAILABLE`: on a keystroke-driven read the next keystroke is the retry, and three
 * backed-off attempts at a food service that is down keep the filter spinning for seconds before it can say so.
 */
const INGREDIENT_SEARCH_RETRIES = 1;

/**
 * The search typeahead's retry rule: the app-wide classification, NARROWED to {@link INGREDIENT_SEARCH_RETRIES}
 * and without a food outage (see {@link shouldRetryNutritionBatch} for why a narrowing restates what it narrows).
 *
 * @param failureCount - How many attempts have already failed.
 * @param error - The value the read rejected with.
 * @returns `true` while another attempt is both within this read's bound and worth making.
 */
function shouldRetryIngredientSearch(failureCount: number, error: unknown): boolean {
    return (
        failureCount < INGREDIENT_SEARCH_RETRIES &&
        !isSourceUnavailableError(error) &&
        shouldRetryRecipeServiceFailure(error)
    );
}

/**
 * Cache policy for the nutrition batch. Longer than the recipe list's 30s because the underlying data is
 * FOOD's, not the viewer's: it changes on food's ingest schedule, not on any write this client makes, and
 * the service already serves it through a 5-minute in-process cache of its own.
 */
const NUTRITION_BATCH_STALE_TIME_MS = 120_000;

// ─── Recipe queries ───────────────────────────────────────────────────────────────────────────────

/**
 * `queryOptions` factories for every recipe read. `list`/`listInfinite` and `search`/`searchInfinite` are
 * deliberate pairs: the flat variant renders the current page, the infinite variant backs a "load more"
 * flow — and each half of a pair has its OWN key under the pair's shared prefix.
 *
 * ⛔ The keys must differ: TanStack holds ONE `data` per key and does not tell page shapes apart by subscriber,
 * so a flat page cached first would reach the infinite observer as-is, with no `pages`. See
 * `recipeServiceKeys.recipeListInfinite`.
 *
 * @param client - The configured client the factories' fetchers call through.
 * @returns One `queryOptions`/`infiniteQueryOptions` builder per recipe read.
 */
export function recipeQueries(client: RecipeServiceClient) {
    return {
        /** `GET /api/v1/recipes` — the caller's recipes (paginated, flat page). */
        list: (params: ListRecipesParams = {}) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipeList(params),
                queryFn: () => client.listRecipes(params),
                staleTime: RECIPE_STANDARD_STALE_TIME_MS,
            }),
        /** `GET /api/v1/recipes` — the same list, paginated for a "Load more" flow (its own key, see the keys). */
        listInfinite: (params: ListRecipesParams = {}) =>
            infiniteQueryOptions({
                queryKey: recipeServiceKeys.recipeListInfinite(params),
                queryFn: ({ pageParam, signal }) => client.listRecipes({ ...params, page: pageParam }, { signal }),
                initialPageParam: 1,
                getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
                staleTime: RECIPE_STANDARD_STALE_TIME_MS,
            }),
        /**
         * `GET /api/v1/recipes`, read as the whole library in chunks of up to 500 recipes — what My recipes searches,
         * filters and counts on the device (`libraryChunk.ts`). Each "Load more" reads the next chunk.
         */
        library: (params: LibraryParams = {}) =>
            infiniteQueryOptions({
                queryKey: recipeServiceKeys.recipeLibrary(params),
                queryFn: ({ pageParam }) =>
                    fetchLibraryChunk(client, {
                        firstPage: pageParam,
                        ...(params.sortBy === undefined ? {} : { sortBy: params.sortBy }),
                    }),
                initialPageParam: 1,
                getNextPageParam: (lastChunk: LibraryChunk) =>
                    lastChunk.hasMore ? lastChunk.nextFirstPage : undefined,
                staleTime: RECIPE_STANDARD_STALE_TIME_MS,
            }),
        /** `GET /api/v1/recipes/{id}` — a single recipe. */
        detail: (id: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipe(id),
                queryFn: () => client.getRecipeById(id),
                staleTime: RECIPE_STANDARD_STALE_TIME_MS,
            }),
        /**
         * `GET /api/v1/recipes/private-slots` - the caller's private-slot standing (ADR-0073).
         *
         * `staleTime: 0` is a DECISION: this is a number on a screen ("12 of 50 left") that another device can change, and a
         * mount that showed a 30 s old count would offer a Private the server is about to refuse. Every private, public,
         * delete and clone write also invalidates it at once. The count is still only a display fact; the server decides
         * every write.
         */
        privateSlots: () =>
            queryOptions({
                queryKey: recipeServiceKeys.recipePrivateSlots,
                queryFn: () => client.getPrivateSlots(),
                staleTime: 0,
            }),
        /** `GET /api/v1/recipes/{id}/versions` — a recipe's recent versions. */
        versions: (id: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipeVersions(id),
                queryFn: () => client.listRecipeVersions(id),
                staleTime: RECIPE_VERSIONS_STALE_TIME_MS,
            }),
        /** `GET /api/v1/recipes/{id}/versions/{versionNumber}` — a specific version snapshot (immutable once created). */
        version: (id: string, versionNumber: number) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipeVersion(id, versionNumber),
                queryFn: () => client.getRecipeVersion(id, versionNumber),
                staleTime: RECIPE_VERSIONS_STALE_TIME_MS,
            }),
        /** `GET /api/v1/recipes/{id}/photos` — a recipe's photos (embedded on the detail; same cadence). */
        photos: (id: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipePhotos(id),
                queryFn: () => client.listRecipePhotos(id),
                staleTime: RECIPE_STANDARD_STALE_TIME_MS,
            }),
        /**
         * `POST /api/v1/recipes/nutrition-batch` — per-serving nutrition for a page of recipes.
         *
         * ⚠️ A POST IN A QUERY FACTORY IS NOT A MISTAKE. This is a READ that has to be a POST: its response
         * varies by caller (a recipe the viewer may not read is omitted, which is how authorization is
         * expressed), and at the published id cap the equivalent query string would exceed the CDN's URL
         * limit. It has no side effect, so it belongs in the cache, not in `useMutation`.
         *
         * ⛔ THE DEADLINE IS THE LOAD-BEARING PART. The request runs under a finite
         * {@link NUTRITION_BATCH_DEADLINE_MS} timeout, so this read ALWAYS settles — which is what makes the
         * `pending` skeleton a card renders temporary. Without it the transport's per-attempt timeout still
         * permits four attempts plus backoff, and the union's deliberate lack of a `pending` wire state would be
         * undone on the client instead of by a server.
         *
         * ⛔ TANSTACK'S OWN `signal` IS DELIBERATELY NOT READ (ADR-0079 §6). A query whose request read it is
         * CANCELLED when its last observer leaves mid-fetch, and the next mount asks again with a fresh deadline.
         * A host that remounts while its batch is in flight — Discover moves its results to a new parent when
         * `<main>` is first measured — then pays a cancelled request and a second one for an answer it was about
         * to receive. The batch is one shared, cheap-to-keep answer, so it outlives its observers; the deadline
         * alone bounds it.
         */
        nutritionBatch: (recipeIds: readonly string[]) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipeNutrition(recipeIds),
                queryFn: () =>
                    readWithinDeadline(undefined, NUTRITION_BATCH_DEADLINE_MS, (deadline) =>
                        client.getRecipeNutrition(recipeIds, { signal: deadline }),
                    ),
                staleTime: NUTRITION_BATCH_STALE_TIME_MS,
                retry: shouldRetryNutritionBatch,
                // The service REJECTS an empty list (asking about nothing is a caller bug, not an empty
                // answer), so firing this would be a guaranteed 400 — gate it here instead.
                enabled: recipeIds.length > 0,
            }),
        /** `GET /api/v1/search/recipes` — full-text recipe search with facets (flat page). */
        search: (params: RecipeSearchQuery = {}) =>
            queryOptions({
                queryKey: recipeServiceKeys.recipeSearch(params),
                queryFn: () => client.searchRecipes(params),
                staleTime: RECIPE_SEARCH_STALE_TIME_MS,
            }),
        /**
         * `GET /api/v1/search/recipes` — the same search, paginated for a "Load more" flow (W4/S4). Each
         * fetched page appends to `data.pages`; the next page is `page + 1` while the last page reported
         * `hasMore`, otherwise `getNextPageParam` returns `undefined` and the control disappears.
         */
        searchInfinite: (params: RecipeSearchQuery = {}) =>
            infiniteQueryOptions({
                queryKey: recipeServiceKeys.recipeSearchInfinite(params),
                queryFn: ({ pageParam }) => client.searchRecipes({ ...params, page: pageParam }),
                initialPageParam: 1,
                getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
                staleTime: RECIPE_SEARCH_STALE_TIME_MS,
            }),
    };
}

// ─── Collection queries ─────────────────────────────────────────────────────────────────────────

/**
 * `queryOptions` factories for every collection read. `list`/`listInfinite` (W5/C7) is the same deliberate
 * pair as `recipeQueries`' `list`/`listInfinite`: the flat variant renders the current page, the infinite
 * variant backs a "load more" flow, and each has its OWN key under the `collections` prefix (see
 * `recipeServiceKeys.recipeListInfinite` for why one key cannot serve both shapes).
 *
 * @param client - The configured client the factories' fetchers call through.
 * @returns One `queryOptions`/`infiniteQueryOptions` builder per collection read.
 */
export function collectionQueries(client: RecipeServiceClient) {
    return {
        /** `GET /api/v1/collections` — the caller's collections (paginated, flat page). */
        list: (params: ListCollectionsParams = {}) =>
            queryOptions({
                queryKey: recipeServiceKeys.collectionList(params),
                queryFn: () => client.listCollections(params),
                staleTime: COLLECTION_STALE_TIME_MS,
            }),
        /** `GET /api/v1/collections` — the same list, paginated for a "Load more" flow (W5/C7); its own key. */
        listInfinite: (params: ListCollectionsParams = {}) =>
            infiniteQueryOptions({
                queryKey: recipeServiceKeys.collectionListInfinite(params),
                queryFn: ({ pageParam }) => client.listCollections({ ...params, page: pageParam }),
                initialPageParam: 1,
                getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
                staleTime: COLLECTION_STALE_TIME_MS,
            }),
        /** `GET /api/v1/collections/{id}` — a collection with its member recipes. */
        detail: (id: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.collection(id),
                queryFn: () => client.getCollectionById(id),
                staleTime: COLLECTION_STALE_TIME_MS,
            }),
    };
}

// ─── Ingredient queries ─────────────────────────────────────────────────────────────────────────

/**
 * `queryOptions` factories for every ingredient read.
 *
 * @param client - The configured client the factories' fetchers call through.
 * @returns One `queryOptions` builder per ingredient read.
 */
export function ingredientQueries(client: RecipeServiceClient) {
    return {
        /**
         * `POST /api/v1/ingredients/food-nutrition` — per-100 g nutrition for a batch of food refs (plan 002 U9).
         *
         * A POST in a query factory for the reason `recipeQueries().nutritionBatch` gives: it is a read whose answer
         * varies by caller. It shares that read's deadline, retry rule and stale policy, because both are deferred
         * nutrition reads through the same food gateway.
         */
        foodNutrition: (refs: readonly FoodNutritionRef[]) =>
            queryOptions({
                queryKey: recipeServiceKeys.ingredientFoodNutrition(refs),
                // The canonical list, not the caller's order: see `canonicalFoodNutritionRefs`.
                queryFn: ({ signal }) =>
                    readWithinDeadline(signal, NUTRITION_BATCH_DEADLINE_MS, (deadline) =>
                        client.getIngredientFoodNutrition(canonicalFoodNutritionRefs(refs), { signal: deadline }),
                    ),
                staleTime: NUTRITION_BATCH_STALE_TIME_MS,
                retry: shouldRetryNutritionBatch,
                // The service refuses an empty list, so asking would be a guaranteed 400.
                enabled: refs.length > 0,
            }),
        /**
         * `GET /api/v1/ingredients/by-name/proposals` — what the settled sources remember for a typed name. A hint: the
         * add field has its own list to fall back on, so it retries as the typeahead does and a keystroke cancels it.
         */
        nameProposals: (name: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.ingredientNameProposals(name),
                queryFn: ({ signal }) => client.getIngredientNameProposals(name, { signal }),
                staleTime: INGREDIENT_SEARCH_STALE_TIME_MS,
                // The typeahead's rule: a keystroke is the retry, and a food outage is never retried.
                retry: shouldRetryIngredientSearch,
            }),
        /** `GET /api/v1/ingredients/search` — the bound foods matching a query (the recipe-search filter's read). */
        search: (query: string, limit?: number) =>
            queryOptions({
                queryKey: recipeServiceKeys.ingredientSearch(query, limit),
                queryFn: () => client.searchIngredients(query, limit),
                staleTime: INGREDIENT_SEARCH_STALE_TIME_MS,
                retry: shouldRetryIngredientSearch,
            }),
        /**
         * `GET /api/v1/ingredients/{id}/status` — poll a food-backed ingredient's async resolution (data-model
         * R5). The poll is SELF-LIMITING: `refetchInterval` returns a cadence ONLY while the last-seen
         * status is `PENDING`, and `false` for every other state — `RESOLVED`, `UNRESOLVED` (needs user
         * disambiguation, not more polling), the `NOT_FOUND`/`FAILED` terminals, and a freeform ingredient
         * (no status). `staleTime` is deliberately left at the library default: this mechanism, not a
         * staleness window, is what governs when the query re-fetches.
         *
         * @param id - The ingredient id.
         * @param pollIntervalMs - Poll cadence (ms) while `PENDING`. Defaults to {@link DEFAULT_INGREDIENT_POLL_INTERVAL_MS}.
         */
        status: (id: string, pollIntervalMs: number = DEFAULT_INGREDIENT_POLL_INTERVAL_MS) =>
            queryOptions({
                queryKey: recipeServiceKeys.ingredientStatus(id),
                queryFn: () => client.getIngredientStatus(id),
                refetchInterval: (query) => {
                    const data = query.state.data as Ingredient | undefined;

                    return data?.foodResolutionStatus === FoodResolutionStatus.PENDING ? pollIntervalMs : false;
                },
            }),
    };
}

// ─── Parse-job queries ──────────────────────────────────────────────────────────────────────────

/**
 * Whether a job's review deadline is still ahead — the ONE reading of `expiresAt` this package makes.
 *
 * Exported because the query's poll rule and a surface's view model must agree on it: if the poll stopped
 * on a deadline the UI still treated as live, the cook would sit in front of a frozen `running` job. Pure.
 *
 * @param job - The job view.
 * @param now - Epoch milliseconds to judge against — a PARAMETER, never `Date.now()` inside, so a caller's
 *   projection stays pure and the boundary is table-testable.
 * @returns `false` once the deadline has passed, and `false` for a deadline that cannot be read at all —
 *   fail CLOSED, because `Date.parse` answers `NaN` and `NaN <= now` is `false`, so a bare comparison would
 *   treat an unreadable timestamp as infinitely far away.
 */
export function parseJobIsLive(job: Pick<ParseJobResponse, 'expiresAt'>, now: number): boolean {
    const expiresAt = Date.parse(job.expiresAt);

    return Number.isFinite(expiresAt) && expiresAt > now;
}

/**
 * How often to read a parse job again, or `false` to stop — the poll's whole rule, as a pure decision.
 *
 * - not live (`expiresAt` passed or unreadable) or `expired`: stop — nothing more can be learned;
 * - `partial`: the settling cadence (see {@link PARSE_JOB_SETTLING_POLL_INTERVAL_MS});
 * - `complete`: stop - UNLESS a parsed food has no match yet or one still `checking` (ADR-0071: the job view is the
 *   only change notice, and a verdict can land after every line has parsed), when the settling cadence applies until
 *   they settle or `expiresAt` passes;
 * - `running`: the running cadence, UNLESS every pending line reads `stalled`, when nothing is moving and the settling
 *   cadence applies. A running job with no pending line is waiting on its aggregate, which the next landing or read
 *   settles, so it keeps the running cadence.
 *
 * @param job - The job as last read.
 * @param now - Epoch milliseconds, a parameter so the rule is table-testable.
 * @param runningMs - The cadence while work is moving.
 * @returns Milliseconds to the next read, or `false`. Pure.
 */
export function parseJobPollIntervalOf(job: ParseJobResponse, now: number, runningMs: number): number | false {
    if (!parseJobIsLive(job, now)) {
        return false;
    }

    switch (job.status) {
        case 'running': {
            const pending = job.lines.filter((line) => line.status === 'pending');
            const allStalled = pending.length > 0 && pending.every((line) => line.progress?.phase === 'stalled');

            return allStalled ? PARSE_JOB_SETTLING_POLL_INTERVAL_MS : runningMs;
        }

        case 'partial':
            return PARSE_JOB_SETTLING_POLL_INTERVAL_MS;
        case 'complete':
            return hasFoodAwaitingMatch(job) ? PARSE_JOB_SETTLING_POLL_INTERVAL_MS : false;
        case 'expired':
            return false;
    }
}

/**
 * Whether a parsed food is still waiting on its match: it has none yet (`match` null or absent) or the review is still
 * deciding (`checking`). Lines that carry no proposal (pending, withdrawn, unparseable) have no food to wait on. Pure.
 *
 * @param job - The job as last read.
 * @returns `true` while any parsed food's match can still change.
 */
function hasFoodAwaitingMatch(job: ParseJobResponse): boolean {
    return job.lines.some((line) =>
        (line.proposal?.foods ?? []).some((food) => food.match == null || food.match.state === 'checking'),
    );
}

/**
 * `queryOptions` factory for the async ingredient-parse job's ONE read (plan U9).
 *
 * @param client - The configured client the factory's fetcher calls through.
 * @returns The job-detail builder.
 */
export function parseJobQueries(client: RecipeServiceClient) {
    return {
        /**
         * `GET /api/v1/recipe-parse-jobs/{id}` — poll one job until nothing more can be learned.
         *
         * The poll is SELF-LIMITING, and it runs while the job can still MOVE — `running` (work in
         * progress) and `partial` (see {@link PARSE_JOB_SETTLING_POLL_INTERVAL_MS} for why that one is not
         * terminal). It stops on `complete` (once every parsed food has a settled match), on `expired`, before the first response has landed, and —
         * the case a status-only rule misses — once `expiresAt` has passed.
         *
         * ⛔ EXPIRY IS THE TIMESTAMP, NOT THE STATUS. The TTL sweep rides a 15-minute tick while
         * `ParseJobsDal.gateMutation` refuses a mutation the instant `expires_at <= now()`, so for up to a
         * quarter of an hour `GET` answers `running` on a job whose `retry` and `editLine` both `409`.
         * The sweep's own docstring says the `202` carries `expiresAt` "so the client knows the review
         * deadline"; this is the client knowing it. A surface must ALSO derive the expired state from the
         * same timestamp, or it will keep offering controls the server refuses.
         *
         * ⚠️ An unreadable `expiresAt` fails CLOSED (no poll), because `Date.parse` answers `NaN` and every
         * comparison against `NaN` is false — a bare `parsed <= now` would fall through and poll forever.
         *
         * `staleTime` is deliberately left at the library default, exactly as `ingredientQueries.status`
         * leaves it: this mechanism, not a staleness window, governs when the query re-fetches.
         *
         * @param id - The job id.
         * @param pollIntervalMs - Cadence (ms) while `running`. Defaults to
         *   {@link DEFAULT_PARSE_JOB_POLL_INTERVAL_MS}. Deliberately does NOT move the settling cadence:
         *   the override names how often to watch work in progress, and folding the two would let a fast
         *   override turn a long settling tail into a request storm.
         */
        detail: (id: string, pollIntervalMs: number = DEFAULT_PARSE_JOB_POLL_INTERVAL_MS) =>
            queryOptions({
                queryKey: recipeServiceKeys.parseJob(id),
                queryFn: () => client.getParseJob(id),
                refetchInterval: (query) => {
                    const data = query.state.data as ParseJobResponse | undefined;

                    return data === undefined ? false : parseJobPollIntervalOf(data, Date.now(), pollIntervalMs);
                },
            }),
    };
}

/** Poll cadence (ms) of a public-version job that is still being written. */
const PUBLIC_VERSION_POLL_INTERVAL_MS = 4000;

/**
 * When to read a public-version job again, or `0` to stop. Only `pending` and `writing` move. A read answered
 * "not found" stops it too: the last answer held still says `writing`. Any other failed read keeps polling while an
 * answer is held; a first read that fails is the page's own "try again". Pure.
 */
function publicVersionPollIntervalOf(job: PublicVersionJobResponse | undefined, error: unknown): number {
    if (isNotFoundError(error)) {
        return 0;
    }

    return job?.state === 'pending' || job?.state === 'writing' ? PUBLIC_VERSION_POLL_INTERVAL_MS : 0;
}

/**
 * `queryOptions` factories for the import's reads.
 *
 * @param client - The configured client the factories' fetchers call through.
 * @returns The item builder.
 */
export function importQueries(client: RecipeServiceClient) {
    return {
        /** One item by its ordinal. Never taken as fresh: what the item is decides which page opens. */
        item: (importId: string, ordinal: number) =>
            queryOptions({
                queryKey: recipeServiceKeys.importItem(importId, ordinal),
                queryFn: () => client.getImportItem(importId, ordinal),
                staleTime: 0,
            }),
    };
}

/**
 * `queryOptions` factories for the public version's reads (003B).
 *
 * @param client - The configured client the factories' fetchers call through.
 * @returns The job and offer builders.
 */
export function publicVersionQueries(client: RecipeServiceClient) {
    return {
        /** `GET /api/v1/public-version-jobs/{jobId}`, polled while the job is being written. */
        job: (jobId: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.publicVersionJob(jobId),
                queryFn: () => client.getPublicVersionJob(jobId),
                refetchInterval: (query) => publicVersionPollIntervalOf(query.state.data, query.state.error),
            }),
        /** The later route's offer. Never kept: it is asked at the press and may change between two presses. */
        offer: (recipeId: string) =>
            queryOptions({
                queryKey: recipeServiceKeys.publicVersionOffer(recipeId),
                queryFn: () => client.getPublicVersionOffer(recipeId),
                staleTime: 0,
                gcTime: 0,
                // Asked at the press: without a connection it fails at once, where the app's default would wait.
                networkMode: 'always',
            }),
        /** The same offer under a version that is ready: asked once for each attempt of that job. */
        versionOffer: (recipeId: string, jobId: string, attempts: number | undefined) =>
            queryOptions({
                queryKey: recipeServiceKeys.publicVersionOfferFor(recipeId, jobId, attempts),
                queryFn: () => client.getPublicVersionOffer(recipeId),
                staleTime: Infinity,
            }),
    };
}

// ─── Invalidation registry ──────────────────────────────────────────────────────────────────────

/**
 * The cache regions a write that changes a single recipe's PROJECTED data must stale: that recipe's own
 * subtree (`recipe(id)` — detail + versions + photos), every recipe list (`recipeLists` — its rows render
 * the same projection), the recipe-search namespace (`recipeSearches` — a search row embeds the full
 * `Recipe`), and — DA2 — every collection (`collections`, because a `CollectionWithRecipes.recipes` entry
 * embeds the full `Recipe` projection too, and the client has no index of which collections embed this
 * recipe). `hooks.ts`'s `invalidateRecipeProjections` loops over exactly this list, so the registry and
 * the invalidation call site cannot drift apart.
 *
 * @param recipeId - The recipe whose detail/list/search/collection-embed projections changed.
 * @returns The four query-key regions to invalidate, in registry order.
 */
export function recipeProjections(recipeId: string): readonly QueryKey[] {
    return [
        recipeServiceKeys.recipe(recipeId),
        recipeServiceKeys.recipeLists,
        recipeServiceKeys.recipeSearches,
        recipeServiceKeys.collections,
    ];
}
