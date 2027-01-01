/**
 * `RecipeServiceClient` (T-004 / T-095) — the typed client for the Commise recipe management API
 * (`/api/v1/recipes`, `/api/v1/ingredients`, `/api/v1/collections`, `/api/v1/search`, `/api/v1/account`). It is the single
 * integration point the web and mobile apps use so they never hand-roll URLs, token attachment, or
 * status mapping. Modeled directly on `@kitchensink/food-service-client`.
 *
 * - **Token attach (user session or M2M).** A static bearer token or a `getToken` callback (re-read per
 *   request, so a rotated Clerk session token is always current) is sent as `Authorization: Bearer …`. A refused
 *   bearer is replayed by the rule `@kitchensink/retry-after/bearer-replay` states for every client.
 * - **Typed results / errors.** Each method returns a DTO from `@kitchensink/recipe-core` (or a wire
 *   envelope from `./types.js`) on success and throws a typed error (see `./errors.js`) for
 *   `400`/`401`/`403`/`404`/`409`/`410`.
 * - **Base URL injected (never hardcoded, and never defaulted).** The consumer resolves it from its
 *   platform's validated config — `NEXT_PUBLIC_RECIPE_API_URL` on web (`web/src/config/env.ts`),
 *   `EXPO_PUBLIC_RECIPE_API_URL` on mobile (`mobile/src/config/env.ts`) — and injects it, exactly like
 *   `FoodServiceClient`. Both declare it with no fallback, so a misconfigured build fails rather than
 *   silently addressing localhost.
 */
import {
    IDENTITY_SYNC_PENDING_CODE,
    ingredientSchema,
    paginatedResponseSchema,
    recipeDetailSchema,
    recipePhotoSchema,
    recipeSchema,
    recipeVersionSchema,
    versionConflictDetailsSchema,
} from '@kitchensink/recipe-core';
import { z } from 'zod';
import type {
    Ingredient,
    PaginatedResponse,
    Recipe,
    RecipeDetail,
    RecipePhoto,
    RecipeVersion,
    RecipeVisibility,
} from '@kitchensink/recipe-core';
import type { AnalyticsEventBatch } from '@kitchensink/recipe-core/analytics/event-payload';
import { retryAfterSeconds } from '@kitchensink/retry-after';
import {
    resolveBearer,
    withBearerReplay,
    type BearerVerdict,
    type IdentitySyncBackoffOptions,
    type TokenSource,
} from '@kitchensink/retry-after/bearer-replay';
import ky, { HTTPError, TimeoutError } from 'ky';
import type { KyInstance, Options } from 'ky';

import { reportContractSkewOnce } from './contractSkew.js';
import {
    BadRequestError,
    FetchUnavailableError,
    ServiceUnreachableError,
    SourceUnavailableError,
    ForbiddenError,
    GoneError,
    InvalidRequestError,
    NotFoundError,
    ImportCursorMovedError,
    ImportItemAlreadySavedError,
    ImportItemLockedError,
    ImportQuotaExceededError,
    InvalidVisibilityError,
    PrivateSlotsFullError,
    PublicVersionRefusedError,
    ParseJobExpiredError,
    VersionLineUnrestorableError,
    PrivateFoodsOnPublicRecipeError,
    PublishRequirementsUnmetError,
    PullDriftError,
    RecipeServiceClientError,
    UnauthorizedError,
    UnexpectedResponseError,
    VersionConflictError,
} from './errors.js';
import type {
    ImportItemRead,
    PublishPublicVersionResult,
    StartPublicVersionInput,
    CloneCollectionRequest,
    Collection,
    CollectionRecipeMembership,
    CollectionWithRecipes,
    CreateCollectionRequest,
    ErasureRequest,
    ErasureRequestAcceptedResponse,
    ListCollectionsParams,
    ListRecipesParams,
    PhotoConfirmRequest,
    PhotoUploadUrlRequest,
    PullDiff,
    PullFromSourceResponse,
    RecipeSearchResponse,
    UpdateCollectionRequest,
    UploadUrlResponse,
} from './types.js';

// Runtime schemas from the GENERATED contract — the same zod the service validates with, so BOTH directions
// of every boundary are CHECKED rather than trusted. See CODING_STANDARDS §15.2 and ADR-0014.
//
// The `*RequestSchema` half is the OUTBOUND direction, and it was missing entirely: every write method
// serialized whatever it was handed. That is the same unfalsifiable-belief problem as an unparsed response,
// pointing the other way — a caller that builds a body this client's TYPES accept but the service's zod
// rejects learned about it from a `400` at runtime, with the service's field message as the only diagnosis,
// and a body carrying a field the contract does NOT accept (see `visibility` on the PATCH envelope) was sent
// and silently stripped. Parsing outbound makes the client refuse to send a body the published contract does
// not describe, at the call site that built it. It also NORMALIZES: zod strips unknown keys, so a stray field
// never reaches the wire.
import {
    foodReferencesResponseSchema,
    type FoodReferencesResponse,
    addIngredientByFoodRequestSchema,
    addIngredientByFoodVariantRequestSchema,
    addRecipeToCollectionRequestSchema,
    apiErrorSchema,
    cloneCollectionRequestSchema,
    collectionListResponseSchema,
    collectionRecipeMembershipResponseSchema,
    collectionResponseSchema,
    collectionWithRecipesResponseSchema,
    confirmPhotoRequestSchema,
    createCollectionRequestSchema,
    createIngredientRequestSchema,
    ingredientNameProposalsResponseSchema,
    createPhotoUploadRequestSchema,
    createRecipeRequestSchema,
    erasureRequestAcceptedResponseSchema,
    erasureRequestSchema,
    testResetAcceptedResponseSchema,
    testResetJobResponseSchema,
    ingredientFoodNutritionRequestSchema,
    ingredientFoodNutritionResponseSchema,
    photoUploadUrlResponseSchema,
    pullDiffSchema,
    pullFromSourceRequestSchema,
    recipeApiErrorSchema,
    createParseJobRequestSchema,
    editParseJobLineRequestSchema,
    withdrawParseJobLinesRequestSchema,
    parseJobResponseSchema,
    publicVersionRefusalSchema,
    importViewSchema,
    publicVersionJobResponseSchema,
    publicVersionOfferResponseSchema,
    publicVersionRecipeResponseSchema,
    publicVersionStateResponseSchema,
    publishPublicVersionRequestSchema,
    startLaterPublicVersionRequestSchema,
    startPublicVersionRequestSchema,
    startPublicVersionResponseSchema,
    recipeNutritionRequestSchema,
    privateSlotUsageSchema,
    publicRecipeAddressResponseSchema,
    publicRecipeNotAvailableSchema,
    publicRecipeRetiredResponseSchema,
    recipeNutritionResponseSchema,
    pullFromSourceResponseSchema,
    recipeSearchResponseSchema,
    reorderPhotosRequestSchema,
    rebindIngredientLineRequestSchema,
    restoreVersionResponseSchema,
    setRatingRequestSchema,
    invalidVisibilityReasonSchema,
    setRecipeVisibilityRequestSchema,
    updateCollectionRequestSchema,
    updateRecipeRequestSchema,
} from '@kitchensink/schema-recipe';
import type {
    ApiErrorBody,
    CreateParseJobRequest,
    CreateRecipeRequest,
    EditParseJobLineRequest,
    WithdrawParseJobLinesRequest,
    IngredientFoodNutritionRequest,
    IngredientFoodNutritionResponse,
    IngredientNameProposalsResponse,
    ImportView,
    ParseJobResponse,
    PublicVersionJobResponse,
    PublicVersionOfferResponse,
    PublicVersionRecipeResponse,
    PublicVersionStateResponse,
    PublishPublicVersionRequest,
    StartPublicVersionResponse,
    PrivateSlotUsage,
    PublicRecipeAddressResponse,
    PublicRecipeRetiredResponse,
    RecipeApiError,
    RecipeNutritionResponse,
    RebindIngredientLineRequest,
    RecipeSearchQuery,
    RestoreVersionResponse,
    SetRatingRequest,
    SetRecipeVisibilityRequest,
    TestResetAcceptedResponse,
    TestResetJobResponse,
    UpdateRecipeRequest,
} from '@kitchensink/schema-recipe';

/**
 * The base URL with any trailing slashes removed. Deliberately NOT `/\/+$/`: that regex backtracks
 * quadratically over a long run of slashes (measured at 1.6s for 100k), which is `js/polynomial-redos`. A base
 * URL comes from configuration rather than a request, so this is defence in depth, not a live exposure. Pure.
 */
function withoutTrailingSlashes(url: string): string {
    let end = url.length;

    while (end > 0 && url.charAt(end - 1) === '/') {
        end -= 1;
    }

    return url.slice(0, end);
}

/**
 * Per-request timeout (ms) — the ceiling on how long ONE HTTP attempt may wait for the service to answer.
 *
 * A bounded wait is not a nicety, it is what makes a failure representable. Every read on the recipe
 * surfaces flows into a TanStack Query whose `isLoading` is `isPending && isFetching`: with no timeout, a
 * connection that never answers (an ALB target draining mid-deploy, a Fargate cold start, a stalled query, a
 * mobile network handoff that drops the socket without an RST) leaves the promise pending for the life of the
 * page, so the surface's loading branch never flips and BOTH its empty and error branches become unreachable
 * — the viewer gets a skeleton forever with no retry. 10s is generous for the JSON reads/writes this client
 * makes (the sibling `@kitchensink/food-service-client` uses 8s) and is deliberately longer than any healthy
 * p99, so it only ever fires on a genuine hang.
 */
export const DEFAULT_REQUEST_TIMEOUT_MS = 10_000;

/**
 * The wording a screen showed the cook when it made a recipe public: the Public confirmation and the statement. A caller
 * passes only what its screen showed. The client never supplies a wording of its own.
 */
export type SetRecipeVisibilityExtras = Pick<SetRecipeVisibilityRequest, 'publicConfirmation' | 'statement'>;

/** Construction options, the back-off of a refused bearer's replay among them. */
export interface RecipeServiceClientOptions extends IdentitySyncBackoffOptions {
    /** The recipe API base origin, e.g. `https://api.commise.app` (no trailing `/v1`). */
    readonly baseUrl: string;
    /** A user session or M2M bearer token (literal or per-request callback). */
    readonly token?: TokenSource;
    /** Injectable `fetch` (defaults to the global `fetch`) — enables test doubles. */
    readonly fetch?: typeof fetch;
    /**
     * Per-request timeout in milliseconds; defaults to {@link DEFAULT_REQUEST_TIMEOUT_MS}. A request that
     * exceeds it is ABORTED and rejects with {@link FetchUnavailableError}. Overridable per client (tests use
     * a few ms) but never disable-able: an unbounded wait is the defect this exists to prevent.
     */
    readonly timeoutMs?: number;
    /**
     * Where a contract-skew WARNING goes (drift layer 3, CODING_STANDARDS §15.2.5). Defaults to `console.warn`.
     *
     * This package has no logging seam of its own and this is not the place to invent one: a skew warning is
     * the ONLY thing this client ever emits out-of-band, so it gets one narrowly-named sink rather than a logger
     * abstraction nothing else would use. Supply it to route the warning into a real logger (Sentry on web, the
     * RN console on mobile), or to assert on it in a test.
     */
    readonly onContractSkew?: (message: string) => void;
}

/**
 * A normalized response: status and parsed JSON body (or `undefined` for empty/`204`).
 *
 * @notWireShape This client's own transport envelope — the recipe service never sends this object. It is what
 *   `normalizeResponse()` folds both a success `Response` and a thrown ky `HTTPError`'s response into, so one
 *   `toError` can map either by status; nothing in `@kitchensink/schema-recipe` describes it. (The wire BODIES
 *   it carries at `.body` are parsed against the published contract.)
 */
interface RawResponse {
    readonly status: number;
    readonly body: unknown;
    /** The seconds a refusal's `Retry-After` header asked for, already parsed. Absent when it carried none. */
    readonly retryAfterSeconds?: number;
}

