/**
 * THE RECIPE API'S OPENAPI SPEC — the declarative route table `openapi.yaml` is DERIVED from.
 *
 * WHAT THIS FILE IS. `@kitchensink/contract-gen` owns the *procedure* (zod → JSON Schema → document,
 * component registry, coverage accounting, the opaque-schema guard). This file owns the one thing that is
 * genuinely recipe-specific and cannot live anywhere else: which paths exist, what each returns, and which
 * authored schema describes it. Keeping the split that way is why there is ONE generator in the repo instead
 * of one per service — see `docs/CODING_STANDARDS.md` §15.2.
 *
 * `openapi.yaml` is a DERIVED artifact for EXTERNAL consumption — `oasdiff`, published docs, third-party
 * integrators. It is NOT a code-generation input and NOT the type authority: nothing in this repo compiles
 * against it, and the authority is the zod exported from `@kitchensink/schema-recipe`.
 *
 * ── COVERAGE IS COMPLETE: 41/41 OPERATIONS CARRY A RESPONSE SCHEMA ──
 *
 * It was 30/41 when the seam was built, and the gaps were listed rather than hidden — a document that silently
 * omits the endpoints it cannot describe reads as complete, so nobody closes the gap. They are all closed now,
 * and `formatGenerationSummary` still prints any `operationId statusCode` pair with no body schema on EVERY
 * generation run, so a REGRESSION is loud. `contract/__tests__/openapi.test.ts` pins the undescribed set at
 * `[]` in both directions.
 *
 * A response earned a schema only when a zod schema TRUE of what the server actually sends existed. Two kinds
 * of evidence backed that, and it is worth keeping the distinction because it says how much each is trusted:
 *
 *  - **Observed in production.** The recipes, photos, versions, ingredient, search and rating-read bodies are
 *    described by zod `@kitchensink/recipe-core` already owned AND that
 *    `@kitchensink/recipe-service-client` PARSES production responses with today. Were `recipeDetailSchema`
 *    wrong about a detail response, the shipped client would already be throwing on every read. The health
 *    probes joined them when `contractHash` was added to their payload for drift layer 3 — the moment a
 *    consumer is expected to read a field off `/health`, that body IS wire contract.
 *  - **Proven deliberately.** The COLLECTIONS and ACCOUNT bodies had no shared schema on either side, so the
 *    same evidence is obtained on purpose: suites drive the real services over stubbed DALs and parse their
 *    ACTUAL return values with the published schema
 *    (`src/collections/__tests__/collections.schema.test.ts`, `src/account/__tests__/account.schema.test.ts`),
 *    across the widest body, the empty body, and the all-nulls body. That is what makes these descriptions true
 *    rather than hopeful — which matters most for the account bodies, where the export is the widest
 *    personal-data egress surface the service has and erasure is irreversible.
 *
 * ── WHY ONLY THE `/api/v1/...` SPELLING IS PUBLISHED ──
 *
 * Every controller answers on BOTH `api/v1/...` and a deprecated bare `v1/...` alias (ADR-0011). The alias
 * exists for consumers configured outside this repo and for already-shipped mobile binaries; it is not
 * something a NEW integrator should be pointed at. Publishing both would double the document and advertise
 * the deprecated form as an equal choice, so only the canonical prefix is emitted and the alias is described
 * in prose.
 *
 * DESIGN PATTERN: declarative Specification object consumed by a Builder (`buildOpenApiDocument`). This
 * module is PURE — it exports data and one pure function, touches no filesystem, and boots no application.
 */
import { z } from 'zod';
import { buildOpenApiDocument, withResponseOnOperations } from '@kitchensink/contract-gen';
import { ACCOUNT_SUSPENDED_CODE } from '@kitchensink/clerk-verify';
import type {
    HttpMethod,
    OpenApiBuildResult,
    OpenApiOperation,
    OpenApiParameter,
    OpenApiResponse,
} from '@kitchensink/contract-gen';
import {
    ingredientSchema,
    paginatedResponseSchema,
    recipeDetailSchema,
    recipePhotoSchema,
    recipeSchema,
    recipeVersionSchema,
    INT4_CEILING,
    MAX_RECIPE_LIST_PAGE_SIZE,
    MAX_SEARCH_PAGE_SIZE,
} from '@kitchensink/recipe-core';

import {
    serviceFoodReferencesRequestSchema,
    serviceFoodReferencesResponseSchema,
    accountExportSchema,
    erasureRequestAcceptedResponseSchema,
    erasureRequestSchema,
    serviceErasureAcceptedResponseSchema,
} from '../src/account/account.schema.js';
import { testResetAcceptedResponseSchema, testResetJobResponseSchema } from '../src/account/testReset.schema.js';
import {
    addRecipeToCollectionRequestSchema,
    cloneCollectionRequestSchema,
    collectionListResponseSchema,
    collectionMemberRecipeSchema,
    collectionRecipeMembershipResponseSchema,
    collectionResponseSchema,
    collectionWithRecipesResponseSchema,
    createCollectionRequestSchema,
    pullDiffSchema,
    pullFromSourceRequestSchema,
    pullFromSourceResponseSchema,
    updateCollectionRequestSchema,
} from '../src/collections/collections.schema.js';
import { apiErrorSchema, recipeApiErrorSchema } from '../src/common/apiError.schema.js';
import { healthStatusSchema } from '../src/health/health.schema.js';
import {
    foodReferencesResponseSchema,
    addIngredientByFoodRequestSchema,
    createIngredientRequestSchema,
    rebindIngredientLineRequestSchema,
    addIngredientByFoodVariantRequestSchema,
    ingredientFoodNutritionEntrySchema,
    ingredientFoodNutritionRequestSchema,
    ingredientFoodNutritionResponseSchema,
    ingredientNameProposalsResponseSchema,
} from '../src/ingredients/ingredients.schema.js';
import {
    confirmPhotoRequestSchema,
    createPhotoUploadRequestSchema,
    photoUploadUrlResponseSchema,
    reorderPhotosRequestSchema,
} from '../src/photos/photos.schema.js';
import {
    publicRecipeAddressResponseSchema,
    publicRecipeNotAvailableSchema,
    publicRecipeRetiredResponseSchema,
} from '../src/publicRead/publicAddress.schema.js';
import { setRatingRequestSchema } from '../src/ratings/ratings.schema.js';
import {
    createRecipeRequestSchema,
    listRecipesQuerySchema,
    recipeNutritionRequestSchema,
    recipeNutritionResponseSchema,
    recipeNutritionStateSchema,
    privateSlotUsageSchema,
    setRecipeVisibilityRequestSchema,
    sourceCorrectionPreviewQuerySchema,
    sourceCorrectionPreviewSchema,
    sourceCorrectionRequestSchema,
    sourceHoldClearRequestSchema,
    sourceHoldClearResponseSchema,
    sourceCorrectionResponseSchema,
    updateRecipeRequestSchema,
    MAX_NUTRITION_RECIPE_IDS,
} from '../src/recipes/recipes.schema.js';
import {
    createParseJobRequestSchema,
    editParseJobLineRequestSchema,
    parseJobResponseSchema,
    parseProposalSchema,
    withdrawParseJobLinesRequestSchema,
} from '../src/recipes/parseJobs.schema.js';
import {
    RECIPE_SEARCH_SCOPES,
    RECIPE_SEARCH_SORT_BY,
    recipeSearchResponseSchema,
} from '../src/search/search.schema.js';
import { restoreVersionResponseSchema } from '../src/versions/versions.schema.js';

/**
 * The published component schemas, keyed by the name they appear under in `components.schemas`.
 *
 * Composed from `@kitchensink/recipe-core` and the service's authored `*.schema.ts`. Nothing is re-declared:
 * a component that is not backed by one of those two is absent from the document rather than invented here,
 * because a hand-written shape in this file would be a THIRD authority for a wire type.
 *
 * ⚠️ Exported (it was private) so `contract/__tests__/contract.test.ts` can probe the REAL zod BEHAVIOURALLY —
 * parsing a body with an unknown key and looking for zod's `unrecognized_keys` issue — rather than re-deriving
 * strictness from the same introspection the generator uses, which would make the assertion agree with the
 * generator by construction. Food's suite does the same, for the same reason.
 */