/** A JSON-serializable query-parameter bag (scalars, or arrays for repeated params). */
type QueryParams = Record<string, string | number | boolean | readonly string[] | undefined>;

/**
 * Expand a query-parameter bag into `[key, value]` entries for ky's `searchParams` option. Arrays become
 * repeated entries (matching the OpenAPI `style=form, explode=true`) and `undefined` entries are dropped;
 * ky serializes the entries with `URLSearchParams`, so the wire output is identical to a hand-rolled
 * `?a=1&b=x&b=y`. Returns `[]` when the bag has no defined values (ky then appends no query string).
 */
function toSearchParamsEntries(params: QueryParams): [string, string][] {
    const entries: [string, string][] = [];

    for (const [key, value] of Object.entries(params)) {
        if (value === undefined) {
            continue;
        }

        if (Array.isArray(value)) {
            for (const item of value) {
                entries.push([key, String(item)]);
            }
        } else {
            entries.push([key, String(value as string | number | boolean)]);
        }
    }

    return entries;
}

/** Strip a leading `/` from a path so it joins onto ky's `prefixUrl` (which forbids a leading slash). */
function stripLeadingSlash(path: string): string {
    return path.replace(/^\/+/, '');
}

/** Parse `text` as JSON, or return `undefined` when it is not valid JSON (never throws). */
function safeJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return undefined;
    }
}

/**
 * Normalize a `fetch`/ky {@link Response} (a success response, or the one carried by a thrown
 * {@link HTTPError}) into a {@link RawResponse}: its status plus the parsed JSON body, or an `undefined`
 * body for an empty/`204` response.
 *
 * A **2xx** body must be JSON per the wire contract, so it is parsed strictly — a malformed one is a real
 * fault that must surface (and the typed methods then validate its shape via the response schema). A
 * **non-2xx** (error) body, however, is often NOT JSON: the shared internet-facing ALB emits an
 * HTML/plaintext page for `502`/`503`/`504` during every deploy, and many `500`s return a stack trace.
 * Parsing that strictly used to throw a raw `SyntaxError` that escaped `toError` entirely — so `is*`
 * guards returned `false` and consumers crashed generically instead of seeing a recoverable
 * service-unavailable state. Soften the error-body parse so `toError` maps by status (B16).
 *
 * @sideEffect Reads (consumes) the response body stream.
 */
/**
 * Fold ky 2's pre-parsed `HTTPError.data` into the body shape {@link RawResponse} carries.
 *
 * ⚠️ A STRING IS STILL PARSED, exactly as `safeJson(text)` did before. ky sets `data` to plain text
 * whenever the content-type is not JSON — including a JSON body served without the header, which is what a
 * fetch mock produces and what cost 12 tests their domain error code when this discarded strings outright.
 * An ALB's 502 HTML page reaches the same `undefined` it always did, by failing to parse rather than by
 * being a string.
 *
 * @param data - What ky parsed out of the error response.
 * @returns The parsed body, or `undefined` when there was none to parse. Pure.
 */
function readErrorData(data: unknown): unknown {
    if (data === undefined || data === null) {
        return undefined;
    }

    if (typeof data !== 'string') {
        return data;
    }

    return safeJson(data);
}

async function normalizeResponse(response: Response): Promise<RawResponse> {
    const text = await response.text();

    if (text.length === 0) {
        return { status: response.status, body: undefined };
    }

    const body = response.ok ? JSON.parse(text) : safeJson(text);

    return { status: response.status, body };
}

/** The path of one public-version job. Pure. */
function publicVersionJobPath(jobId: string): string {
    return `/api/v1/public-version-jobs/${encodeURIComponent(jobId)}`;
}

export class RecipeServiceClient {
    private readonly baseUrl: string;
    private readonly token: TokenSource | undefined;
    private readonly backoff: IdentitySyncBackoffOptions;
    private readonly timeoutMs: number;
    /** The configured ky transport: base URL, JSON body/parse, the timeout, and typed error throwing. */
    private readonly http: KyInstance;
    /**
     * The resolved raw `fetch` — the two off-pipeline paths ride it (renamed from `probeFetch` when the
     * second one arrived, REVIEW F5): the drift-layer-3 skew probe (§15.2.5) and the analytics ingest
     * emit. Both deliberately do NOT go through `this.http`: ky's `beforeRequest` hook would attach the
     * caller's bearer to the unauthenticated `/health` probe (a background diagnostic has no business
     * minting the viewer's token), and the analytics emit needs `keepalive` + at-most-once with no retry
     * pipeline. Same instance as ky's, so an injected test double still sees both.
     */
    private readonly rawFetch: typeof fetch;
    /** Where a skew warning goes; `console.warn` unless the consumer supplied a sink. */
    private readonly onContractSkew: (message: string) => void;

    /** @param options - Base URL, optional token, an optional `fetch` double, and identity-sync retry config. */
    public constructor(options: RecipeServiceClientOptions) {
        this.baseUrl = withoutTrailingSlashes(options.baseUrl);
        this.token = options.token;
        this.backoff = {
            maxIdentitySyncRetries: options.maxIdentitySyncRetries,
            identitySyncBackoffMs: options.identitySyncBackoffMs,
            sleep: options.sleep,
        };
        this.timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
        this.rawFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
        this.onContractSkew =
            options.onContractSkew ??
            ((message: string): void => {
                console.warn(message);
            });
        // NOTHING skew-related happens here. Constructing a client must not touch the network — a client is
        // composed wherever the app mounts a provider, and per-request on a server-rendered path. See
        // `./contractSkew.ts` for where the check fires instead, and why.
        this.http = ky.create({
            // ky appends the single joining slash; input paths are passed without a leading slash.
            // ⚠️ `prefix`, not `prefixUrl` — renamed in ky 2.
            prefix: this.baseUrl,
            // The injected `fetch` (a test double) is used as-is; otherwise the platform global, bound to
            // `globalThis`. A BARE `fetch` reference handed to ky is invoked detached, which throws
            // `TypeError: Illegal invocation` in the browser (window.fetch must be called with `window` as
            // its receiver) — breaking every real browser request. Binding fixes it on web and is a no-op
            // in Node/RN. (Test doubles are plain functions and need no binding.)
            fetch: this.rawFetch,
            // A refused bearer's replay is `send()`'s (it reads the body and re-mints the token), and no other
            // status is retried — so ky's own retry is disabled.
            retry: 0,
            // The timeout, by contrast, is ky's to own: it aborts the request and rejects with ky's
            // `TimeoutError`, which `sendOnce` maps to `FetchUnavailableError`. It was `false` here (a
            // like-for-like carry-over of the hand-rolled `fetch` this client replaced), which left EVERY
            // request unbounded — see `DEFAULT_REQUEST_TIMEOUT_MS` for why that surfaced as a permanent
            // loading state rather than an error.
            timeout: this.timeoutMs,
            headers: { accept: 'application/json' },
        });
    }

    // ─── Recipes ────────────────────────────────────────────────────────────────────────────────

    /**
     * `POST /api/v1/recipes` — create a recipe (`201`).
     *
     * @param input - The recipe draft.
     * @returns The created recipe.
     * @throws {BadRequestError} on validation failure; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async createRecipe(input: CreateRecipeRequest): Promise<RecipeDetail> {
        const res = await this.send(
            'POST',
            '/api/v1/recipes',
            this.request('createRecipe', createRecipeRequestSchema, input),
        );

        return this.expect(res, 201, recipeDetailSchema);
    }

    /**
     * `GET /api/v1/recipes` — list the caller's recipes (paginated).
     *
     * @param params - Pagination + sort.
     * @param options - `signal`, which cancels the request.
     * @returns A paginated page of recipes.
     * @throws {UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async listRecipes(
        params: ListRecipesParams = {},
        options: { readonly signal?: AbortSignal } = {},
    ): Promise<PaginatedResponse<Recipe>> {
        const res = await this.send(
            'GET',
            '/api/v1/recipes',
            undefined,
            { page: params.page, pageSize: params.pageSize, sortBy: params.sortBy },
            options.signal,
        );

        return this.expect(res, 200, paginatedResponseSchema(recipeSchema));
    }

    /**
     * `GET /api/v1/recipes/{id}` — read a recipe by id.
     *
     * @param id - The recipe id.
     * @returns The recipe.
     * @throws {NotFoundError} when absent/tombstoned; {@link ForbiddenError} when not the owner.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getRecipeById(id: string): Promise<RecipeDetail> {
        const res = await this.send('GET', `/api/v1/recipes/${encodeURIComponent(id)}`);

        return this.expect(res, 200, recipeDetailSchema);
    }

    /**
     * `PATCH /api/v1/recipes/{id}` — update a recipe with optimistic concurrency.
     *
     * @param id - The recipe id.
     * @param input - The partial update carrying the caller's `expectedVersion`.
     * @returns The updated recipe.
     * @throws {VersionConflictError} on a stale `expectedVersion`; {@link ForbiddenError} when not owner.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async updateRecipe(id: string, input: UpdateRecipeRequest): Promise<RecipeDetail> {
        const res = await this.send(
            'PATCH',
            `/api/v1/recipes/${encodeURIComponent(id)}`,
            this.request('updateRecipe', updateRecipeRequestSchema, input),
        );

        return this.expect(res, 200, recipeDetailSchema);
    }

    /**
     * `DELETE /api/v1/recipes/{id}` — soft-delete (tombstone) a recipe (`204`).
     *
     * @param id - The recipe id.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async deleteRecipe(id: string): Promise<void> {
        const res = await this.send('DELETE', `/api/v1/recipes/${encodeURIComponent(id)}`);

        return this.expectNoContent(res, 204);
    }

    /**
     * `POST /api/v1/recipes/{id}/clone` — clone a public recipe into the caller's library (`201`).
     *
     * @param id - The source recipe id.
     * @returns The newly created clone.
     * @throws {ForbiddenError} when the source is not clonable; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async cloneRecipe(id: string): Promise<RecipeDetail> {
        const res = await this.send('POST', `/api/v1/recipes/${encodeURIComponent(id)}/clone`);

        return this.expect(res, 201, recipeDetailSchema);
    }

    /**
     * `PATCH /api/v1/recipes/{id}/visibility` — set a recipe's visibility.
     *
     * @param id - The recipe id.
     * @param visibility - The new visibility.
     * @param extras - The wording the cook was shown on the screen that made this write: the Public confirmation and the
     * statement. Sent exactly as given. Making a published recipe public without a confirmation is refused by the service
     * (`400 INVALID_VISIBILITY`, `PUBLIC_CONFIRMATION_REQUIRED`), because a wording is sent only when a screen showed it.
     * @returns The updated recipe.
     * @throws {ForbiddenError} when not the owner; {@link BadRequestError} on an invalid value.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async setRecipeVisibility(
        id: string,
        visibility: RecipeVisibility,
        extras: SetRecipeVisibilityExtras = {},
    ): Promise<RecipeDetail> {
        const res = await this.send(
            'PATCH',
            `/api/v1/recipes/${encodeURIComponent(id)}/visibility`,
            this.request('setRecipeVisibility', setRecipeVisibilityRequestSchema, { visibility, ...extras }),
        );

        return this.expect(res, 200, recipeDetailSchema);
    }

    /**
     * `POST /api/v1/recipes/{id}/ingredients/{position}/rebind` — move one line of the caller's recipe to a picked food,
     * or to what a name resolves to (plan 002 U5). The line keeps its amount, unit, notes, preparation and section.
     *
     * @param id - The recipe id.
     * @param position - The line's 0-based position in author order.
     * @param body - The version the caller edited, and the target.
     * @returns The recipe after the rebind.
     * @throws {VersionConflictError} when the recipe changed since the caller read it; {@link InvalidRequestError}
     *   when `body` is not a valid request, before anything is sent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async rebindIngredientLine(
        id: string,
        position: number,
        body: RebindIngredientLineRequest,
    ): Promise<RecipeDetail> {
        const res = await this.send(
            'POST',
            `/api/v1/recipes/${encodeURIComponent(id)}/ingredients/${encodeURIComponent(String(position))}/rebind`,
            this.request('rebindIngredientLine', rebindIngredientLineRequestSchema, body),
        );

        return this.expect(res, 200, recipeDetailSchema);
    }

    /**
     * `PUT /api/v1/recipes/{id}/rating` — set the caller's rating of a recipe (idempotent upsert, FR-013).
     *
     * The rater is the authenticated caller (the bearer token) — there is deliberately no rater field in
     * the body. Re-rating replaces the caller's previous rating; sending the same request twice has the
     * same effect as sending it once.
     *
     * @param id - The recipe id.
     * @param input - The `{ stars }` body (whole 1–5).
     * @returns The recipe with its recomputed `averageRating` / `ratingCount`.
     * @throws {ForbiddenError} (`CANNOT_RATE_OWN_RECIPE`) when the caller owns the recipe;
     *   {@link NotFoundError} when the recipe is absent OR not visible to the caller.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async setRecipeRating(id: string, input: SetRatingRequest): Promise<RecipeDetail> {
        const res = await this.send(
            'PUT',
            `/api/v1/recipes/${encodeURIComponent(id)}/rating`,
            this.request('setRecipeRating', setRatingRequestSchema, input),
        );

        return this.expect(res, 200, recipeDetailSchema);
    }

    /**
     * `DELETE /api/v1/recipes/{id}/rating` — remove the caller's rating of a recipe (`204`, FR-013).
     *
     * Idempotent: removing a rating that does not exist still succeeds with `204`.
     *
     * @param id - The recipe id.
     * @throws {NotFoundError} when the recipe is absent OR not visible to the caller.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async deleteRecipeRating(id: string): Promise<void> {
        const res = await this.send('DELETE', `/api/v1/recipes/${encodeURIComponent(id)}/rating`);

        return this.expectNoContent(res, 204);
    }

    // ─── Ingredients ────────────────────────────────────────────────────────────────────────────

    /**
     * `GET /api/v1/ingredients/search` — food's catalog hits that already have a binding the caller may see,
     * named from food. Each carries its `foodId`, which the recipe filter keys on.
     *
     * @param query - The name query.
     * @param limit - Max results (1–50; server default 10).
     * @returns The bound foods, in food's rank order.
     * @throws {UnauthorizedError} on auth failure; a `502 SOURCE_UNAVAILABLE` error when food did not answer,
     *   which is never an empty "no match".
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async searchIngredients(query: string, limit?: number): Promise<readonly Ingredient[]> {
        const res = await this.send('GET', '/api/v1/ingredients/search', undefined, { q: query, limit });

        return this.expect(res, 200, z.array(ingredientSchema));
    }

    /**
     * `POST /api/v1/ingredients/by-food` — bind a food the cook picked from food's search as a food-backed
     * ingredient (`200`).
     *
     * The pick path. The server reads the food's golden record, creates (or dedup-returns) the
     * `ingredients` row with the food service's OWN display name, and writes the per-100g nutrition +
     * household portions through before responding — so the ingredient this resolves with already carries
     * nutrition. That is why it is `200`, not `by-name`'s `202`: there is nothing to poll for a seeded,
     * already-`RESOLVED` food. `foodResolutionStatus` on the body remains authoritative, so the rare
     * still-resolving food routes through the same poll/disambiguate machinery as `by-name`.
     *
     * The body carries ONLY `foodId` by design — the display name is never client-supplied, because
     * `ingredients` is an ownerless catalog shared by every user.
     *
     * @param foodId - The opaque food id of the picked food.
     * @returns The food-backed ingredient, with its golden-record nutrition.
     * @throws {BadRequestError} when the food cannot back an ingredient (unknown, terminal, still resolving,
     *   or nameless) or `foodId` is blank/oversized; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async addIngredientByFood(foodId: string): Promise<Ingredient> {
        const res = await this.send(
            'POST',
            '/api/v1/ingredients/by-food',
            this.request('addIngredientByFood', addIngredientByFoodRequestSchema, { foodId }),
        );

        return this.expect(res, 200, ingredientSchema);
    }

    /**
     * `POST /api/v1/ingredients/by-food-variant` (curated U9) — bind a VARIANT the cook picked in the details
     * dialog (`200`). The answer's `foodId` is the variant's live root and its `variant` carries the parts.
     *
     * @param foodVariantId - The opaque variant id from the root's `variants` list.
     * @returns The bound ingredient.
     * @throws {BadRequestError} when food will not let the variant be bound, or the id is blank/oversized;
     *   {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async addIngredientByFoodVariant(foodVariantId: string): Promise<Ingredient> {
        const res = await this.send(
            'POST',
            '/api/v1/ingredients/by-food-variant',
            this.request('addIngredientByFoodVariant', addIngredientByFoodVariantRequestSchema, { foodVariantId }),
        );

        return this.expect(res, 200, ingredientSchema);
    }

    /**
     * `POST /api/v1/ingredients` — create a freeform ingredient (`201`).
     *
     * @param name - The ingredient name.
     * @returns The created ingredient.
     * @throws {BadRequestError} on an empty/oversized name; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async createIngredient(name: string): Promise<Ingredient> {
        const res = await this.send(
            'POST',
            '/api/v1/ingredients',
            this.request('createIngredient', createIngredientRequestSchema, { name }),
        );

        return this.expect(res, 201, ingredientSchema);
    }

    /**
     * `POST /api/v1/ingredients/by-name` — add an unknown food by name through the source-agnostic food service
     * (`202`, data-model R5). The ENTRY POINT of the async-resolution vertical: the server persists a
     * food-backed catalog row and returns it with a NON-terminal `foodResolutionStatus` (`PENDING` /
     * `UNRESOLVED`). `202 Accepted` (not `201`) signals that nutrition resolution is asynchronous and
     * incomplete — poll {@link getIngredientStatus} while `PENDING`.
     *
     * @param name - The food name to add.
     * @returns The created (or deduped) food-backed ingredient with its non-terminal resolution status.
     * @throws {BadRequestError} on an empty/oversized name; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async addIngredientByName(name: string): Promise<Ingredient> {
        const res = await this.send(
            'POST',
            '/api/v1/ingredients/by-name',
            this.request('addIngredientByName', createIngredientRequestSchema, { name }),
        );

        return this.expect(res, 202, ingredientSchema);
    }

    /**
     * `GET /api/v1/ingredients/by-name/proposals?name=` — the foods the add-by-name field SUGGESTS for what the cook
     * typed: their own earlier correction, a staff ruling, two cooks agreeing, a memo another cook's save taught.
     *
     * A READ. It binds nothing and writes nothing; the cook binds a proposal by picking it, through
     * {@link addIngredientByFood} or {@link addIngredientByFoodVariant}. The answer varies by caller and is always
     * `200`: a food food will not show, or a source that could not be read, is simply absent.
     *
     * @param name - The name the cook typed.
     * @param options - An abort signal, so a keystroke supersedes the request it made before.
     * @returns The phrase and the proposals, strongest source first. `source` is an open key: show the food even when it
     *   is one this client does not know.
     * @throws {UnauthorizedError} on auth failure; a `ZodError` if the response has drifted.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getIngredientNameProposals(
        name: string,
        options: { readonly signal?: AbortSignal } = {},
    ): Promise<IngredientNameProposalsResponse> {
        const res = await this.send(
            'GET',
            '/api/v1/ingredients/by-name/proposals',
            undefined,
            { name },
            options.signal,
        );

        return this.expect(res, 200, ingredientNameProposalsResponseSchema);
    }

    /**
     * `GET /api/v1/ingredients/food-references/{foodId}` (plan U18, R22) — how many live recipes reference
     * this food, plus the CALLER's own referencing recipe ids. The count spans all users; the ids never
     * do. Consumed by the food service's authored DELETE flow (with the caller's forwarded bearer) before
     * it honours or refuses the delete.
     *
     * @param foodId - The opaque food id.
     * @returns The reference count and the caller's own referencing recipe ids.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getFoodReferences(foodId: string): Promise<FoodReferencesResponse> {
        const res = await this.send('GET', `/api/v1/ingredients/food-references/${encodeURIComponent(foodId)}`);

        return this.expect(res, 200, foodReferencesResponseSchema);
    }

    /**
     * `GET /api/v1/ingredients/{id}/status` — poll a food-backed ingredient's async resolution (data-model R5).
     *
     * The server re-reads the food service, persists the current status (and golden-record nutrition once
     * `RESOLVED`), and returns the refreshed ingredient. Poll while `foodResolutionStatus` is `PENDING`;
     * stop on any terminal/resolved/unresolved state (see `useIngredientStatus`).
     *
     * @param id - The ingredient id.
     * @returns The refreshed ingredient with its current resolution status.
     * @throws {NotFoundError} when the ingredient is absent; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getIngredientStatus(id: string): Promise<Ingredient> {
        const res = await this.send('GET', `/api/v1/ingredients/${encodeURIComponent(id)}/status`);

        return this.expect(res, 200, ingredientSchema);
    }

    // ─── One import item ────────────────────────────────────────────────────────────────────────

    /**
     * `GET /api/v1/import/{importId}` for ONE item, found by its ordinal and never by its place in the page (`200`).
     *
     * @returns The item, and the caller's import allowance, which a refusal of it does not carry.
     * @throws {NotFoundError} when the import is gone, belongs to another user, or has no item at that ordinal.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getImportItem(importId: string, ordinal: number): Promise<ImportItemRead> {
        const after = ordinal > 0 ? `&after=${String(ordinal - 1)}` : '';
        const res = await this.send('GET', `/api/v1/import/${encodeURIComponent(importId)}?limit=1${after}`);
        const view = this.expect<ImportView>(res, 200, importViewSchema);
        const item = view.items.find((candidate) => candidate.ordinal === ordinal);

        if (item === undefined) {
            throw new NotFoundError('The import has no item at that ordinal');
        }

        return { item, allowance: view.allowance };
    }

    /**
     * `DELETE /api/v1/import/{importId}` — the import with ALL its items (`204`).
     *
     * @throws {NotFoundError} when the import is gone or belongs to another user.
     * @sideEffect Performs an authenticated HTTP request that deletes an import.
     */
    public async deleteImport(importId: string): Promise<void> {
        const res = await this.sendCommand(`/api/v1/import/${encodeURIComponent(importId)}`, undefined, 'DELETE');

        this.expectNoContent(res, 204);
    }

    // ─── Public versions (003B) ─────────────────────────────────────────────────────────────────
    //
    // The rules of each route are in `specs/003B-public-rewrite/contracts/publicVersion.api.md`. A refusal is a
    // `PublicVersionRefusedError`.

    /**
     * Start writing a public version, from an import item or from a saved recipe (`202`).
     *
     * @param input - The route, by `target`, and its body.
     * @returns The job and its state, new or the live one of an earlier Start.
     * @throws {PublicVersionRefusedError} on a refusal; {@link PrivateSlotsFullError} or
     *   {@link ImportQuotaExceededError} when the private save of a Both Start is refused.
     * @sideEffect Performs an authenticated HTTP request that creates a job.
     */
    public async startPublicVersion(input: StartPublicVersionInput): Promise<StartPublicVersionResponse> {
        const res = await this.sendStart(input);

        return this.expect(res, 202, startPublicVersionResponseSchema);
    }

    /**
     * Send a command (a `POST` unless said otherwise) with one deadline over the token, its replay and the request.
     * The request's own limit starts after the token, so a slow token would send a command long after the press.
     *
     * @sideEffect Performs an authenticated HTTP request.
     */
    private sendCommand(path: string, body?: unknown, method: 'POST' | 'DELETE' = 'POST'): Promise<RawResponse> {
        return this.send(method, path, body, undefined, AbortSignal.timeout(this.timeoutMs));
    }

    /** The request of {@link startPublicVersion}, one arm for each route. */
    private sendStart(input: StartPublicVersionInput): Promise<RawResponse> {
        switch (input.target) {
            case 'item':
                return this.sendCommand(
                    `/api/v1/import/${encodeURIComponent(input.importId)}/items/${encodeURIComponent(String(input.ordinal))}/public-version`,
                    this.request('startPublicVersion', startPublicVersionRequestSchema, input.request),
                );
            case 'recipe':
                return this.sendCommand(
                    `/api/v1/recipes/${encodeURIComponent(input.recipeId)}/public-version`,
                    this.request('startPublicVersion', startLaterPublicVersionRequestSchema, input.request),
                );
        }
    }