export const openApiComponents = {
    // ⚠️ THE ERROR CONTRACT IS NOW ONE SHAPE, KEYED ON A PUBLISHED CODE.
    //
    // `ErrorResponse` was `recipe-core`'s `recipeErrorSchema`, whose `code` is an ENUM of the fifteen
    // recipe-DOMAIN codes, so the document described a body most of this service's failures do not satisfy. A
    // previous revision replaced it with an honest four-member UNION (`NestHttpError`, `ValidationError`,
    // `ThrottleError`), which described reality but left it inconsistent. `ApiExceptionFilter` is now the sole
    // author of every error body, so those three members no longer exist on the wire and are GONE from here.
    //
    // Two components remain, and a consumer needs both: `ApiError` is the permissive envelope (any `code`, so a
    // deployed service may add codes ahead of a released mobile binary) and `RecipeApiError` is the typed
    // discriminated union a consumer narrows with SECOND. `ErrorResponse` is kept as an ALIAS of the envelope so
    // ~120 existing `$ref`s in this table keep resolving; new operations should name `ApiError`.
    ErrorResponse: apiErrorSchema,
    ApiError: apiErrorSchema,
    RecipeApiError: recipeApiErrorSchema,
    HealthStatus: healthStatusSchema,
    PublicRecipeRetired: publicRecipeRetiredResponseSchema,
    PublicRecipeAddress: publicRecipeAddressResponseSchema,
    PublicRecipeNotAvailable: publicRecipeNotAvailableSchema,
    Recipe: recipeSchema,
    RecipeDetail: recipeDetailSchema,
    PaginatedRecipes: paginatedResponseSchema(recipeSchema),
    // ⚠️ These two come from the SERVICE's authored `recipes.schema.ts`, not from `recipe-core`. They used to
    // be `recipe-core`'s `createRecipeInputSchema`/`updateRecipeInputSchema`, which were STRICTLY LOOSER than
    // what the service enforced — the document told integrators `title` had no maximum while the DTO rejected
    // at 201, and gave no upper bound at all for the five int4-backed numbers. `recipe-core`'s request zod has
    // been removed for that reason; see `src/recipes/recipes.schema.ts`.
    CreateRecipeRequest: createRecipeRequestSchema,
    UpdateRecipeRequest: updateRecipeRequestSchema,
    RecipeNutritionRequest: recipeNutritionRequestSchema,
    // Plan U9 — the async parse-job resource. The proposal is published as its OWN component: it is the
    // shape the review UI iterates, and R19's "no food id here, by construction" is easiest to see (and
    // diff) on a named type.
    FoodReferences: foodReferencesResponseSchema,
    ServiceFoodReferencesRequest: serviceFoodReferencesRequestSchema,
    ServiceFoodReferencesResponse: serviceFoodReferencesResponseSchema,
    CreateParseJobRequest: createParseJobRequestSchema,
    EditParseJobLineRequest: editParseJobLineRequestSchema,
    WithdrawParseJobLinesRequest: withdrawParseJobLinesRequestSchema,
    ParseJob: parseJobResponseSchema,
    ParseProposal: parseProposalSchema,
    // Published as its OWN component rather than inlined in the response, so an integrator's generated
    // client gets one named type for the three-state union and `oasdiff` reports a change to it once.
    RecipeNutritionState: recipeNutritionStateSchema,
    RecipeNutritionResponse: recipeNutritionResponseSchema,
    SetRecipeVisibilityRequest: setRecipeVisibilityRequestSchema,
    SourceCorrectionRequest: sourceCorrectionRequestSchema,
    SourceCorrectionResponse: sourceCorrectionResponseSchema,
    SourceCorrectionPreview: sourceCorrectionPreviewSchema,
    SourceHoldClearRequest: sourceHoldClearRequestSchema,
    SourceHoldClearResponse: sourceHoldClearResponseSchema,
    PrivateSlotUsage: privateSlotUsageSchema,
    RebindIngredientLineRequest: rebindIngredientLineRequestSchema,
    SetRatingRequest: setRatingRequestSchema,
    RecipePhoto: recipePhotoSchema,
    RecipePhotoList: z.array(recipePhotoSchema),
    CreatePhotoUploadRequest: createPhotoUploadRequestSchema,
    PhotoUploadUrlResponse: photoUploadUrlResponseSchema,
    ConfirmPhotoRequest: confirmPhotoRequestSchema,
    ReorderPhotosRequest: reorderPhotosRequestSchema,
    Ingredient: ingredientSchema,
    IngredientList: z.array(ingredientSchema),
    CreateIngredientRequest: createIngredientRequestSchema,
    AddIngredientByFoodRequest: addIngredientByFoodRequestSchema,
    AddIngredientByFoodVariantRequest: addIngredientByFoodVariantRequestSchema,
    IngredientFoodNutritionRequest: ingredientFoodNutritionRequestSchema,
    // Its own component, so a generated client gets one named type for the three-outcome union.
    IngredientFoodNutritionEntry: ingredientFoodNutritionEntrySchema,
    IngredientFoodNutritionResponse: ingredientFoodNutritionResponseSchema,
    IngredientNameProposalsResponse: ingredientNameProposalsResponseSchema,
    RecipeVersion: recipeVersionSchema,
    RecipeVersionList: z.array(recipeVersionSchema),
    RestoreVersionResponse: restoreVersionResponseSchema,
    RecipeSearchResponse: recipeSearchResponseSchema,
    Collection: collectionResponseSchema,
    PaginatedCollections: collectionListResponseSchema,
    // Declared as its OWN component (rather than left to inline inside `CollectionWithRecipes`) so an
    // integrator's generated client gets one named type for a collection member instead of an anonymous
    // shape, and so `oasdiff` reports a change to it once rather than at every use site.
    CollectionMemberRecipe: collectionMemberRecipeSchema,
    CollectionWithRecipes: collectionWithRecipesResponseSchema,
    CollectionRecipeMembership: collectionRecipeMembershipResponseSchema,
    CreateCollectionRequest: createCollectionRequestSchema,
    UpdateCollectionRequest: updateCollectionRequestSchema,
    AddRecipeToCollectionRequest: addRecipeToCollectionRequestSchema,
    CloneCollectionRequest: cloneCollectionRequestSchema,
    // ONE component for BOTH directions of the pull diff — it is the response of `previewPullFromSource` and
    // the `previewedDiff` a client echoes back on commit, and the drift check compares those two documents.
    PullDiff: pullDiffSchema,
    PullFromSourceRequest: pullFromSourceRequestSchema,
    PullFromSourceResponse: pullFromSourceResponseSchema,
    AccountExport: accountExportSchema,
    ErasureRequest: erasureRequestSchema,
    ErasureRequestAcceptedResponse: erasureRequestAcceptedResponseSchema,
    ServiceErasureAcceptedResponse: serviceErasureAcceptedResponseSchema,
    TestResetAcceptedResponse: testResetAcceptedResponseSchema,
    TestResetJobResponse: testResetJobResponseSchema,
} as const;

/** A component name, so a typo in a response is a `typecheck` failure rather than a missing `$ref`. */
type ComponentName = keyof typeof openApiComponents & string;

/** One operation, narrowed to this document's component names. */
type Operation = OpenApiOperation<ComponentName>;

/** The Clerk bearer scheme every non-public operation requires. */
const CLERK_BEARER = 'clerkSessionToken';

/** The signed machine-token scheme the internal erasure route requires instead. */
const SERVICE_TOKEN = 'serviceErasureToken';

/**
 * A `uuid`-shaped path parameter.
 *
 * @param name - The parameter name as it appears in the path template.
 * @param description - What the id identifies.
 * @returns The parameter declaration. Pure.
 */
function uuidPathParam(name: string, description: string): OpenApiParameter {
    return { name, in: 'path', required: true, description, schema: z.uuid() };
}

/**
 * The error responses that any authenticated operation can produce.
 *
 * Declared once and spread into each operation rather than repeated: these come from the GLOBAL
 * `AuthMiddleware` / `UserThrottlerGuard` / `ErasureLockGuard` / `ApiExceptionFilter`, so they are a property
 * of the service, not of any one handler. A per-operation copy would be ~30 chances to describe one behaviour
 * differently.
 *
 * ⚠️ EVERY ONE OF THESE IS NOW THE SAME COMPONENT, AND THAT IS THE WHOLE POINT OF THE CONVERGENCE. Before it,
 * this table had to guess which of four shapes each status carried, and an interim revision of this file got
 * exactly that wrong: it narrowed `400` to a validation-only component on the strength of the validation case
 * being the common one, when a `400` in fact has three producer classes (`nestjs-zod`'s pipe, six hand-thrown
 * `BadRequestException` sites, and three DOMAIN codes mapped to `400`). The document would have promised
 * `errors` on a body carrying `error` — the same lie it was removing. That bookkeeping no longer exists to get
 * wrong: the filter is the sole author, so every status carries the envelope.
 *
 * What a consumer does with it is the same at every status: parse `ApiError`, then narrow with `RecipeApiError`
 * to get the `code` and the `details` that code promises. The `code` is what separates outcomes the status
 * cannot — `IDENTITY_SYNC_PENDING` from `UNAUTHORIZED` (both `401`, opposite handling), and `PULL_DRIFT` from
 * `VERSION_CONFLICT` (both `409`).
 *
 * @returns The shared 4xx/5xx responses. Pure.
 */