    /**
     * `GET /api/v1/public-version-jobs/{jobId}` — the caller's job (`200`). A state that this build does not know reads
     * as `unrecognised`.
     *
     * @throws {NotFoundError} when the job is gone or belongs to another user.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getPublicVersionJob(jobId: string): Promise<PublicVersionJobResponse> {
        const res = await this.send('GET', publicVersionJobPath(jobId));

        return this.expect(res, 200, publicVersionJobResponseSchema);
    }

    /**
     * Publish the cook's edited version (`201`, or `200` for a job that an earlier call had published).
     *
     * @param jobId - The job.
     * @param request - The edited title and steps, and what the page showed.
     * @returns The public recipe, and whether it was published before this call.
     * @throws {PublicVersionRefusedError} on a refusal; {@link PrivateSlotsFullError} or
     *   {@link ImportQuotaExceededError} when a limit refuses it.
     * @sideEffect Performs an authenticated HTTP request that writes a public recipe.
     */
    public async publishPublicVersion(
        jobId: string,
        request: PublishPublicVersionRequest,
    ): Promise<PublishPublicVersionResult> {
        const res = await this.sendCommand(
            `${publicVersionJobPath(jobId)}/publish`,
            this.request('publishPublicVersion', publishPublicVersionRequestSchema, request),
        );
        const replayed = res.status === 200;
        const published = this.expect<PublicVersionRecipeResponse>(
            res,
            replayed ? 200 : 201,
            publicVersionRecipeResponseSchema,
        );

        return { ...published, replayed };
    }

    /**
     * Keep the version's paste as a private recipe instead (`201`, or `200` when it was kept before).
     *
     * @throws {PublicVersionRefusedError} on a refusal; {@link PrivateSlotsFullError} or
     *   {@link ImportQuotaExceededError} when a limit refuses it.
     * @sideEffect Performs an authenticated HTTP request that writes a recipe.
     */
    public async keepPrivatePublicVersion(jobId: string): Promise<PublicVersionRecipeResponse> {
        const res = await this.sendCommand(`${publicVersionJobPath(jobId)}/keepPrivate`);

        return this.expect(res, res.status === 200 ? 200 : 201, publicVersionRecipeResponseSchema);
    }

    /**
     * Have the version written again (`202`).
     *
     * @throws {PublicVersionRefusedError} when no attempt is left or the job cannot run again.
     * @sideEffect Performs an authenticated HTTP request that puts the job back in the queue.
     */
    public async retryPublicVersion(jobId: string): Promise<PublicVersionStateResponse> {
        const res = await this.sendCommand(`${publicVersionJobPath(jobId)}/retry`);

        return this.expect(res, 202, publicVersionStateResponseSchema);
    }

    /**
     * Cancel the job (`200`). A published job stays published, so read the returned state.
     *
     * @sideEffect Performs an authenticated HTTP request that ends the job; on the public-only path it also discards
     *   the import.
     */
    public async cancelPublicVersionJob(jobId: string): Promise<PublicVersionStateResponse> {
        const res = await this.sendCommand(`${publicVersionJobPath(jobId)}/cancel`);

        return this.expect(res, 200, publicVersionStateResponseSchema);
    }

    /**
     * `GET /api/v1/recipes/{recipeId}/public-version/offer` — what the later route offers for a saved recipe (`200`).
     * The whole answer: an offer with a newer server's word has no `offer`.
     *
     * @throws {NotFoundError} for another cook's recipe, a missing one, or one with no source record.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getPublicVersionOffer(recipeId: string): Promise<PublicVersionOfferResponse> {
        const res = await this.send('GET', `/api/v1/recipes/${encodeURIComponent(recipeId)}/public-version/offer`);

        return this.expect(res, 200, publicVersionOfferResponseSchema);
    }

    // ─── Parse jobs ─────────────────────────────────────────────────────────────────────────────
    //
    // The ASYNC ingredient-parse resource (plan U9, origin D9/R13). Four endpoints, ONE response shape:
    // `POST` accepts a pasted block and answers `202` with the job view, `GET` polls it, and the two
    // mutations (`retry`, `lines/{i}`) re-open asynchronous work and therefore also answer `202`.
    //
    // ⛔ A PARSE BINDS NOTHING (R19). The proposals this returns carry a food NAME and no id, and the
    // reviewed draft is created through the ordinary `createRecipe` — which re-validates every food id
    // through `by-food` admission. Nothing here writes a recipe, and no caller should treat a proposal as
    // one.

    /**
     * `POST /api/v1/recipe-parse-jobs` — submit a pasted ingredient block; parsing continues asynchronously
     * (`202`).
     *
     * ⚠️ THE OUTBOUND PARSE IS NOT CEREMONY HERE. `createParseJobRequestSchema` refines with the SHARED
     * `refuseParseJobLines` — the same splitter the service stores with — so an over-long line, a paste past
     * the line cap, and a block with no non-empty lines are all refused HERE, at the call site that built
     * the body, naming the offending index. A caller that wants to show that before the user presses submit
     * should run `refuseParseJobLines(splitParseJobLines(text))` itself (both are `@kitchensink/recipe-core`
     * exports); this is the backstop, not the affordance.
     *
     * @param input - The pasted text.
     * @returns The accepted job view — every submitted line, in submission order, all `pending`.
     * @throws {InvalidRequestError} when the paste is inadmissible per the published contract (no request is
     *   sent); {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request that creates a job and enqueues one message per line.
     */
    public async createParseJob(input: CreateParseJobRequest): Promise<ParseJobResponse> {
        const res = await this.send(
            'POST',
            '/api/v1/recipe-parse-jobs',
            this.request('createParseJob', createParseJobRequestSchema, input),
        );

        return this.expect(res, 202, parseJobResponseSchema);
    }

    /**
     * `GET /api/v1/recipe-parse-jobs/{id}` — poll the caller's own job (`200`).
     *
     * ⚠️ AN EXPIRED JOB IS A `200`, not an error: the service answers the read with `status: 'expired'`.
     * That is deliberate — a poll must be able to OBSERVE the TTL passing rather than start throwing — so a
     * surface renders expiry from the data here and only sees {@link ParseJobExpiredError} when it tries to
     * mutate.
     *
     * @param id - The job id.
     * @returns The job view.
     * @throws {NotFoundError} when the job is absent OR belongs to another user — one answer on purpose, so
     *   a stranger cannot learn the id exists; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getParseJob(id: string): Promise<ParseJobResponse> {
        const res = await this.send('GET', `/api/v1/recipe-parse-jobs/${encodeURIComponent(id)}`);

        return this.expect(res, 200, parseJobResponseSchema);
    }

    /**
     * `POST /api/v1/recipe-parse-jobs/{id}/retry` — re-drive exactly the `failed_retryable` lines (`202`).
     *
     * Narrower than it looks: a line the pipeline could not read is `unparseable` and TERMINAL (the
     * validator loop exhausted), so this re-drives only the lines whose message was lost or whose parse
     * failed transiently. Retrying a job with none of those is a no-op that still answers the current view.
     *
     * @param id - The job id.
     * @returns The job view after the re-drive, with the affected lines back to `pending`.
     * @throws {ParseJobExpiredError} when the TTL has passed (the remedy is a fresh paste, not a retry);
     *   {@link NotFoundError} for an absent or another user's job.
     * @sideEffect Performs an authenticated HTTP request that rewrites line statuses and enqueues messages.
     */
    public async retryParseJob(id: string): Promise<ParseJobResponse> {
        const res = await this.send('POST', `/api/v1/recipe-parse-jobs/${encodeURIComponent(id)}/retry`);

        return this.expect(res, 202, parseJobResponseSchema);
    }

    /**
     * `POST /api/v1/recipe-parse-jobs/{id}/matches` — ask the service to match the job's parsed foods to catalog foods
     * (`202`, ADR-0071).
     *
     * Call it from the poll loop when newly parsed lines appear. It is idempotent: a line already matched for its
     * current text is not matched or reviewed again. Each proposed food then carries a `match` — a PROPOSAL and up to
     * five candidates, never a binding. Bind only what the state allows (`confident`), and never let a late result
     * replace a pick the cook made.
     *
     * @param id - The job id.
     * @returns The job view with each proposed food's match.
     * @throws {ParseJobExpiredError} when the TTL has passed; {@link NotFoundError} for an absent or another user's job.
     * @sideEffect Performs an authenticated HTTP request that runs the match as the caller and asks the review gate.
     */
    public async proposeParseJobMatches(id: string): Promise<ParseJobResponse> {
        const res = await this.send('POST', `/api/v1/recipe-parse-jobs/${encodeURIComponent(id)}/matches`);

        return this.expect(res, 202, parseJobResponseSchema);
    }

    /**
     * `PATCH /api/v1/recipe-parse-jobs/{id}/lines/{lineIndex}` — replace one line's text and re-drive its
     * own parse (`202`).
     *
     * The stored digest moves WITH the text in one statement (R17), so a landing for the phrase the cook
     * just replaced matches zero rows and is discarded — which is why this is a line EDIT rather than a
     * delete-and-add, and why a whitespace-only replacement is refused (an edit is not a delete).
     *
     * @param id - The job id.
     * @param lineIndex - The line's 0-based position within the job — with the job id, its identity.
     * @param input - The replacement line.
     * @returns The job view with that line back to `pending`.
     * @throws {InvalidRequestError} on a blank/over-long replacement (no request is sent);
     *   {@link ParseJobExpiredError} when the TTL has passed; {@link NotFoundError} for an absent or another
     *   user's job.
     * @sideEffect Performs an authenticated HTTP request that rewrites the line and enqueues its message.
     */
    public async editParseJobLine(
        id: string,
        lineIndex: number,
        input: EditParseJobLineRequest,
    ): Promise<ParseJobResponse> {
        const res = await this.send(
            'PATCH',
            `/api/v1/recipe-parse-jobs/${encodeURIComponent(id)}/lines/${encodeURIComponent(String(lineIndex))}`,
            this.request('editParseJobLine', editParseJobLineRequestSchema, input),
        );

        return this.expect(res, 202, parseJobResponseSchema);
    }

    /**
     * `POST /api/v1/recipe-parse-jobs/{id}/withdraw-lines` — keep these lines as written: take them out of the
     * parse so no engine is asked for them (`200`). Idempotent.
     *
     * @param id - The job id.
     * @param input - The 0-based positions to withdraw (at least one).
     * @returns The job view, the withdrawn lines marked `withdrawn`.
     * @throws {InvalidRequestError} on an empty or out-of-range list (no request is sent);
     *   {@link ParseJobExpiredError} when the TTL has passed; {@link NotFoundError} for an absent or another
     *   user's job.
     * @sideEffect Performs an authenticated HTTP request that rewrites line statuses.
     */
    public async withdrawParseJobLines(id: string, input: WithdrawParseJobLinesRequest): Promise<ParseJobResponse> {
        const res = await this.send(
            'POST',
            `/api/v1/recipe-parse-jobs/${encodeURIComponent(id)}/withdraw-lines`,
            this.request('withdrawParseJobLines', withdrawParseJobLinesRequestSchema, input),
        );

        return this.expect(res, 200, parseJobResponseSchema);
    }

    // ─── Versions ───────────────────────────────────────────────────────────────────────────────

    /**
     * `GET /api/v1/recipes/{id}/versions` — list a recipe's recent versions (up to 10).
     *
     * @param id - The recipe id.
     * @returns The version list.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async listRecipeVersions(id: string): Promise<readonly RecipeVersion[]> {
        const res = await this.send('GET', `/api/v1/recipes/${encodeURIComponent(id)}/versions`);

        return this.expect(res, 200, z.array(recipeVersionSchema));
    }

    /**
     * `GET /api/v1/recipes/{id}/versions/{versionNumber}` — read a specific version snapshot.
     *
     * @param id - The recipe id.
     * @param versionNumber - The 1-based version number.
     * @returns The version snapshot.
     * @throws {NotFoundError} when the recipe/version is absent; {@link ForbiddenError} when not owner.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getRecipeVersion(id: string, versionNumber: number): Promise<RecipeVersion> {
        const res = await this.send(
            'GET',
            `/api/v1/recipes/${encodeURIComponent(id)}/versions/${encodeURIComponent(String(versionNumber))}`,
        );

        return this.expect(res, 200, recipeVersionSchema);
    }

    /**
     * `POST /api/v1/recipes/{id}/versions/{versionNumber}/restore` — restore a recipe to a prior version.
     *
     * @param id - The recipe id.
     * @param versionNumber - The version to restore from.
     * @returns The restored recipe + version metadata.
     * @throws {VersionConflictError} on a concurrent update; {@link ForbiddenError} when not the owner.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async restoreRecipeVersion(id: string, versionNumber: number): Promise<RestoreVersionResponse> {
        const res = await this.send(
            'POST',
            `/api/v1/recipes/${encodeURIComponent(id)}/versions/${encodeURIComponent(String(versionNumber))}/restore`,
        );

        return this.expect(res, 200, restoreVersionResponseSchema);
    }

    // ─── Photos ─────────────────────────────────────────────────────────────────────────────────

    /**
     * `POST /api/v1/recipes/{id}/photos/upload-url` — mint a presigned S3 URL for a direct client upload.
     *
     * @param id - The recipe id.
     * @param request - File name, content type, and size (≤ 5 MiB).
     * @returns The presigned upload URL + object key.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when the recipe is absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async createPhotoUploadUrl(id: string, request: PhotoUploadUrlRequest): Promise<UploadUrlResponse> {
        const res = await this.send(
            'POST',
            `/api/v1/recipes/${encodeURIComponent(id)}/photos/upload-url`,
            this.request('createPhotoUploadUrl', createPhotoUploadRequestSchema, request),
        );

        return this.expect(res, 200, photoUploadUrlResponseSchema);
    }

    /**
     * `POST /api/v1/recipes/{id}/photos/confirm` — associate an uploaded object key with the recipe (`201`).
     *
     * @param id - The recipe id.
     * @param request - The uploaded object key + content type.
     * @returns The created photo record.
     * @throws {BadRequestError} when the max photo count is exceeded; {@link ForbiddenError} when not owner.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async confirmPhotoUpload(id: string, request: PhotoConfirmRequest): Promise<RecipePhoto> {
        const res = await this.send(
            'POST',
            `/api/v1/recipes/${encodeURIComponent(id)}/photos/confirm`,
            this.request('confirmPhotoUpload', confirmPhotoRequestSchema, request),
        );

        return this.expect(res, 201, recipePhotoSchema);
    }

    /**
     * `GET /api/v1/recipes/{id}/photos` — list a recipe's photos.
     *
     * @param id - The recipe id.
     * @returns The photos, in display order.
     * @throws {NotFoundError} when the recipe is absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async listRecipePhotos(id: string): Promise<readonly RecipePhoto[]> {
        const res = await this.send('GET', `/api/v1/recipes/${encodeURIComponent(id)}/photos`);

        return this.expect(res, 200, z.array(recipePhotoSchema));
    }

    /**
     * `DELETE /api/v1/recipes/{id}/photos/{photoId}` — delete a photo (`204`).
     *
     * @param id - The recipe id.
     * @param photoId - The photo id.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async deleteRecipePhoto(id: string, photoId: string): Promise<void> {
        const res = await this.send(
            'DELETE',
            `/api/v1/recipes/${encodeURIComponent(id)}/photos/${encodeURIComponent(photoId)}`,
        );

        return this.expectNoContent(res, 204);
    }

    /**
     * `PATCH /api/v1/recipes/{id}/photos/reorder` — set the final display order of a recipe's photos.
     *
     * @param id - The recipe id.
     * @param photoIds - The photo ids in the desired order (1–10).
     * @returns The reordered photos.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async reorderRecipePhotos(id: string, photoIds: readonly string[]): Promise<readonly RecipePhoto[]> {
        const res = await this.send(
            'PATCH',
            `/api/v1/recipes/${encodeURIComponent(id)}/photos/reorder`,
            this.request('reorderRecipePhotos', reorderPhotosRequestSchema, { photoIds }),
        );

        return this.expect(res, 200, z.array(recipePhotoSchema));
    }

    // ─── Collections ────────────────────────────────────────────────────────────────────────────

    /**
     * `POST /api/v1/collections` — create a collection (`201`).
     *
     * @param request - Name + optional description/visibility.
     * @returns The created collection.
     * @throws {BadRequestError} on validation failure; {@link UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async createCollection(request: CreateCollectionRequest): Promise<Collection> {
        const res = await this.send(
            'POST',
            '/api/v1/collections',
            this.request('createCollection', createCollectionRequestSchema, request),
        );

        return this.expect(res, 201, collectionResponseSchema);
    }

    /**
     * `GET /api/v1/collections` — list the caller's collections (paginated).
     *
     * @param params - Pagination.
     * @returns A paginated page of collections.
     * @throws {UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async listCollections(params: ListCollectionsParams = {}): Promise<PaginatedResponse<Collection>> {
        const res = await this.send('GET', '/api/v1/collections', undefined, {
            page: params.page,
            pageSize: params.pageSize,
        });

        return this.expect(res, 200, collectionListResponseSchema);
    }

    /**
     * `GET /api/v1/collections/{id}` — read a collection with its member recipes.
     *
     * @param id - The collection id.
     * @returns The collection + recipes.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getCollectionById(id: string): Promise<CollectionWithRecipes> {
        const res = await this.send('GET', `/api/v1/collections/${encodeURIComponent(id)}`);

        return this.expect(res, 200, collectionWithRecipesResponseSchema);
    }

    /**
     * `PATCH /api/v1/collections/{id}` — update a collection.
     *
     * @param id - The collection id.
     * @param request - The partial update (at least one field).
     * @returns The updated collection.
     * @throws {ForbiddenError} when not the owner; {@link BadRequestError} on validation failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async updateCollection(id: string, request: UpdateCollectionRequest): Promise<Collection> {
        const res = await this.send(
            'PATCH',
            `/api/v1/collections/${encodeURIComponent(id)}`,
            this.request('updateCollection', updateCollectionRequestSchema, request),
        );

        return this.expect(res, 200, collectionResponseSchema);
    }

    /**
     * `DELETE /api/v1/collections/{id}` — delete a collection (`204`).
     *
     * @param id - The collection id.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async deleteCollection(id: string): Promise<void> {
        const res = await this.send('DELETE', `/api/v1/collections/${encodeURIComponent(id)}`);

        return this.expectNoContent(res, 204);
    }

    /**
     * `POST /api/v1/collections/{id}/recipes` — add a recipe to a collection (`201`).
     *
     * @param id - The collection id.
     * @param recipeId - The recipe to add.
     * @returns The created membership record.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when either is absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async addRecipeToCollection(id: string, recipeId: string): Promise<CollectionRecipeMembership> {
        const res = await this.send(
            'POST',
            `/api/v1/collections/${encodeURIComponent(id)}/recipes`,
            this.request('addRecipeToCollection', addRecipeToCollectionRequestSchema, { recipeId }),
        );

        return this.expect(res, 201, collectionRecipeMembershipResponseSchema);
    }

    /**
     * `DELETE /api/v1/collections/{id}/recipes/{recipeId}` — remove a recipe from a collection (`204`).
     *
     * @param id - The collection id.
     * @param recipeId - The recipe to remove.
     * @throws {ForbiddenError} when not the owner; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async removeRecipeFromCollection(id: string, recipeId: string): Promise<void> {
        const res = await this.send(
            'DELETE',
            `/api/v1/collections/${encodeURIComponent(id)}/recipes/${encodeURIComponent(recipeId)}`,
        );

        return this.expectNoContent(res, 204);
    }

    /**
     * `POST /api/v1/collections/{id}/clone` — clone a collection into the caller's library (`201`).
     *
     * @param id - The source collection id.
     * @param request - Optional name/description overrides.
     * @returns The newly created clone.
     * @throws {ForbiddenError} when the source is not clonable; {@link NotFoundError} when absent.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async cloneCollection(id: string, request?: CloneCollectionRequest): Promise<Collection> {
        const res = await this.send(
            'POST',
            `/api/v1/collections/${encodeURIComponent(id)}/clone`,
            // `optionalRequest`, not `request(… ?? {})`: `cloneCollectionRequestSchema` carries `.default({})`, so
            // parsing `undefined` would MATERIALIZE a `{}` body and this endpoint deliberately sends none.
            this.optionalRequest('cloneCollection', cloneCollectionRequestSchema, request),
        );

        return this.expect(res, 201, collectionResponseSchema);
    }

    /**
     * `POST /api/v1/collections/{id}/pull-from-source/preview` — PREVIEW a pull without mutating (W5 Task 5).
     * Read-only: the server runs this in a read-only transaction, so it is structurally incapable of
     * writing. Show the returned diff to the caller, then echo it back as `previewedDiff` on
     * {@link pullCollectionFromSource} so the commit can detect drift between preview and commit.
     *
     * @param id - The (cloned) collection id.
     * @returns The `{ added, removed, unchanged }` diff pulling would apply.
     * @throws {BadRequestError} (`COLLECTION_NOT_CLONED`) when the collection has no source to pull from.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async previewPullFromSource(id: string): Promise<PullDiff> {
        const res = await this.send('POST', `/api/v1/collections/${encodeURIComponent(id)}/pull-from-source/preview`);

        return this.expect(res, 200, pullDiffSchema);
    }

    /**
     * `POST /api/v1/collections/{id}/pull-from-source` — pull new recipes from a cloned collection's source.
     *
     * @param id - The (cloned) collection id.
     * @param body - Optionally echoes the `previewedDiff` from {@link previewPullFromSource}; when present,
     *   the server re-derives the diff live and rejects with {@link PullDriftError} (carrying the fresh
     *   diff) if it no longer matches — so the caller never silently applies a set the user did not confirm.
     * @returns The resulting collection + the recipe ids this pull added.
     * @throws {BadRequestError} (`COLLECTION_NOT_CLONED`) when the collection has no source to pull from.
     * @throws {PullDriftError} when the previewed diff drifted from the live one (`PULL_DRIFT`, `409`).
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async pullCollectionFromSource(
        id: string,
        body?: { readonly previewedDiff?: PullDiff },
    ): Promise<PullFromSourceResponse> {
        const res = await this.send(
            'POST',
            `/api/v1/collections/${encodeURIComponent(id)}/pull-from-source`,
            this.optionalRequest('pullCollectionFromSource', pullFromSourceRequestSchema, body),
        );

        return this.expect(res, 200, pullFromSourceResponseSchema);
    }

    // ─── Search & account ───────────────────────────────────────────────────────────────────────

    /**
     * `GET /api/v1/search/recipes` — full-text recipe search with facets.
     *
     * @param params - Query, filters, pagination, and sort.
     * @returns Ranked results + facet counts.
     * @throws {UnauthorizedError} on auth failure.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async searchRecipes(params: RecipeSearchQuery = {}): Promise<RecipeSearchResponse> {
        const res = await this.send('GET', '/api/v1/search/recipes', undefined, {
            query: params.query,
            cuisine: params.cuisine,
            dietaryFlags: params.dietaryFlags,
            tags: params.tags,
            maxPrepTime: params.maxPrepTime,
            maxCookTime: params.maxCookTime,
            maxTotalTime: params.maxTotalTime,
            foodIds: params.foodIds,
            page: params.page,
            pageSize: params.pageSize,
            sortBy: params.sortBy,
            scope: params.scope,
        });

        return this.expect(res, 200, recipeSearchResponseSchema);
    }

    /**
     * `POST /api/v1/recipes/nutrition-batch` — per-serving nutrition for many recipes in one call (the
     * deferred calorie lookup).
     *
     * ⛔ A recipe the caller may not read is OMITTED from the returned map. A missing key means "not for
     * you", NEVER an error and never "no data" — do not treat absence as a failure, and do not fill it in.
     *
     * Each present entry is a discriminated union: `known` always carries a number (a `0` is a real
     * measured zero), `unaccounted` carries a reason and no figure at all. Narrow on `state` exhaustively;
     * there is deliberately no `pending` member, because a state a server can emit is a spinner a server
     * can pin forever.
     *
     * ⚠️ POST for a read. The response varies by caller by construction (the omission above IS the
     * authorization signal), so unlike food's `GET /api/v1/foods/nutrition` this can never be edge-cached.
     * It is idempotent in effect and safe for this transport to replay on a `401`.
     *
     * @param recipeIds - The recipes to report on. Bounded by `MAX_NUTRITION_RECIPE_IDS`; a longer list is
     *   refused HERE, before the round trip, by the published request schema.
     * @param options.signal - Cancels the request. The read seam (`recipeQueries().nutritionBatch`) composes
     *   the query's own signal with a finite deadline and passes the result here — which is what makes the
     *   promise a UI skeleton waits on always settle.
     * @returns Recipe id → nutrition state, for every READABLE recipe named.
     * @throws {InvalidRequestError} when the id list violates the published contract (empty, over-cap, or a
     *   malformed id); {@link UnauthorizedError} on auth failure; a `ZodError` if the response has drifted.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getRecipeNutrition(
        recipeIds: readonly string[],
        options: { readonly signal?: AbortSignal } = {},
    ): Promise<RecipeNutritionResponse> {
        const res = await this.send(
            'POST',
            '/api/v1/recipes/nutrition-batch',
            this.request('getRecipeNutrition', recipeNutritionRequestSchema, { recipeIds }),
            undefined,
            options.signal,
        );

        return this.expect(res, 200, recipeNutritionResponseSchema);
    }

    /**
     * `GET /api/v1/public/{locale}/recipes/{id}/retired` — whether a public id ended.
     *
     * @throws {RecipeServiceClientError} for any status but `200`.
     * @sideEffect Performs a network request without a credential.
     */
    public async isPublicRecipeRetired(
        locale: string,
        id: string,
        options: { readonly signal?: AbortSignal } = {},
    ): Promise<boolean> {
        const res = await this.askPublic(locale, id, 'retired', options.signal);

        return this.expect<PublicRecipeRetiredResponse>(res, 200, publicRecipeRetiredResponseSchema).retired;
    }