function sharedErrorResponses(): Readonly<Record<string, OpenApiResponse<ComponentName>>> {
    return {
        '400': {
            description:
                'The request body, query or path was rejected. `code` says by what: `VALIDATION_FAILED` from ' +
                'the boundary parser (with `details.fields` naming each offending field, including a rejected ' +
                'unknown key), or a domain code such as `INVALID_VISIBILITY` / `UNKNOWN_INGREDIENT`. A write that would ' +
                'leave a published, public recipe holding a line bound to a food only its author can see is ' +
                '`PRIVATE_FOODS_ON_PUBLIC_RECIPE`, with every refused line in `details.lines` (`sortOrder`, `foodId`); ' +
                'make the food public or keep the recipe private (ADR-0029 section 4).',
            schema: 'ErrorResponse',
        },
        '401': {
            description: 'No, invalid, expired, or wrong-authorized-party bearer token.',
            schema: 'ErrorResponse',
        },
        '423': {
            description:
                'The caller has an in-flight account erasure, so writes are locked (HAZ-052). ' +
                '`code: ERASURE_IN_PROGRESS`.',
            schema: 'ErrorResponse',
        },
        '429': {
            description:
                'Per-user rate limit exceeded (`code: TOO_MANY_REQUESTS`). ⚠️ This body used to be a bare JSON ' +
                'STRING — the throttler exception passed through the filter unchanged — and is now the envelope.',
            schema: 'ErrorResponse',
            headers: {
                'Retry-After': { description: 'Seconds until the limit resets.', schema: z.number().int().positive() },
            },
        },
        '500': { description: 'Unexpected server error. The body never carries internals.', schema: 'ErrorResponse' },
    };
}

/** The `404` a recipe-scoped operation produces for a missing, tombstoned, or invisible recipe. */
const RECIPE_NOT_FOUND: OpenApiResponse<ComponentName> = {
    description: 'No such recipe, or it is not visible to the caller.',
    schema: 'ErrorResponse',
};

/**
 * The `403` a CONTAINED write answers (ADR-0040): a signed test principal attempted, on a stage that contains test
 * principals, a write whose effect would reach real users' data. Its own code, so a harness can tell "contained, as
 * designed" from a scope gate.
 */
const TEST_PRINCIPAL_CONTAINED =
    'A signed test principal attempted a write this stage contains (ADR-0040) — `code: TEST_PRINCIPAL_CONTAINED`.';

/** A `403` response documenting ONLY the containment refusal. */
const CONTAINED_403: OpenApiResponse<ComponentName> = {
    description: TEST_PRINCIPAL_CONTAINED,
    schema: 'ErrorResponse',
};

/** The `403` an owner-only operation produces for another owner's resource. */
const NOT_OWNER: OpenApiResponse<ComponentName> = {
    description: 'The caller does not own the resource.',
    schema: 'ErrorResponse',
};

/**
 * The `502` a route answers when it needed food-service and could not ask it. The route did nothing: no binding
 * was made, and a search did not answer "no match".
 */
const SOURCE_UNAVAILABLE: OpenApiResponse<ComponentName> = {
    description: 'The food service did not answer, so nothing was done (`code: SOURCE_UNAVAILABLE`).',
    schema: 'ErrorResponse',
};

/** The two path parts of a public lookup. Both are read as plain text, so neither refuses a malformed value. */
const PUBLIC_LOOKUP_PARAMETERS: OpenApiParameter[] = [
    { name: 'locale', in: 'path', required: true, description: 'A route locale, as in `en-US`.', schema: z.string() },
    { name: 'id', in: 'path', required: true, description: 'A recipe id.', schema: z.string() },
];