    /**
     * `GET /api/v1/public/{locale}/recipes/{id}/address` — the public id of the open recipe that a row id or a current
     * public id names.
     *
     * @returns The public id, or `undefined` for the not-available answer.
     * @throws {RecipeServiceClientError} for any other answer; a `404` without that body is not "not available".
     * @sideEffect Performs a network request without a credential.
     */
    public async getPublicRecipeAddress(
        locale: string,
        id: string,
        options: { readonly signal?: AbortSignal } = {},
    ): Promise<string | undefined> {
        const res = await this.askPublic(locale, id, 'address', options.signal);

        if (res.status === 404 && publicRecipeNotAvailableSchema.safeParse(res.body).success) {
            return undefined;
        }

        return this.expect<PublicRecipeAddressResponse>(res, 200, publicRecipeAddressResponseSchema).publicId;
    }

    /** One signed-out read. @sideEffect Performs a network request. */
    private async askPublic(
        locale: string,
        id: string,
        lookup: 'retired' | 'address',
        signal: AbortSignal | undefined,
    ): Promise<RawResponse> {
        const path = `/api/v1/public/${encodeURIComponent(locale)}/recipes/${encodeURIComponent(id)}/${lookup}`;

        // Not `send`: the answer is the same for every caller, so no credential goes with it.
        return this.sendOnce('GET', path, undefined, undefined, undefined, signal);
    }

    /**
     * `GET /api/v1/recipes/private-slots` - the caller's private-slot standing (ADR-0073).
     *
     * `limited` carries the live count and the limit THE SERVER states (the client never knows the number); `unlimited` is
     * Premium. A DISPLAY read: it may be a moment stale, and a private write is never withheld on it.
     *
     * @returns The standing.
     * @throws {UnauthorizedError} on auth failure; a `ZodError` if the response has drifted.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getPrivateSlots(): Promise<PrivateSlotUsage> {
        const res = await this.send('GET', '/api/v1/recipes/private-slots');

        return this.expect(res, 200, privateSlotUsageSchema);
    }

    /**
     * `POST /api/v1/ingredients/food-nutrition` — per-100 g nutrition for a batch of food refs (plan 002 U9).
     *
     * Each distinct ref answers once: `found` with food's figures and a `freshness`, `absent` when food has nothing
     * the caller may read, or `unavailable` when food could not be asked. Narrow on `outcome` exhaustively, and
     * never render a missing figure as 0. Another user's private food answers exactly as an unknown id does.
     *
     * ⚠️ POST for a read, like `getRecipeNutrition`: the answer varies by caller, and it is safe for this transport
     * to replay on a `401`.
     *
     * @param refs - The food refs, root or variant. An empty or over-cap list is refused HERE, before the round
     *   trip, by the published request schema.
     * @param options.signal - Cancels the request; the read seam composes it with a finite deadline.
     * @returns One entry per distinct ref, in order of first appearance.
     * @throws {InvalidRequestError} when the list violates the published contract; {@link UnauthorizedError} on
     *   auth failure; a `ZodError` if the response has drifted.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getIngredientFoodNutrition(
        refs: IngredientFoodNutritionRequest['refs'],
        options: { readonly signal?: AbortSignal } = {},
    ): Promise<IngredientFoodNutritionResponse> {
        const res = await this.send(
            'POST',
            '/api/v1/ingredients/food-nutrition',
            this.request('getIngredientFoodNutrition', ingredientFoodNutritionRequestSchema, { refs }),
            undefined,
            options.signal,
        );

        return this.expect(res, 200, ingredientFoodNutritionResponseSchema);
    }

    /**
     * `POST /api/v1/account/erasure` — request IRREVERSIBLE GDPR account erasure (`202`, idempotent).
     *
     * The `request` argument is REQUIRED, and that is a deliberate tightening: `confirmationPhrase` is the
     * intent gate on an unrecoverable action, so a call with no argument could only ever have produced a
     * `400`. It was optional here purely as a leftover from when the phrase itself was optional. Both
     * production call sites already pass a full body.
     *
     * @param request - The confirmation phrase, plus the optional per-recipe donate election.
     * @returns The (possibly pre-existing) erasure job id + status.
     * @throws {BadRequestError} (`400`) when the phrase is absent, empty, or does not match.
     * @throws {GoneError} (`410`) when the account has already been erased; {@link UnauthorizedError} on auth.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async requestAccountErasure(request: ErasureRequest): Promise<ErasureRequestAcceptedResponse> {
        const res = await this.send(
            'POST',
            '/api/v1/account/erasure',
            this.request('requestAccountErasure', erasureRequestSchema, request),
        );

        return this.expect(res, 202, erasureRequestAcceptedResponseSchema);
    }

    /**
     * `POST /api/v1/account/test-reset` — a TEST PRINCIPAL's self-purge (ADR-0040 §5): record a job that
     * hard-deletes everything the caller owns, and hand it to the account-erasure worker (`202`).
     *
     * ⛔ A FIXTURE DOOR, NOT A PRODUCT SURFACE. It takes no body — the principal is the token, so there is no
     * target to name — and it is repeatable: an in-flight job is returned rather than a second one. Anyone the
     * service's two-witness gate refuses (not a signed test principal, or not in its registry) receives the
     * `404` an unrouted path answers, so this method is inert for a real user. Its only caller is the pool
     * reset in `@kitchensink/e2e-seed`.
     *
     * @returns The queued job, or the one already running.
     * @throws {NotFoundError} (`404`) when the caller is not a registered test principal — or the stage does
     *   not route the door at all; {@link UnauthorizedError} on auth.
     * @sideEffect Performs an authenticated HTTP request that starts an asynchronous, destructive purge.
     */
    public async requestTestReset(): Promise<TestResetAcceptedResponse> {
        const res = await this.send('POST', '/api/v1/account/test-reset');

        return this.expect(res, 202, testResetAcceptedResponseSchema);
    }

    /**
     * `GET /api/v1/account/test-reset/{jobId}` — where one of the caller's own reset jobs stands (`200`); the
     * status query a reset polls until `completed` or `failed`.
     *
     * @param jobId - The id `requestTestReset` returned.
     * @returns The job's status body.
     * @throws {NotFoundError} (`404`) for another principal's job, a malformed id, or a caller the gate refuses.
     * @sideEffect Performs an authenticated HTTP request.
     */
    public async getTestReset(jobId: string): Promise<TestResetJobResponse> {
        const res = await this.send('GET', `/api/v1/account/test-reset/${encodeURIComponent(jobId)}`);

        return this.expect(res, 200, testResetJobResponseSchema);
    }

    /**
     * Emit one analytics batch to the ingest door — `POST /ingest/v1/events` (analytics plan U5).
     *
     * ⛔ DELIBERATELY OFF this client's ky pipeline: the route is off the domain contract (its schema is
     * the `@kitchensink/recipe-core` `analytics/event-payload` subpath, never `@kitchensink/schema-recipe`),
     * delivery is AT-MOST-ONCE (origin R11 — no retry, no 401 replay: a re-minted send is what the
     * event id's dedup exists for, and analytics is never worth a second token round-trip), and the
     * request sets `keepalive` so a web flush survives navigation (KTD4b; React Native ignores the flag).
     * A raw `Request` through the injected fetch keeps all of that explicit — and throws on any non-2xx,
     * because the TRANSPORT never hides an outcome; the emitting hook is what swallows.
     *
     * @param batch - The validated event batch (the caller builds it from the shared payload module).
     * @throws {Error} On any non-2xx response or transport failure — callers fire-and-forget.
     * @sideEffect Performs one authenticated HTTP request, exactly once.
     */
    public async emitAnalyticsEvents(batch: AnalyticsEventBatch): Promise<void> {
        const token = await resolveBearer(this.token, false);
        const headers: Record<string, string> = { 'content-type': 'application/json' };

        if (token !== undefined) {
            headers['authorization'] = `Bearer ${token}`;
        }

        const response = await this.rawFetch(
            new Request(`${this.baseUrl}/ingest/v1/events`, {
                method: 'POST',
                headers,
                body: JSON.stringify(batch),
                keepalive: true,
            }),
        );

        if (!response.ok) {
            throw new Error(`Analytics ingest answered ${response.status}.`);
        }
    }

    // ─── Transport ──────────────────────────────────────────────────────────────────────────────

    /**
     * Issue an authenticated request and normalize the response (status + parsed body). A refused bearer is
     * replayed by the shared rule (`@kitchensink/retry-after/bearer-replay`): `IDENTITY_SYNC_PENDING` after the
     * configured back-off, an ordinary `401` once, and either only with a bearer a fresh mint made different. No
     * other status is retried.
     *
     * @param method - HTTP method.
     * @param path - Path beginning with `/`.
     * @param body - Optional JSON body.
     * @param query - Optional query-parameter bag (serialized by ky's `searchParams`).
     * @param signal - Optional caller cancellation. ⚠️ It bounds the WHOLE call, including the replays and their
     *   back-off — which the per-attempt `timeoutMs` deliberately does not: five attempts plus back-off can
     *   legitimately outlast any single one of them. A read whose consumer renders a skeleton needs the
     *   call-level bound, not the attempt-level one. A signal that ends while a refusal is waited out answers that
     *   refusal.
     * @returns The normalized response.
     * @sideEffect Performs network requests via the injected `fetch`, calls the token callback and may wait out a
     *   back-off.
     */
    private async send(
        method: string,
        path: string,
        body?: unknown,
        query?: QueryParams,
        signal?: AbortSignal,
    ): Promise<RawResponse> {
        const res = await withBearerReplay({
            token: this.token,
            send: (bearer) => this.sendOnce(method, path, body, query, bearer, signal),
            verdictOf: bearerVerdictOf,
            backoff: this.backoff,
            signal,
        });

        // DRIFT LAYER 3 (Skew), consumer half — CODING_STANDARDS §15.2.5, owner ruling 2026-08-11: a mismatch
        // WARNS, it does not refuse. Fired HERE, after a response has been received, and deliberately NOT
        // awaited: it must add no latency, change no response, and never throw. Placed after the bearer replay so
        // one logical call produces at most one probe attempt, and once per ORIGIN per process rather than per
        // client instance (a client may be constructed per server-rendered request). See `./contractSkew.ts`.
        reportContractSkewOnce({ baseUrl: this.baseUrl, fetch: this.rawFetch, warn: this.onContractSkew });

        return res;
    }

    /**
     * Perform a single request via ky and normalize the response (status + parsed body). ky serializes the JSON
     * body and throws an {@link HTTPError} on a non-2xx status; both the success response and the error's response
     * are folded back into a {@link RawResponse} so `toError` maps the status to a typed error.
     *
     * @param bearer - The bearer to send, or `undefined` for none.
     * @sideEffect Performs a network request via the injected `fetch`.
     */
    private async sendOnce(
        method: string,
        path: string,
        body: unknown,
        query: QueryParams | undefined,
        bearer: string | undefined,
        signal?: AbortSignal,
    ): Promise<RawResponse> {
        const options: Options = { method };

        if (bearer !== undefined) {
            options.headers = { authorization: `Bearer ${bearer}` };
        }

        if (signal !== undefined) {
            // ky composes this with its own timeout signal, so the request is bounded by whichever fires
            // first — the caller's deadline or the per-attempt one.
            options.signal = signal;
        }

        if (body !== undefined) {
            options.json = body;
        }

        const searchParams = query ? toSearchParamsEntries(query) : [];

        if (searchParams.length > 0) {
            options.searchParams = searchParams;
        }

        try {
            return await normalizeResponse(await this.http(stripLeadingSlash(path), options));
        } catch (error) {
            if (error instanceof HTTPError) {
                // ⛔ `error.data`, NOT `error.response` — ky 2 CONSUMES the body to populate `data`, and its
                // own docs say so: "The response body is automatically consumed when populating
                // `error.data`, so `error.response.json()` and other body methods will not work." Re-reading
                // it throws `TypeError: Body is unusable`, which surfaced as 23 tests mapping auth and
                // 5xx responses to a raw TypeError instead of a typed client error.
                //
                // ⚠️ `data` is ALREADY PARSED: JSON when the content-type says so, plain text otherwise,
                // and `undefined` when the body is empty or unparseable — which is exactly the three-way
                // distinction `normalizeResponse` was making by hand, so nothing is lost by not re-reading.
                const waitSeconds = retryAfterSeconds(error.response.headers.get('retry-after'), Date.now());

                return {
                    status: error.response.status,
                    body: readErrorData(error.data),
                    ...(waitSeconds === undefined ? {} : { retryAfterSeconds: waitSeconds }),
                };
            }

            // A timeout is NOT a response — there is no status to map — so it cannot be folded into a
            // `RawResponse`. Re-throwing it as a typed client error (rather than leaking ky's own
            // `TimeoutError`) keeps the transport's contract "typed result or typed error", and lets a
            // consumer tell "the service did not answer" apart from "the service said no". It is thrown, not
            // returned, precisely so `send()`'s bearer replay cannot replay it — a retried timeout
            // would multiply the bounded wait straight back toward the unbounded one.
            if (error instanceof TimeoutError) {
                throw new FetchUnavailableError(
                    `Recipe service did not respond within ${this.timeoutMs}ms (${method} ${path})`,
                    error,
                );
            }

            // A caller's abort is the same KIND of outcome as a timeout — the service did not answer — and
            // it must stay a TYPED error rather than leaking a bare `DOMException`, so this transport's
            // contract ("a typed result or a typed error") holds for a cancelled read too. Thrown, never
            // returned, so `send()`'s bearer replay cannot replay a request the caller has abandoned.
            //
            // ⚠️ BOTH NAMES, and the second one is not hypothetical: a signal from `AbortSignal.timeout()`
            // — which is exactly how the deferred-nutrition read imposes its overall deadline — aborts with
            // `TimeoutError`, NOT `AbortError`. Matching only `AbortError` left the one case this mapping
            // exists for leaking a bare `DOMException`; the integration tier caught it, the mocked unit tier
            // could not.
            if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
                throw new FetchUnavailableError(`Recipe service request was aborted (${method} ${path})`, error);
            }

            throw error;
        }
    }

    /**
     * On the expected success `status`, **parse** the body with `schema` and return the validated value;
     * otherwise throw the typed error for the status. This is parse-don't-validate at the wire boundary
     * (DA1): the transport returns *validated domain values*, not `as`-casts, so a server response that
     * has drifted from `@kitchensink/recipe-core` fails loudly here at the edge (a typed parse error)
     * instead of surfacing as a mystery `undefined` deep in a component. The `as T` bridges the schema's
     * inferred output to the hand-written DTO interface — safe because `schema.parse` already validated
     * the runtime shape. Collapses the ~25 repeated `if (status) return body as T; throw toError` blocks
     * into one place (P6).
     *
     * EVERY success boundary in this client now goes through here or {@link expectNoContent}. Its sibling
     * `expectUnvalidated` — which returned `res.body as T` for envelopes that had no shared schema — is
     * DELETED: the four boundaries that still used it (`getCollectionById`, `addRecipeToCollection`,
     * `pullCollectionFromSource`, `requestAccountErasure`) are described by the generated contract now, so
     * there is no longer a response body this client trusts without parsing.
     *
     * @throws the typed error (via {@link toError}) on any non-`status` response, or a `ZodError` when the
     *   `status` body fails the schema.
     */
    private expect<T>(res: RawResponse, status: number, schema: z.ZodType): T {
        if (res.status === status) {
            return schema.parse(res.body) as T;
        }

        throw this.toError(res);
    }

    /**
     * Parse an OUTBOUND body against the request schema the service publishes, and return the parsed value.
     *
     * PARSE, DON'T VALIDATE — in the direction that was missing. Every write method used to hand `send()`
     * whatever it was given, so this client's only statement about a request body was a TypeScript annotation
     * that erases at runtime. Three concrete consequences, all of which this closes:
     *
     *  - A body that satisfied the client's TYPES but violated the schema's BOUNDS (`title` at 201 characters,
     *    `servings: 9999999999` against an int4 column) left as a request and came back as the service's
     *    `400` — or, before those ceilings existed, its `500`. The rule was published; nothing on this side
     *    ran it.
     *  - A body carrying a field the contract does NOT accept was sent and silently dropped. `visibility` on
     *    `PATCH /api/v1/recipes/{id}` is the live case: the editor sent it for as long as it existed and the
     *    service stripped it, so the client believed it had set something it had not.
     *  - The failure surfaced a network round-trip away from the code that built the body, described by the
     *    server's message rather than the field path.
     *
     * zod's key-stripping is doing real work here beyond checking: the parsed value is NORMALIZED, so a stray
     * property on a caller's object literal cannot reach the wire even when structural typing admitted it.
     *
     * @param operation - The method name, for the error message.
     * @param schema - The published request schema for this endpoint.
     * @param body - The caller's body.
     * @returns The parsed (and key-stripped) body.
     * @throws {InvalidRequestError} when the body does not satisfy the published contract — deliberately NOT a
     *   `BadRequestError`, which means "the server said 400" and is a different fault with a different fix.
     */
    private request<S extends z.ZodType>(operation: string, schema: S, body: unknown): z.output<S> {
        const parsed = schema.safeParse(body);

        if (!parsed.success) {
            throw new InvalidRequestError(operation, parsed.error);
        }

        return parsed.data as z.output<S>;
    }

    /**
     * Like {@link request}, but preserves an ABSENT body as absent.
     *
     * Needed because two endpoints (`POST /collections/{id}/clone`, `POST /collections/{id}/pull-from-source`)
     * legitimately take no body at all, and their published schemas carry `.default({})` — which is what makes a
     * bodyless `POST` legal server-side. Feeding `undefined` through `parse` would satisfy the default and hand
     * back `{}`, so the client would start sending `Content-Type: application/json` and a `{}` payload where it
     * previously sent nothing. That is a wire change dressed as a validation change, which is exactly the kind of
     * incidental drift this whole exercise exists to stop, so the absent case short-circuits.
     *
     * @param operation - The method name, for the error message.
     * @param schema - The published request schema for this endpoint.
     * @param body - The caller's body, or `undefined` for a bodyless request.
     * @returns The parsed body, or `undefined` when none was supplied.
     * @throws {InvalidRequestError} when a SUPPLIED body does not satisfy the published contract.
     */
    private optionalRequest<S extends z.ZodType>(operation: string, schema: S, body: unknown): z.output<S> | undefined {
        return body === undefined ? undefined : this.request(operation, schema, body);
    }

    /** Like {@link expect}, for a no-content (`204`/void) success — throws the typed error otherwise. */
    private expectNoContent(res: RawResponse, status: number): void {
        if (res.status === status) {
            return;
        }

        throw this.toError(res);
    }

    /**
     * Map a non-success response to its typed error.
     *
     * ── THE LAYERS, IN ORDER ──
     *
     * 1. **`recipeApiErrorSchema` — the published discriminated union — decides the error, keyed on `code`.**
     *    The `switch` in {@link errorForCode} is EXHAUSTIVE over the published codes, so a code the service adds
     *    is a `typecheck` failure in this file rather than a silent fall-through at runtime.
     * 2. **`publicVersionRefusalSchema`**, the public-version routes' refusals.
     * 3. **`apiErrorSchema` then the STATUS, for anything neither recognises.** A body may
     *    legitimately be an envelope carrying a code this build has never been taught (a deployed service adds
     *    codes ahead of a released mobile binary), or not our envelope at all — the shared internet-facing ALB
     *    serves an HTML page for `502`/`503`/`504` during every deploy (ADR-0003). Both degrade to "map by
     *    status alone", which {@link errorForStatus} still does correctly.
     *
     * ⚠️ THIS REPLACED AN UNCHECKED CAST, and the `@unparsedBoundary` tag that documented it is GONE. The read
     * was `(res.body ?? {}) as { code?, message?, details? }` because the service published no error envelope, so
     * there was nothing to parse against; it now publishes one. The `409` branch was the sharp edge — it told a
     * `PULL_DRIFT` from a `VERSION_CONFLICT` with a bare string compare on an unvalidated field, and anything
     * that was not the literal fell through to the version-conflict mapping, so a drifted code produced the WRONG
     * typed error rather than a recognisable failure. Both `409`s are now arms of the union.
     *
     * `safeParse` throughout, never `parse`: throwing here would replace a recoverable typed error with a
     * `ZodError` escaping the error-mapping path itself.
     *
     * @param res - The normalized non-success response.
     * @returns The typed error to throw.
     */
    private toError(res: RawResponse): RecipeServiceClientError {
        const known = recipeApiErrorSchema.safeParse(res.body);

        if (known.success) {
            return this.errorForCode(known.data, res);
        }

        const refusal = publicVersionRefusalSchema.safeParse(res.body);

        if (refusal.success) {
            return new PublicVersionRefusedError(res.status, refusal.data);
        }

        const envelope = apiErrorSchema.safeParse(res.body);

        return this.errorForStatus(res, envelope.success ? envelope.data : undefined);
    }

    /**
     * The typed error for a body whose `code` this build knows, narrowed by the published union.
     *
     * Every `details` read here is one the union GUARANTEES for that code, which is why there is no optional
     * chaining and no re-narrowing: `VERSION_CONFLICT` carries `versionConflictDetailsSchema` (composed into the
     * arm, so the 3-way-merge snapshots arrive typed) and `PULL_DRIFT` carries `details.diff`.
     *
     * ⚠️ `details.diff` is the ONE value still narrowed here rather than by the union, and the reason is a real
     * constraint recorded at the schema: generation flattens the authored schemas, so `apiError.schema.ts` cannot
     * import `pullDiffSchema` from `collections.schema.ts` to type it, and re-declaring the diff shape would make
     * a second authority for `PullDiff`. So the arm guarantees `diff` is PRESENT and this parses it with the
     * published `pullDiffSchema` — the same schema the preview response is parsed with.
     *
     * @param body - The narrowed error body.
     * @param res - The normalized response, for the status the un-classed codes keep.
     * @returns The typed error to throw. Pure.
     */
    private errorForCode(body: RecipeApiError, res: RawResponse): RecipeServiceClientError {
        switch (body.code) {
            case 'VERSION_CONFLICT':
                return new VersionConflictError(
                    body.details.currentVersion,
                    body.details.conflictingVersion,
                    body.message,
                    { server: body.details.server, base: body.details.base },
                );
            case 'PULL_DRIFT':
                return toPullDrift(body);
            case 'RECIPE_TOMBSTONED':
            case 'ACCOUNT_ALREADY_ERASED':
                return new GoneError(body.message, body.code);
            case 'RECIPE_NOT_FOUND':
            case 'NOT_FOUND':
            case 'PARSE_JOB_NOT_FOUND': // Plan U9: a stranger's job and a missing one are ONE answer on purpose.
            case 'IMPORT_NOT_FOUND': // ADR-0072: likewise a stranger's bulk import.
                return new NotFoundError(body.message, body.code);
            case 'NOT_OWNER':
            case 'CANNOT_RATE_OWN_RECIPE':
            case 'FORBIDDEN':
            case 'TEST_PRINCIPAL_CONTAINED': // ADR-0040: a contained test write — its code tells it from a scope gate.
            case 'ACCOUNT_SUSPENDED': // ADR-0081: a suspended account — a 403 whose code tells it from an ownership gate.
                return new ForbiddenError(body.message, body.code);
            case 'UNAUTHORIZED':
            case 'IDENTITY_SYNC_PENDING':
                return new UnauthorizedError(body.message, body.code);
            // The publish floor: its own class, carrying what is missing, and still a `BadRequestError`.
            case 'PRIVATE_FOODS_ON_PUBLIC_RECIPE':
                return new PrivateFoodsOnPublicRecipeError(body.details.lines, body.message);
            case 'PUBLISH_REQUIREMENTS_UNMET':
                return new PublishRequirementsUnmetError(body.details.missing, body.message);
            // The reason is parsed, not cast: a reason this client does not know reads as none, never as a throw.
            case 'INVALID_VISIBILITY':
                return new InvalidVisibilityError(
                    body.message,
                    invalidVisibilityReasonSchema.safeParse(body.details?.reason).data,
                );
            case 'VALIDATION_FAILED':
            case 'COLLECTION_NOT_CLONED':
            case 'UNKNOWN_INGREDIENT':
                return new BadRequestError(body.message, body.code);
            case 'SOURCE_UNAVAILABLE':
                return new SourceUnavailableError(body.message);
            // ⛔ MOVED OUT of the un-classed block below, and the reversal is deliberate. U9 shipped this
            // code with `// Plan U9: the TTL passed — the remedy is a fresh create, not a retry` sitting on
            // an `UnexpectedResponseError` arm, on the sound premise that NOTHING CONSUMED IT: the resource
            // and this client's arms landed in one commit with no caller. That premise no longer holds — the
            // paste/review surface now renders this outcome, and it renders it as its own sentence with its
            // own control. Two further reasons the old placement had to move rather than merely being inconvenient:
            // `UnexpectedResponseError` is defined as "a contract drift the caller should surface, not
            // swallow", and a modelled TTL outcome is not drift; and leaving it there forced the app layer
            // to string-compare `.code`, which is the knowledge `errorForCode` exists to hold exactly once.
            case 'PARSE_JOB_EXPIRED':
                return new ParseJobExpiredError(body.message);
            // 004 FR-022 — a 429 that is NOT a throttle: its own class carrying when the allowance reopens, which the
            // retry policy classifies terminal. Mapped here, off the code, so no surface string-compares `.code`.
            case 'IMPORT_QUOTA_EXCEEDED':
                return new ImportQuotaExceededError(body.details.resetsAt, body.message);
            // ADR-0073 - a 403 with a remedy of its own (free a slot or take Premium), terminal for the retry policy. Mapped off the code.
            case 'PRIVATE_SLOTS_FULL':
                return new PrivateSlotsFullError(body.details.used, body.details.limit, body.message);
            // ADR-0072 — two 409s a bulk-import surface acts on differently from any other conflict, so each is its own class.
            case 'IMPORT_CURSOR_MOVED':
                return new ImportCursorMovedError(body.details.cursorOrdinal, body.message);
            case 'IMPORT_ITEM_ALREADY_SAVED':
                return new ImportItemAlreadySavedError(body.details.ordinal, body.message);
            case 'IMPORT_ITEM_LOCKED':
                return new ImportItemLockedError(body.details.ordinal, body.details.stage, body.message);
            // Plan 002 R52 — a restore that would drop lines. Its own class for the reason the conflict has one:
            // the surface names the lines and offers a different remedy.
            case 'VERSION_LINE_UNRESTORABLE':
                return new VersionLineUnrestorableError(body.details.positions, body.message);
            // Every remaining code has no dedicated error class, so it keeps the response's OWN status and
            // carries its code for the caller to read. The status is deliberately taken from the response rather
            // than from the service's code→status table: that table is the SERVICE's, this client must not
            // re-declare it, and importing the service package to reach it would drag NestJS and drizzle into
            // web and mobile (ADR-0014, rejected alternative 2).
            //
            // Listing them EXPLICITLY rather than with a `default` is what makes the exhaustiveness gate below
            // reachable — a `default` would silently absorb a newly published code, which is the whole failure
            // this gate exists to prevent.
            case 'MAX_PHOTOS_EXCEEDED':
            case 'ARCHIVE_PENDING':
            case 'IMPORT_ID_IN_USE': // ADR-0072 §1: no surface branches on it; it keeps its 409 and its code.
            case 'IMPORT_STORAGE_FULL': // ADR-0072 §2: the bulk client reads the code; it keeps its 409.
            case 'HOLD_CLEAR_CONFLICT': // ADR-0106: a staff-only route no shipped client calls; it keeps its 409 and its code.
            case 'COLLECTION_LIMIT_REACHED':
            case 'PHOTO_PROCESSING_FAILED':
            case 'ARCHIVE_DLQ':
            case 'ERASURE_IN_PROGRESS':
            case 'PAYLOAD_TOO_LARGE':
            case 'UNSUPPORTED_MEDIA_TYPE':
            case 'TOO_MANY_REQUESTS':
            case 'NOT_READY':
            case 'INTERNAL_ERROR':
                return new UnexpectedResponseError(res.status, body.message, body.code, res.retryAfterSeconds);

            default: {
                // EXHAUSTIVENESS GATE (§15.1: drift must fail at `typecheck`, not in e2e). Adding a code to the
                // service's `recipeErrorCodeSchema` breaks this line until this client decides what it means —
                // and an OLDER client, which cannot have the arm, still degrades correctly because `safeParse`
                // rejects the unknown code before it ever gets here.
                const unhandled: never = body;

                return new UnexpectedResponseError(500, (unhandled as { message?: string }).message);
            }
        }
    }

    /**
     * The typed error for a body this build cannot narrow — an unknown code, or not our envelope at all.
     *
     * This is the ONLY place status still decides, and it must stay: it is the correct degradation for a service
     * deployed ahead of this binary, and for the ALB's HTML error page.
     *
     * @param res - The normalized non-success response.
     * @param envelope - The permissively-parsed envelope, when the body was at least that.
     * @returns The typed error to throw. Pure.
     */
    private errorForStatus(res: RawResponse, envelope: ApiErrorBody | undefined): RecipeServiceClientError {
        const message = envelope?.message;
        const code = envelope?.code;

        switch (res.status) {
            case 400:
                return new BadRequestError(message, code);
            case 401:
                return new UnauthorizedError(message, code);
            case 403:
                return new ForbiddenError(message, code);
            // ⛔ A 404 is "not there" only when the SERVICE said so, and the service always answers with a JSON
            // object. The shared ALB's own 404 (a host or path with no rule, ADR-0003) is a fixed text/plain page,
            // so a body that is not a JSON object is the ALB (`packages/infra/global/lib/platform/SharedAlbStack.ts`).
            // Reading it as "deleted" hid an outage behind a missing item (owner ruling 2026-11-26). The envelope is
            // not the test: Nest's default 404 body has no `code` and is still the service.
            case 404:
                return isParsedJson(res.body) ? new NotFoundError(message, code) : new ServiceUnreachableError();
            // A `409` this build cannot narrow keeps falling through to the version-conflict mapping, which is
            // the pre-convergence behaviour and remains the right guess: `VERSION_CONFLICT` is the only `409`
            // whose typed error carries data a caller acts on, and `toVersionConflict` tolerates a body with no
            // usable `details` by leaving the version numbers undefined.
            case 409:
                return toVersionConflict({ message, details: envelope?.details });
            case 410:
                return new GoneError(message, code);
            default:
                return new UnexpectedResponseError(res.status, message, code, res.retryAfterSeconds);
        }
    }
}