/** The paths, canonical `/api/v1` spelling only. */
const paths: Readonly<Record<string, Partial<Record<HttpMethod, Operation>>>> = {
    '/health': {
        get: {
            operationId: 'getHealth',
            summary: 'Liveness probe.',
            description:
                'Deliberately PUBLIC — the ALB target group calls it with no credential, and a consumer checking for contract skew must be able to ask before it holds one. `contractHash` is that skew signal (§15.2.5).',
            security: [],
            responses: {
                '200': { description: 'The service is running.', schema: 'HealthStatus' },
            },
        },
    },
    '/health/ready': {
        get: {
            operationId: 'getReadiness',
            summary: 'Readiness probe (checks the database connection).',
            description: 'Deliberately PUBLIC.',
            security: [],
            responses: {
                '200': { description: 'The database answered; the service is ready.', schema: 'HealthStatus' },
                '503': {
                    description:
                        'The database did not answer within the probe timeout (`code: NOT_READY`). ⚠️ This body ' +
                        'used to be `{ status: "unavailable", service: "recipe" }` (the retired ' +
                        '`HealthUnavailable` component); it is now the standard envelope, like every other ' +
                        'failure. Nothing consumed the old body — every probe reads the status.',
                    schema: 'ErrorResponse',
                },
            },
        },
    },
    '/api/v1/public/{locale}/recipes/{id}/retired': {
        get: {
            operationId: 'getPublicRecipeRetired',
            summary: 'Whether a public recipe id ended.',
            description: 'Deliberately PUBLIC. Only this spelling: there is no `/v1` alias.',
            security: [],
            parameters: PUBLIC_LOOKUP_PARAMETERS,
            responses: {
                '200': { description: 'Whether the id ended.', schema: 'PublicRecipeRetired' },
                '429': { description: 'Request limit exceeded.', schema: 'ErrorResponse' },
                '500': { description: 'Unexpected server error.', schema: 'ErrorResponse' },
            },
        },
    },
    '/api/v1/public/{locale}/recipes/{id}/address': {
        get: {
            operationId: 'getPublicRecipeAddress',
            summary: 'The public id of an open recipe, asked by its row id or its current public id.',
            description: 'Deliberately PUBLIC. Only this spelling: there is no `/v1` alias.',
            security: [],
            parameters: PUBLIC_LOOKUP_PARAMETERS,
            responses: {
                '200': { description: 'The public id of the open recipe.', schema: 'PublicRecipeAddress' },
                '404': { description: 'Not available.', schema: 'PublicRecipeNotAvailable' },
                '429': { description: 'Request limit exceeded.', schema: 'ErrorResponse' },
                '500': { description: 'Unexpected server error.', schema: 'ErrorResponse' },
            },
        },
    },
    '/api/v1/recipes': {
        post: {
            operationId: 'createRecipe',
            summary: 'Create a recipe owned by the caller.',
            requestBody: { description: 'The recipe to create.', required: true, schema: 'CreateRecipeRequest' },
            responses: {
                '201': { description: 'The created recipe.', schema: 'RecipeDetail' },
                '403': {
                    description: `A free cook with no private slot left created a PUBLISHED \`private\` recipe (\`code: PRIVATE_SLOTS_FULL\`, \`details.used\` and \`details.limit\`); a private draft takes no slot. Or: ${TEST_PRINCIPAL_CONTAINED}`,
                    schema: 'ErrorResponse',
                },
                ...sharedErrorResponses(),
            },
        },
        get: {
            operationId: 'listRecipes',
            summary: "List the caller's recipes, newest-updated first by default.",
            // Taken from the AUTHORED query schema rather than restated: these three were hand-written zod
            // here, which is a second representation of the same three rules, and the published defaults come
            // free from the schema that actually applies them.
            parameters: [
                {
                    name: 'page',
                    in: 'query',
                    description: '1-based page number.',
                    schema: listRecipesQuerySchema.shape.page,
                },
                {
                    name: 'pageSize',
                    in: 'query',
                    description: `Page size, 1..${MAX_RECIPE_LIST_PAGE_SIZE}.`,
                    schema: listRecipesQuerySchema.shape.pageSize,
                },
                {
                    name: 'sortBy',
                    in: 'query',
                    description: 'Sort key.',
                    schema: listRecipesQuerySchema.shape.sortBy,
                },
            ],
            responses: {
                '200': { description: 'A page of the caller’s recipes.', schema: 'PaginatedRecipes' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/private-slots': {
        get: {
            operationId: 'getPrivateSlots',
            summary: 'The caller’s private-slot standing (ADR-0073).',
            description:
                'A free cook holds up to a limit of private recipes (every private, PUBLISHED, undeleted recipe they own, any label; a draft holds no slot); Premium has none. `limited` carries the live count and the limit the SERVER states (`used` can exceed `limit` for a cook who lost Premium and keeps every private recipe); `unlimited` carries neither. A DISPLAY read, counted without the per-user lock: it may be a moment stale, and a private write is never withheld on it. Scoped entirely by the verified token.',
            responses: {
                '200': { description: 'The caller’s private-slot standing.', schema: 'PrivateSlotUsage' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/nutrition-batch': {
        post: {
            operationId: 'getRecipeNutritionBatch',
            summary: 'Per-serving nutrition for many recipes at once (the deferred calorie lookup).',
            description: [
                `Answers up to ${MAX_NUTRITION_RECIPE_IDS} recipes in one call so a card grid renders immediately`,
                'and fills its figures in afterwards. ⛔ A recipe the caller may NOT read is OMITTED from the map —',
                'absence is the authorization signal, so a missing key means “not for you”, never an error and never',
                '“no data”. Each present entry is a two-member discriminated union: `known` ALWAYS carries a number',
                '(a `0` there is a real measured zero, which water genuinely has) plus a `freshness` saying whether',
                'the underlying food data is current or was served from cache during an outage; `unaccounted`',
                'carries a `reason` and NO figure at all, so an outage can never be rendered as zero calories.',
                'There is deliberately no `pending` member — a state a server can emit is a spinner a server can pin',
                'forever.',
                '',
                '⚠️ POST for a READ, unlike the food service’s cacheable `GET /api/v1/foods/nutrition`: this response',
                'varies by caller by construction, so it must never be cached at a URL-keyed edge — and at the id cap',
                'the query string would exceed CloudFront’s URL limit anyway.',
            ].join(' '),
            requestBody: {
                description: 'The recipes to report on.',
                required: true,
                schema: 'RecipeNutritionRequest',
            },
            responses: {
                '200': {
                    description:
                        'The nutrition state per READABLE recipe. Unreadable and unknown ids are absent from `nutrition`.',
                    schema: 'RecipeNutritionResponse',
                },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}': {
        get: {
            operationId: 'getRecipeById',
            summary: 'Read one recipe (the owner’s, or any public recipe).',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            responses: {
                '200': { description: 'The recipe, with photos and nutrition.', schema: 'RecipeDetail' },
                '404': RECIPE_NOT_FOUND,
                '410': { description: 'The recipe was erased (tombstoned).', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
        patch: {
            operationId: 'updateRecipe',
            summary: 'Update the caller’s recipe (optimistic concurrency on `currentVersion`).',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            requestBody: { description: 'The fields to change.', required: true, schema: 'UpdateRecipeRequest' },
            responses: {
                '200': { description: 'The updated recipe.', schema: 'RecipeDetail' },
                '403': {
                    description: `The caller does not own the recipe; or a free cook with no private slot left PUBLISHED a private draft (\`code: PRIVATE_SLOTS_FULL\`, \`details.used\` and \`details.limit\`; saving a private draft takes no slot).`,
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                '409': {
                    description: 'Version conflict — the recipe changed since the caller read it.',
                    schema: 'ErrorResponse',
                },
                ...sharedErrorResponses(),
            },
        },
        delete: {
            operationId: 'deleteRecipe',
            summary: 'Soft-delete the caller’s recipe.',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            responses: {
                '204': { description: 'Deleted.' },
                '403': NOT_OWNER,
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}/clone': {
        post: {
            operationId: 'cloneRecipe',
            summary: 'Clone a visible recipe into the caller’s collection.',
            parameters: [uuidPathParam('id', 'The recipe to clone.')],
            responses: {
                '201': { description: 'The caller’s new clone.', schema: 'RecipeDetail' },
                '403': {
                    description: `A contained test principal tried to clone a recipe it does not own (ADR-0040). A clone is always a DRAFT and takes no private slot, so this route never answers \`PRIVATE_SLOTS_FULL\`: ${TEST_PRINCIPAL_CONTAINED}`,
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}/ingredients/{position}/rebind': {
        post: {
            operationId: 'rebindRecipeIngredientLine',
            summary: 'Move one line of the caller’s recipe to another food (plan 002 U5).',
            description:
                'The line keeps its amount, unit, displayText, note, preparation and section, and the recipe gets a new version. A target that is already the line’s food changes nothing.',
            parameters: [
                uuidPathParam('id', 'The recipe id.'),
                {
                    name: 'position',
                    in: 'path',
                    required: true,
                    description: 'The line’s 0-based position in author order.',
                    schema: z.number().int().min(0),
                },
            ],
            requestBody: {
                description: 'The version the caller edited, and the food or name to move the line to.',
                required: true,
                schema: 'RebindIngredientLineRequest',
            },
            responses: {
                '200': { description: 'The recipe after the rebind.', schema: 'RecipeDetail' },
                '403': NOT_OWNER,
                '404': RECIPE_NOT_FOUND,
                '409': {
                    description: 'Version conflict — the recipe changed since the caller read it.',
                    schema: 'ErrorResponse',
                },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}/visibility': {
        patch: {
            operationId: 'setRecipeVisibility',
            summary: 'Set the caller’s recipe visibility (`public` | `private`).',
            description:
                'The schema bounds the literal only — whether the requested transition is ALLOWED is the C-004 policy evaluator’s answer (`403`), gated on the recipe’s `(sourceType, isPremium, hasSubstantiveEdit)`, not a validation `400`.',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            requestBody: {
                description: 'The requested visibility.',
                required: true,
                schema: 'SetRecipeVisibilityRequest',
            },
            responses: {
                '200': { description: 'The updated recipe.', schema: 'RecipeDetail' },
                '403': {
                    description: `The caller does not own the recipe; or a free cook with no private slot left set a PUBLISHED recipe to \`private\` (\`code: PRIVATE_SLOTS_FULL\`, \`details.used\` and \`details.limit\`; a draft takes no slot); or: ${TEST_PRINCIPAL_CONTAINED}`,
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}/source-correction': {
        get: {
            operationId: 'previewRecipeSourceCorrection',
            summary: 'Staff: read what a source correction would change (ADR-0100 runbook preview).',
            description:
                'Requires the staff grant `recipes:source:correct`. Read-only and uncached: it answers the recipe’s title, owner, current source answer and visibility so staff can check them against the owner’s confirmation before they apply. A missing recipe and a recipe of another owner answer the same `404`.',
            parameters: [
                uuidPathParam('id', 'The recipe id.'),
                {
                    name: 'ownerAccountId',
                    in: 'query',
                    required: true,
                    description: 'The owner staff confirmed with the cook.',
                    schema: sourceCorrectionPreviewQuerySchema.shape.ownerAccountId,
                },
            ],
            responses: {
                '200': { description: 'The recipe as it stands.', schema: 'SourceCorrectionPreview' },
                '403': {
                    description: 'The caller does not hold the staff grant (`details.requiredScope`).',
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
        post: {
            operationId: 'correctRecipeSource',
            summary: 'Staff: correct the confirmed source answer of a recipe (ADR-0100).',
            description:
                'Requires the staff grant `recipes:source:correct`. The recipe becomes `private` and is held off Public when the new answer is `authored` or `fromPerson`, or the old answer was a paid site; the owner’s clones of it become private and held. Stating the answer the recipe already holds answers `unchanged` and writes nothing. A missing recipe and a recipe of another owner answer the same `404`.',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            requestBody: {
                description: 'The owner staff confirmed, the answer, the ground and the reason.',
                required: true,
                schema: 'SourceCorrectionRequest',
            },
            responses: {
                '200': { description: 'The correction result.', schema: 'SourceCorrectionResponse' },
                '403': {
                    description: 'The caller does not hold the staff grant (`details.requiredScope`).',
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}/source-correction/hold-clear': {
        post: {
            operationId: 'clearRecipeSourceHold',
            summary: 'Staff: clear the correction hold of a recipe (ADR-0106).',
            description:
                'Requires the staff grant `recipes:source:correct`. Clears the hold of the recipe and of the owner’s clones the same correction held, each with one audit record; it never makes a recipe public, and the read rule still hides a recipe another term holds. `correctionId` is the `latestCorrectionId` the preview showed (`null` when it showed none). A recipe that is not held answers `409 HOLD_CLEAR_CONFLICT` with `details.reason` `HOLD_NOT_SET`; a stale `correctionId`, `CORRECTION_NOT_LATEST`; a lock deadlock, `LOCK_CONFLICT`. A missing recipe and a recipe of another owner answer the same `404`.',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            requestBody: {
                description: 'The owner staff confirmed, the correction staff saw, and the reason.',
                required: true,
                schema: 'SourceHoldClearRequest',
            },
            responses: {
                '200': { description: 'The number of holds cleared.', schema: 'SourceHoldClearResponse' },
                '403': {
                    description: 'The caller does not hold the staff grant (`details.requiredScope`).',
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                '409': {
                    description:
                        '`HOLD_CLEAR_CONFLICT`: `details.reason` is `HOLD_NOT_SET`, `CORRECTION_NOT_LATEST` or `LOCK_CONFLICT`.',
                    schema: 'ErrorResponse',
                },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{id}/rating': {
        put: {
            operationId: 'setRecipeRating',
            summary: 'Set the caller’s rating on someone else’s recipe (idempotent upsert).',
            description:
                'The rater is always the bearer token’s subject. The body is strict: a `userId` is rejected ' +
                'with a 400, not stripped.',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            requestBody: { description: 'Whole stars, 1..5.', required: true, schema: 'SetRatingRequest' },
            responses: {
                '200': { description: 'The recipe with refreshed rating aggregates.', schema: 'RecipeDetail' },
                '403': {
                    description: `A caller may not rate their own recipe, or: ${TEST_PRINCIPAL_CONTAINED}`,
                    schema: 'ErrorResponse',
                },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
        delete: {
            operationId: 'deleteRecipeRating',
            summary: 'Remove the caller’s rating (idempotent).',
            parameters: [uuidPathParam('id', 'The recipe id.')],
            responses: { '204': { description: 'Removed.' }, '404': RECIPE_NOT_FOUND, ...sharedErrorResponses() },
        },
    },
    '/api/v1/recipes/{recipeId}/photos': {
        get: {
            operationId: 'listRecipePhotos',
            summary: 'List a recipe’s photos in display order.',
            parameters: [uuidPathParam('recipeId', 'The recipe id.')],
            responses: {
                '200': { description: 'The recipe’s photos.', schema: 'RecipePhotoList' },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/photos/upload-url': {
        post: {
            operationId: 'createPhotoUploadUrl',
            summary: 'Presign a direct-to-S3 upload for a new photo.',
            description:
                'Returns `200`, not `201`: nothing is created here — the row is created at `confirm`. A content type outside the jpeg/png/webp allowlist is a `415`, and a declared size above 5 MB a `413`; neither is a `400`.',
            parameters: [uuidPathParam('recipeId', 'The recipe id.')],
            requestBody: {
                description: 'The file the client intends to upload.',
                required: true,
                schema: 'CreatePhotoUploadRequest',
            },
            responses: {
                '200': { description: 'A presigned upload target.', schema: 'PhotoUploadUrlResponse' },
                '403': NOT_OWNER,
                '404': RECIPE_NOT_FOUND,
                '413': { description: 'The declared size exceeds the 5 MB cap.', schema: 'ErrorResponse' },
                '415': { description: 'The content type is not jpeg, png, or webp.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/photos/confirm': {
        post: {
            operationId: 'confirmPhotoUpload',
            summary: 'Validate the uploaded object by magic bytes and persist the photo.',
            parameters: [uuidPathParam('recipeId', 'The recipe id.')],
            requestBody: { description: 'The object key to confirm.', required: true, schema: 'ConfirmPhotoRequest' },
            responses: {
                '201': { description: 'The persisted photo.', schema: 'RecipePhoto' },
                '403': NOT_OWNER,
                '404': RECIPE_NOT_FOUND,
                '409': {
                    description: 'The recipe already has the maximum of 10 photos, or the saved photo has no copy.',
                    schema: 'ErrorResponse',
                },
                '413': { description: 'The stored object exceeds the 5 MB cap.', schema: 'ErrorResponse' },
                '422': {
                    description: 'The stored bytes are not a servable jpeg, png, or webp.',
                    schema: 'ErrorResponse',
                },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/photos/reorder': {
        patch: {
            operationId: 'reorderRecipePhotos',
            summary: 'Set the recipe’s photo display order.',
            parameters: [uuidPathParam('recipeId', 'The recipe id.')],
            requestBody: {
                description: 'Photo ids in the desired order.',
                required: true,
                schema: 'ReorderPhotosRequest',
            },
            responses: {
                '200': { description: 'The photos in their new order.', schema: 'RecipePhotoList' },
                '403': NOT_OWNER,
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/photos/{photoId}': {
        delete: {
            operationId: 'deleteRecipePhoto',
            summary: 'Remove a photo from the recipe (and invalidate its CDN paths).',
            parameters: [uuidPathParam('recipeId', 'The recipe id.'), uuidPathParam('photoId', 'The photo id.')],
            responses: {
                '204': { description: 'Removed.' },
                '403': NOT_OWNER,
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/versions': {
        get: {
            operationId: 'listRecipeVersions',
            summary: 'List a recipe’s version history, newest first.',
            parameters: [uuidPathParam('recipeId', 'The recipe id.')],
            responses: {
                '200': { description: 'The version history.', schema: 'RecipeVersionList' },
                '404': RECIPE_NOT_FOUND,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/versions/{versionNumber}': {
        get: {
            operationId: 'getRecipeVersion',
            summary: 'Read one archived version.',
            parameters: [
                uuidPathParam('recipeId', 'The recipe id.'),
                {
                    name: 'versionNumber',
                    in: 'path',
                    required: true,
                    description: 'The 1-based version number.',
                    schema: z.number().int().positive(),
                },
            ],
            responses: {
                '200': { description: 'The archived version.', schema: 'RecipeVersion' },
                '404': { description: 'No such recipe or version.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipes/{recipeId}/versions/{versionNumber}/restore': {
        post: {
            operationId: 'restoreRecipeVersion',
            summary: 'Restore an archived version onto the live recipe.',
            parameters: [
                uuidPathParam('recipeId', 'The recipe id.'),
                {
                    name: 'versionNumber',
                    in: 'path',
                    required: true,
                    description: 'The version to restore.',
                    schema: z.number().int().positive(),
                },
            ],
            responses: {
                '200': {
                    description: 'The restored recipe and the version it created.',
                    schema: 'RestoreVersionResponse',
                },
                '403': NOT_OWNER,
                '404': { description: 'No such recipe or version.', schema: 'ErrorResponse' },
                '409': {
                    description:
                        'The version archive is still pending (`code: ARCHIVE_PENDING`), or a line has neither a ' +
                        'binding that still exists nor a saved name to re-resolve (`code: VERSION_LINE_UNRESTORABLE`, ' +
                        '`details.positions` naming the snapshot lines). Nothing was written.',
                    schema: 'ErrorResponse',
                },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    // ── Parse jobs (plan U9, origin D9/R13) — the async paste-to-parse resource ─────────────────
    '/api/v1/recipe-parse-jobs': {
        post: {
            operationId: 'createParseJob',
            summary: 'Accept a pasted ingredient block; parsing continues asynchronously (poll the job).',
            requestBody: { description: 'The pasted text.', required: true, schema: 'CreateParseJobRequest' },
            responses: {
                '202': { description: 'The accepted job, every line pending.', schema: 'ParseJob' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipe-parse-jobs/{id}': {
        get: {
            operationId: 'getParseJob',
            summary: "Poll the caller's parse job. A stranger's poll answers 404, never 403.",
            parameters: [uuidPathParam('id', 'The job id.')],
            responses: {
                '200': { description: 'The job with per-line statuses and proposals.', schema: 'ParseJob' },
                '404': { description: 'No such job owned by the caller.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipe-parse-jobs/{id}/retry': {
        post: {
            operationId: 'retryParseJob',
            summary: 'Re-drive exactly the failed_retryable lines of the job.',
            parameters: [uuidPathParam('id', 'The job id.')],
            responses: {
                '202': { description: 'The job, retryable lines pending again.', schema: 'ParseJob' },
                '404': { description: 'No such job owned by the caller.', schema: 'ErrorResponse' },
                '409': { description: 'The job expired; create a new one.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipe-parse-jobs/{id}/matches': {
        post: {
            operationId: 'proposeParseJobMatches',
            summary: 'Match the parsed lines’ foods to catalog foods, as proposals the cook confirms.',
            description:
                'Idempotent: a line already matched for its current text is not matched or reviewed again. Runs the ' +
                'match as the caller and asks the review gate about each proposal; the review continues ' +
                'asynchronously, so a proposal reads "checking" until its verdict lands. A proposal binds nothing.',
            parameters: [uuidPathParam('id', 'The job id.')],
            responses: {
                '202': { description: 'The job, with any new proposals.', schema: 'ParseJob' },
                '404': { description: 'No such job owned by the caller.', schema: 'ErrorResponse' },
                '409': { description: 'The job expired; create a new one.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipe-parse-jobs/{id}/withdraw-lines': {
        post: {
            operationId: 'withdrawParseJobLines',
            summary: 'Keep these lines as written: take them out of the parse so no engine is asked for them.',
            description:
                'Idempotent. Only pending and failed_retryable lines are withdrawn; a landed, already-withdrawn or ' +
                'out-of-range index is ignored. A delivery that claimed a line before this call may still finish its ' +
                'in-flight work, but its answer is discarded.',
            parameters: [uuidPathParam('id', 'The job id.')],
            requestBody: {
                description: 'The line indexes to withdraw.',
                required: true,
                schema: 'WithdrawParseJobLinesRequest',
            },
            responses: {
                '200': { description: 'The job, withdrawn lines marked withdrawn.', schema: 'ParseJob' },
                '404': { description: 'No such job owned by the caller.', schema: 'ErrorResponse' },
                '409': { description: 'The job expired; create a new one.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/recipe-parse-jobs/{id}/lines/{lineIndex}': {
        patch: {
            operationId: 'editParseJobLine',
            summary: "Replace one line's text; the stored digest moves with it and the new phrase re-parses.",
            parameters: [
                uuidPathParam('id', 'The job id.'),
                {
                    name: 'lineIndex',
                    in: 'path',
                    required: true,
                    description: "The line's position within the job.",
                    schema: z.number().int().min(0),
                },
            ],
            requestBody: { description: 'The replacement line.', required: true, schema: 'EditParseJobLineRequest' },
            responses: {
                '202': { description: 'The job, the edited line pending again.', schema: 'ParseJob' },
                '404': { description: 'No such job or line owned by the caller.', schema: 'ErrorResponse' },
                '409': { description: 'The job expired; create a new one.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/search/recipes': {
        get: {
            operationId: 'searchRecipes',
            summary: 'Full-text and facet search over visible recipes.',
            description:
                'Array filters accept either repeated params (`?tags=a&tags=b`) or one comma-separated value (`?tags=a,b`).',
            // ⚠️ EVERY BOUND AND EVERY ENUM MEMBER BELOW IS COMPOSED, NEVER RETYPED — and that is a repair, not
            // a tidy-up. These entries used to hand-inline `2_147_483_647` three times, hand-copy the five
            // `sortBy` members, and — the one that actually mattered — declare `pageSize` as `min(1)` with NO
            // maximum while the runtime rejected above 50. The published contract was LOOSER than the service on
            // a bound the response envelope's honesty depends on (see `recipeSearchQuerySchema`), and nothing
            // could see it because the ratchet in `__tests__/openapi.test.ts` was response-only.
            //
            // ⚠️ These describe the WIRE FORM a caller sends, which is deliberately NOT `recipeSearchQuerySchema`
            // itself: the parse accepts a list filter as EITHER repeated params or one CSV value, so its input
            // type is a union that no `in: query` parameter can express. What must not diverge is the bounds and
            // the vocabulary, and `__tests__/openapi.test.ts` now asserts field-name and bound parity against the
            // authored schema in both directions.
            parameters: [
                { name: 'query', in: 'query', description: 'Free-text query.', schema: z.string().min(1) },
                { name: 'cuisine', in: 'query', description: 'Exact cuisine filter.', schema: z.string().min(1) },
                {
                    name: 'dietaryFlags',
                    in: 'query',
                    description: 'Dietary-flag filter.',
                    schema: z.array(z.string().min(1)),
                },
                { name: 'tags', in: 'query', description: 'Tag filter.', schema: z.array(z.string().min(1)) },
                {
                    name: 'foodIds',
                    in: 'query',
                    description: 'Food filter, by root food id. A private food matches only for its author.',
                    schema: z.array(z.string().min(1)),
                },
                {
                    name: 'maxPrepTime',
                    in: 'query',
                    // Capped at the int4 ceiling: the filter becomes `WHERE <int4 column> <= $1`, and an
                    // out-of-range parameter is a `22003` (a 500) rather than the 400 it should be.
                    description: 'Maximum prep minutes.',
                    schema: z.number().int().min(0).max(INT4_CEILING),
                },
                {
                    name: 'maxCookTime',
                    in: 'query',
                    description: 'Maximum cook minutes.',
                    schema: z.number().int().min(0).max(INT4_CEILING),
                },
                {
                    name: 'maxTotalTime',
                    in: 'query',
                    description: 'Maximum total minutes.',
                    schema: z.number().int().min(0).max(INT4_CEILING),
                },
                { name: 'page', in: 'query', description: '1-based page number.', schema: z.number().int().min(1) },
                {
                    name: 'pageSize',
                    in: 'query',
                    description: 'Page size.',
                    schema: z.number().int().min(1).max(MAX_SEARCH_PAGE_SIZE),
                },
                {
                    name: 'sortBy',
                    in: 'query',
                    description: 'Sort key.',
                    schema: z.enum(RECIPE_SEARCH_SORT_BY),
                },
                {
                    name: 'scope',
                    in: 'query',
                    description:
                        "Narrow to `community`: other cooks' public, published recipes (the caller's own are excluded). Absent keeps the default visibility.",
                    schema: z.enum(RECIPE_SEARCH_SCOPES),
                },
            ],
            responses: {
                '200': { description: 'A ranked page of hits plus facet counts.', schema: 'RecipeSearchResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/search': {
        get: {
            operationId: 'searchIngredients',
            summary: 'Search food’s catalog for the foods that already have a binding the caller may see.',
            description:
                'Every result is a food hit crossed with the bindings, named from food, and carries its `foodId` ' +
                '(the recipe filter keys on it). A private food appears for its author only.',
            parameters: [
                { name: 'q', in: 'query', required: true, description: 'The search term.', schema: z.string().min(1) },
                { name: 'limit', in: 'query', description: 'Maximum results.', schema: z.number().int().positive() },
            ],
            responses: {
                '200': { description: 'The bound foods, in food’s rank order.', schema: 'IngredientList' },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/food-references/{foodId}': {
        get: {
            operationId: 'getFoodReferences',
            summary: "How many live recipes reference this food, plus the caller's own referencing recipe ids.",
            parameters: [
                {
                    name: 'foodId',
                    in: 'path',
                    required: true,
                    description: 'The opaque food id.',
                    schema: z.string(),
                },
            ],
            responses: {
                '200': {
                    description: "The count across all users; ids are the caller's own recipes only.",
                    schema: 'FoodReferences',
                },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients': {
        post: {
            operationId: 'createIngredient',
            summary: 'Create a user-entered ingredient.',
            requestBody: { description: 'The ingredient name.', required: true, schema: 'CreateIngredientRequest' },
            responses: {
                '201': { description: 'The created ingredient.', schema: 'Ingredient' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/by-name': {
        post: {
            operationId: 'addIngredientByName',
            summary: 'Admit an ingredient by name, resolving it against the food catalog asynchronously.',
            description:
                'Returns `202`, not `201`: the row is created synchronously but nutrition resolution is not, so the caller polls `GET …/{id}/status`.',
            requestBody: { description: 'The ingredient name.', required: true, schema: 'CreateIngredientRequest' },
            responses: {
                '202': { description: 'Accepted; resolution continues in the background.', schema: 'Ingredient' },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/by-name/proposals': {
        get: {
            operationId: 'getIngredientNameProposals',
            summary: 'The foods the add-by-name field suggests for a typed name. Nothing is bound.',
            description: [
                'What the settled sources remember for the phrase: the cook’s own earlier correction, a staff ruling,',
                'two cooks agreeing, and a memo another cook’s save taught. Each is a PROPOSAL, strongest source first.',
                'The cook binds one by picking it, through `by-food` or `by-food-variant`. Nothing is preselected.',
                'Always `200`: a food food will not show to the caller, or a source that could not be read, is absent',
                'from the list and nothing says why, so another cook’s private food is never revealed.',
                '`source` is an open key, so a new kind of source can ship without breaking an installed client.',
            ].join(' '),
            parameters: [
                {
                    name: 'name',
                    in: 'query',
                    required: true,
                    description: 'The name the cook typed. Trimmed; at most 120 characters.',
                    schema: z.string().min(1).max(120),
                },
            ],
            responses: {
                '200': { description: 'The phrase and the proposals.', schema: 'IngredientNameProposalsResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/by-food': {
        post: {
            operationId: 'addIngredientByFood',
            summary: 'Admit a food-catalog golden record as a local ingredient row.',
            requestBody: {
                description: 'The opaque food id of the food the cook picked from food’s search.',
                required: true,
                schema: 'AddIngredientByFoodRequest',
            },
            responses: {
                '200': { description: 'The admitted ingredient.', schema: 'Ingredient' },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/by-food-variant': {
        post: {
            operationId: 'addIngredientByFoodVariant',
            summary: 'Bind a variant of a root food the cook picked, as a local ingredient row.',
            description:
                'Curated U9. The variant is checked with the food service as the caller, and the binding lands on ' +
                'what the food service says the variant now is (its forward’s live end). The answer’s `foodId` is ' +
                'the variant’s live root and its `variant` carries the parts.',
            requestBody: {
                description: 'The opaque variant id from the root’s `variants` list.',
                required: true,
                schema: 'AddIngredientByFoodVariantRequest',
            },
            responses: {
                '200': { description: 'The bound ingredient.', schema: 'Ingredient' },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/food-nutrition': {
        post: {
            operationId: 'getIngredientFoodNutrition',
            summary: 'Per-100 g nutrition for a batch of food refs, bound to a recipe or not.',
            description: [
                'Each distinct ref answers once, in order of first appearance. `found` carries food’s figures, its',
                'portions and a `freshness`; a number food does not report stays missing, never 0. `absent` means',
                'food answered with nothing the caller may read, and `unavailable` means food could not be asked.',
                '⛔ Another user’s private food answers exactly as an unknown id does in the same read. A variant',
                'answers from the food service’s own numbers for it, exactly as a root does.',
                '',
                '⚠️ POST for a READ: the answer varies by caller, so it must never be cached at a URL-keyed edge.',
            ].join(' '),
            requestBody: {
                description: 'The food refs to report on.',
                required: true,
                schema: 'IngredientFoodNutritionRequest',
            },
            responses: {
                '200': { description: 'One entry per distinct ref.', schema: 'IngredientFoodNutritionResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/ingredients/{id}/status': {
        get: {
            operationId: 'getIngredientStatus',
            summary: 'Read an ingredient’s food-resolution status.',
            parameters: [uuidPathParam('id', 'The ingredient id.')],
            responses: {
                '200': { description: 'The ingredient.', schema: 'Ingredient' },
                '404': { description: 'No such ingredient.', schema: 'ErrorResponse' },
                '502': SOURCE_UNAVAILABLE,
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections': {
        post: {
            operationId: 'createCollection',
            summary: 'Create a collection owned by the caller.',
            description:
                'Visibility defaults to `private` for a premium cook (FR-010) and to `public` for a free-tier cook, who may not hold a private collection: asking for `private` answers `400 INVALID_VISIBILITY` with `details.requiredEntitlement: "premium"`. `ownerId` is not an accepted field — ownership comes from the verified token, and the body is strict, so an `ownerId` is rejected with a 400 rather than stripped.',
            requestBody: {
                description: 'The collection to create.',
                required: true,
                schema: 'CreateCollectionRequest',
            },
            responses: {
                '201': { description: 'The created collection.', schema: 'Collection' },
                '403': CONTAINED_403,
                '409': { description: 'The caller is at the 50-collection cap.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
        get: {
            operationId: 'listCollections',
            summary: 'List the caller’s collections.',
            description:
                'Newest first. `recipeCount` is OMITTED on this list projection (it is present on the single-collection read) — counting members per row would be an N+1.',
            parameters: [
                { name: 'page', in: 'query', description: '1-based page number.', schema: z.number().int().min(1) },
                {
                    name: 'pageSize',
                    in: 'query',
                    description: 'Page size, 1..100.',
                    schema: z.number().int().min(1).max(100),
                },
            ],
            responses: {
                '200': { description: 'A page of collections.', schema: 'PaginatedCollections' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections/{id}': {
        get: {
            operationId: 'getCollectionById',
            summary: 'Read a collection with its member recipes.',
            description:
                '`recipes` is ALWAYS present — an empty array means “no members you can see”, which is a real state. Members are filtered to those the caller may view, so a member that has since gone private simply disappears. `coverPhotoUrl` is never populated on this embed.',
            parameters: [uuidPathParam('id', 'The collection id.')],
            responses: {
                '200': { description: 'The collection and its members.', schema: 'CollectionWithRecipes' },
                '404': { description: 'No such collection.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
        patch: {
            operationId: 'updateCollection',
            summary: 'Update a collection (at least one field required).',
            description:
                'AT LEAST ONE FIELD IS REQUIRED, and that rule is NOT expressible in this document: it is a zod `.refine()`, which JSON Schema cannot represent, so an empty object validates here and is answered `400` by the service. Stated rather than dropped — dropping the rule would turn a client bug into a silent success.',
            parameters: [uuidPathParam('id', 'The collection id.')],
            requestBody: { description: 'The fields to change.', required: true, schema: 'UpdateCollectionRequest' },
            responses: {
                '200': { description: 'The updated collection.', schema: 'Collection' },
                '403': {
                    description: `The caller does not own the collection, or: ${TEST_PRINCIPAL_CONTAINED}`,
                    schema: 'ErrorResponse',
                },
                '404': { description: 'No such collection.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
        delete: {
            operationId: 'deleteCollection',
            summary: 'Delete a collection (its recipes are untouched).',
            parameters: [uuidPathParam('id', 'The collection id.')],
            responses: {
                '204': { description: 'Deleted.' },
                '403': NOT_OWNER,
                '404': { description: 'No such collection.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections/{id}/recipes': {
        post: {
            operationId: 'addRecipeToCollection',
            summary: 'Add a recipe to a collection.',
            description:
                'Idempotent. A recipe the caller cannot VIEW is answered `404`, not `403`, so a private recipe’s existence is never disclosed. The response body’s timestamp field is `createdAt`, while the persisted column and the shared domain type both call it `addedAt`.',
            parameters: [uuidPathParam('id', 'The collection id.')],
            requestBody: {
                description: 'The recipe to add.',
                required: true,
                schema: 'AddRecipeToCollectionRequest',
            },
            responses: {
                '201': { description: 'The created membership.', schema: 'CollectionRecipeMembership' },
                '403': NOT_OWNER,
                '404': { description: 'No such collection or recipe.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections/{id}/recipes/{recipeId}': {
        delete: {
            operationId: 'removeRecipeFromCollection',
            summary: 'Remove a recipe from a collection.',
            parameters: [uuidPathParam('id', 'The collection id.'), uuidPathParam('recipeId', 'The recipe to remove.')],
            responses: {
                '204': { description: 'Removed.' },
                '403': NOT_OWNER,
                '404': { description: 'No such collection or membership.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections/{id}/clone': {
        post: {
            operationId: 'cloneCollection',
            summary: 'Clone a visible collection, seeding it with the source’s recipes.',
            description:
                'The BODY IS OPTIONAL — a bodyless POST inherits the source’s name/description. The clone is always `private` regardless of the source’s visibility, and its source attribution is FROZEN at clone time (a later rename of the source owner does not propagate). The seed set is read through the CLONER’s eyes, so the source’s private recipes are excluded.',
            parameters: [uuidPathParam('id', 'The collection to clone.')],
            requestBody: {
                description: 'Optional name/description overrides for the clone.',
                required: false,
                schema: 'CloneCollectionRequest',
            },
            responses: {
                '201': { description: 'The caller’s new clone.', schema: 'Collection' },
                '403': CONTAINED_403,
                '404': { description: 'No such collection.', schema: 'ErrorResponse' },
                '409': { description: 'The caller is at the 50-collection cap.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections/{id}/pull-from-source/preview': {
        post: {
            operationId: 'previewPullFromSource',
            summary: 'Preview what a pull from the source collection would add.',
            description:
                'READ-ONLY — the service runs it in a read-only transaction, so a preview is structurally incapable of writing. Echo the returned document back as `previewedDiff` on the commit call to get the drift guard. Buckets are sorted and de-duplicated, and that ordering is significant: byte-equality is the drift signal.',
            parameters: [uuidPathParam('id', 'The cloned collection id.')],
            responses: {
                '200': { description: 'The three-way diff of source against clone.', schema: 'PullDiff' },
                '400': {
                    description: 'The collection was never cloned, so it has no source.',
                    schema: 'ErrorResponse',
                },
                '403': NOT_OWNER,
                '404': { description: 'No such collection.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/collections/{id}/pull-from-source': {
        post: {
            operationId: 'pullCollectionFromSource',
            summary: 'Pull new recipes from the source collection into the clone.',
            description:
                'ADDITIVE ONLY: recipes the source owner has since removed are LEFT IN PLACE, so there is deliberately no `removed` field in the response. An empty `addedRecipeIds` is the ordinary “nothing new” outcome. The BODY IS OPTIONAL — omitting `previewedDiff` applies directly with no drift guard.',
            parameters: [uuidPathParam('id', 'The cloned collection id.')],
            requestBody: {
                description: 'Optionally echoes the previewed diff as the drift baseline.',
                required: false,
                schema: 'PullFromSourceRequest',
            },
            responses: {
                '200': {
                    description: 'The refreshed collection and the recipe ids the pull added.',
                    schema: 'PullFromSourceResponse',
                },
                '400': {
                    description: 'The collection was never cloned, so it has no source.',
                    schema: 'ErrorResponse',
                },
                '403': NOT_OWNER,
                '404': { description: 'No such collection.', schema: 'ErrorResponse' },
                '409': { description: 'The previewed diff no longer matches the source.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/account/export': {
        get: {
            operationId: 'exportAccount',
            summary: 'Export everything the recipe service holds for the caller.',
            description:
                'GDPR Art. 15 (access) + Art. 20 (portability). The read-only INVERSE of erasure: it returns the same owner-scoped roots erasure removes or keeps. Scoped ENTIRELY by the verified token — there is no body or query parameter that can point it at another account. Two shape decisions differ from the API’s read contracts on purpose: an absent value is an explicit `null` rather than an omitted key, and a `numeric` column (`averageRating`) stays a STRING, because a portability document reports what is stored. Photo and version entries carry METADATA and addresses, never bytes: a photo entry has a private address of the upload that expires within the hour, and the lasting CDN address of the large copy. Rate-limited with the tightest (export) cap.',
            responses: {
                '200': { description: 'The caller’s full export.', schema: 'AccountExport' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/account/erasure': {
        post: {
            operationId: 'requestAccountErasure',
            summary: 'Request irreversible erasure of the caller’s account data.',
            description:
                'IRREVERSIBLE. `confirmationPhrase` is the intent gate and is REQUIRED; its VALUE is checked by the service, not by request validation, so the accepted literal is deliberately NOT published as an enum here — a `400` reports a mismatch without echoing what was expected. There is no `ownerId` field: the owner comes from the verified token, and the body is strict, so a smuggled one is rejected with a 400 rather than stripped — which matters here because the operation is irreversible, and it applies equally to a misspelled `publishRecipeIds`, whose silent loss would have removed recipes the caller elected to donate. Idempotent per C-007: an in-flight job is RETURNED rather than a second one started, and there is no `409`. A repeated request returns the same job and replaces its `publishRecipeIds` choice, also with an empty one, until the recipes have been processed; after that the last choice saved before then stands. `publishRecipeIds` is the optional per-recipe DONATE election (CR-002 / U3b): a listed recipe is published and KEPT under a pseudonymous handle the erased owner no longer controls, instead of being removed; absent or empty means donate nothing.',
            requestBody: {
                description: 'The confirmation phrase, plus the optional donate election.',
                required: true,
                schema: 'ErasureRequest',
            },
            responses: {
                '202': {
                    description: 'The queued or already-running erasure job.',
                    schema: 'ErasureRequestAcceptedResponse',
                },
                '403': CONTAINED_403,
                '410': { description: 'The account was already erased.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/account/test-reset': {
        post: {
            operationId: 'requestTestReset',
            summary: 'Purge everything the calling TEST PRINCIPAL owns (a fixture door — ADR-0040).',
            description:
                'NOT a product surface. Only a caller whose verified token carries `public_metadata.testPrincipal === true` AND whom the service’s own registry also records may use it; every other caller receives the `404 NOT_FOUND` a path this service does not route answers. There is NO request body: the principal is the token, and a principal can purge only itself. The purge is asynchronous, total (no public carve-out, no pseudonymization) and REPEATABLE — unlike erasure there is no `410`. An in-flight job is returned rather than a second one started, and while it runs the principal’s writes answer `423`. Poll `getTestReset` until `completed`.',
            responses: {
                '202': {
                    description: 'The queued or already-running reset job.',
                    schema: 'TestResetAcceptedResponse',
                },
                '404': {
                    description: 'Not found (the caller is not a registered test principal).',
                    schema: 'ErrorResponse',
                },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/account/test-reset/{jobId}': {
        get: {
            operationId: 'getTestReset',
            summary: 'Read where one of the calling test principal’s own reset jobs stands.',
            description:
                'The same gate as `requestTestReset`: anyone else — and any id that is not one of the caller’s own jobs, including a malformed one — receives `404 NOT_FOUND`. The id is deliberately not validated by the request parser, so a `400` cannot reveal that the route exists.',
            parameters: [
                { name: 'jobId', in: 'path', required: true, description: 'The reset job id.', schema: z.string() },
            ],
            responses: {
                '200': { description: 'The job’s status.', schema: 'TestResetJobResponse' },
                '404': { description: 'Not found.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
    '/api/v1/internal/account/erasure': {
        post: {
            operationId: 'requestServiceErasure',
            summary: 'Service-principal erasure trigger, called by the identity deletion worker.',
            description:
                'NOT a public endpoint and NOT Clerk-authenticated: it authenticates with a signed machine token and is excluded from the Clerk middleware so its own guard is the fail-closed enforcement point (ADR-0011). It takes NO REQUEST BODY, deliberately — the target owner is the token’s bound claim, so there is nothing for a caller to supply and no confirmation phrase (the token IS the authorization). Unlike the user route, an already-erased account is an idempotent no-op SUCCESS reporting `status: completed` with no `jobId`, not a `410`: the deletion-worker caller only needs to know the erasure is handled. There is no donate election on this path (KTD-2) — every owner-only recipe is removed.',
            security: [SERVICE_TOKEN],
            responses: {
                '202': {
                    description: 'The queued, already-running, or already-completed erasure job.',
                    schema: 'ServiceErasureAcceptedResponse',
                },
                '401': { description: 'Missing, invalid, or expired service token.', schema: 'ErrorResponse' },
                '500': { description: 'Unexpected server error.', schema: 'ErrorResponse' },
            },
        },
    },
    '/api/v1/internal/account/food-references': {
        post: {
            operationId: 'getServiceFoodReferences',
            summary: "Which of the erased owner's authored food ids live recipes still reference (U18).",
            description:
                "The deletion worker calls this BETWEEN the food service's erasure begin (tombstone) and its " +
                "completing erasure, deciding Q3b's delete-or-orphan. Machine-token authenticated like the " +
                "erasure route above; the body carries the query's SUBJECT only — the authorization is the " +
                'verified single-target token, and the published schema has no owner field at all.',
            security: [SERVICE_TOKEN],
            requestBody: {
                description: "The erased owner's authored food ids to check.",
                required: true,
                schema: 'ServiceFoodReferencesRequest',
            },
            responses: {
                '200': {
                    description: 'The subset still referenced by live recipes.',
                    schema: 'ServiceFoodReferencesResponse',
                },
                '401': { description: 'Missing, invalid, or expired service token.', schema: 'ErrorResponse' },
                ...sharedErrorResponses(),
            },
        },
    },
};

/**
 * Build the recipe API's OpenAPI document and its coverage report.
 *
 * @returns The document to serialize plus what it does and does not cover.
 * @throws When a component schema degenerates to an opaque `object`, or two operations share an id.
 */
export function buildRecipeOpenApiDocument(): OpenApiBuildResult {
    return buildOpenApiDocument({
        title: 'Commise Recipe API',
        version: '1.0.0',
        description: [
            'The recipe service owns this contract. It is DERIVED from the service’s authored zod',
            '(`src/**/*.schema.ts` plus the `@kitchensink/recipe-core` schemas those compose), never',
            'hand-written, and it is not a code-generation input.',
            '',
            'Every path is also served under a deprecated bare `/v1/...` alias for consumers configured',
            'outside this repo and for already-shipped mobile binaries (ADR-0011). New integrators must use',
            'the `/api/v1/...` spelling published here.',
            '',
            'Coverage is partial and the gaps are enumerated by the generator on every run: an operation with',
            'no response schema is one whose body has no authored zod yet, not one whose body is empty.',
        ].join('\n'),
        servers: [
            { url: 'https://recipe.commise.app', description: 'Production' },
            { url: 'https://recipe.sandbox.commise.app', description: 'Sandbox' },
        ],
        securitySchemes: {
            [CLERK_BEARER]: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
                description:
                    'A Clerk session token. Verified networklessly against the instance JWT key, with the signed `azp` checked against the service’s authorized-party pattern.',
            },
            [SERVICE_TOKEN]: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
                description: 'A signed service-principal token, used only by the internal erasure route.',
            },
        },
        defaultSecurity: [CLERK_BEARER],
        components: openApiComponents,
        // ADR-0081: the suspended-account `403` is added to every operation a Clerk session reaches rather than written on
        // each route. The auth middleware answers it before any handler runs, so it is a property of the surface, and a
        // route added tomorrow is covered. A route's own `403` (not the owner, a full private slot) keeps its meaning and
        // gains this one.
        paths: withResponseOnOperations<ComponentName>(paths, {
            status: '403',
            response: {
                description: `The token is genuine but its account is suspended: \`code: ${ACCOUNT_SUSPENDED_CODE}\` (ADR-0081). Answered before the route runs.`,
                schema: 'ErrorResponse',
            },
            // The default requirement, or one that names the Clerk scheme. Public probes (`security: []`) and the
            // service-token routes are out.
            appliesTo: (operation) => operation.security === undefined || operation.security.includes(CLERK_BEARER),
        }),
    });
}