/**
 * Whether an error body parsed to a JSON object or array, which only the service sends: the ALB's pages are not JSON.
 *
 * @param body - The parsed error body, `undefined` when it did not parse.
 * @returns `true` for a parsed object or array. Pure.
 */
function isParsedJson(body: unknown): boolean {
    return typeof body === 'object' && body !== null;
}

/**
 * What a normalized response means for its bearer: `identitySyncPending` for the first-token sync-race `401`
 * (`code: IDENTITY_SYNC_PENDING`), `refused` for any other `401`, else `answered`. Pure.
 *
 * The body is PARSED against the published envelope rather than cast, and compared against
 * `IDENTITY_SYNC_PENDING_CODE` — the ONE published constant — so the back-off trigger cannot drift from what the
 * auth middleware emits. A `401` body that is not the envelope, or carries any other code, is an ordinary refusal.
 */
function bearerVerdictOf(res: RawResponse): BearerVerdict {
    if (res.status !== 401) {
        return 'answered';
    }

    const envelope = apiErrorSchema.safeParse(res.body);

    return envelope.success && envelope.data.code === IDENTITY_SYNC_PENDING_CODE ? 'identitySyncPending' : 'refused';
}

/**
 * Build a {@link VersionConflictError} from an `ErrorResponse` body, extracting the version `details`. When
 * the body carries the enriched W8-a.5 shape (server + optional base snapshots), those are parsed via
 * `versionConflictDetailsSchema` and attached so the conflict UI can 3-way merge without re-fetching; a bare
 * `{ currentVersion, conflictingVersion }` body still yields the numbers with `server`/`base` left undefined.
 */
function toVersionConflict(body: { message?: string; details?: Record<string, unknown> }): VersionConflictError {
    const details: Record<string, unknown> = body.details ?? {};
    const current = details['currentVersion'];
    const conflicting = details['conflictingVersion'];

    const enriched = versionConflictDetailsSchema.safeParse(details);

    return new VersionConflictError(
        typeof current === 'number' ? current : undefined,
        typeof conflicting === 'number' ? conflicting : undefined,
        body.message,
        enriched.success ? { server: enriched.data.server, base: enriched.data.base } : undefined,
    );
}

/**
 * Build a {@link PullDriftError} from a `PULL_DRIFT` `ErrorResponse` body, extracting + validating the
 * fresh diff carried at `details.diff` (`pullDriftError` in the recipe service). Falls back to an
 * empty-but-well-formed {@link PullDiff} on a malformed/absent `details.diff` — defensive parsing
 * symmetric with {@link toVersionConflict}'s `safeParse` — so a body drifted from the documented shape
 * still yields a typed, `diff`-carrying error rather than throwing out of the error-mapping path itself.
 */
function toPullDrift(body: { message?: string; details?: Record<string, unknown> }): PullDriftError {
    const parsed = pullDiffSchema.safeParse(body.details?.['diff']);
    const diff: PullDiff = parsed.success ? parsed.data : { added: [], removed: [], unchanged: [] };

    return new PullDriftError(diff, body.message);
}
