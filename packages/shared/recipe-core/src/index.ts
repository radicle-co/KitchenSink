export { CUISINE_ALIASES, CUISINES, canonicalCuisine, cuisineEntryOf, foldCuisine } from './cuisine.js';
export type { Cuisine } from './cuisine.js';
export {
    PUBLISH_REQUIREMENTS,
    publishRequirementSchema,
    publishRequirementsUnmetDetailsSchema,
} from './publishRequirement.js';
export type { PublishRequirement, PublishRequirementsUnmetDetails } from './publishRequirement.js';
export { privateFoodLinesDetailsSchema } from './privateFoodLines.js';
export type { PrivateFoodLine, PrivateFoodLinesDetails } from './privateFoodLines.js';
export {
    FoodResolutionStatus,
    NAMELESS_LINE_STATUSES,
    foodResolutionStatusSchema,
    lineResolutionStatusSchema,
} from './foodResolutionStatus.js';
export type { CatalogFoodResolutionStatus, LineResolutionStatus, NamelessLineStatus } from './foodResolutionStatus.js';
export {
    ALLOWED_RECIPE_PHOTO_MIME_TYPES,
    IDENTITY_SYNC_PENDING_CODE,
    MAX_RECIPE_PHOTOS,
    MAX_RECIPE_PHOTO_UPLOAD_BYTES,
    RecipeCollectionAddedVia,
    RECIPE_MEAL_TYPES,
    RecipeDifficulty,
    RecipeMealType,
    RecipeErrorCode,
    HOLD_CLEAR_CONFLICT_REASONS,
    IMPORT_LOCKED_STAGES,
    RecipeSearchSortBy,
    RECIPE_SOURCE_KINDS,
    UNRECOGNISED_SOURCE_KIND,
    RECIPE_STATEMENT_KINDS,
    UNRECOGNISED_STATEMENT_KIND,
    recipeStatementKindSchema,
    recipeStatementKindViewSchema,
    RecipeSourceType,
    RecipeStatus,
    RecipeVersionArchiveStatus,
    RecipeVisibility,
    collectionSchema,
    ingredientPortionSchema,
    ingredientSchema,
    isRecipeError,
    isoDateTimeSchema,
    paginatedResponseSchema,
    recipeCollectionAddedViaSchema,
    recipeCollectionSchema,
    recipeDetailSchema,
    creditCookSchema,
    isNewWord,
    SOURCE_CLASSIFICATIONS,
    publicVersionJobStateViewSchema,
    publicVersionJobViewSchema,
    recipeImpactSchema,
    recipeDifficultySchema,
    recipeMealTypeSchema,
    recipeErrorCodeSchema,
    recipeErrorSchema,
    recipeFacetCountSchema,
    recipeIngredientSchema,
    recipeIngredientViewSchema,
    ingredientVariantPartSchema,
    ingredientVariantSchema,
    recipeNutritionSchema,
    recipeDetailNutritionSchema,
    nutritionFreshnessSchema,
    recipePhotoSchema,
    recipeRatingSchema,
    recipeSchema,
    recipeSearchResultSchema,
    recipeSearchSortBySchema,
    recipeSnapshotSchema,
    recipeSourceKindSchema,
    recipeSourceKindViewSchema,
    recipeSourceTypeSchema,
    recipeStatusSchema,
    recipeStepSchema,
    recipeStepViewSchema,
    recipeVersionArchiveStatusSchema,
    recipeVersionPendingArchiveSchema,
    recipeVersionSchema,
    recipeVisibilitySchema,
    privateRuleOf,
    usesPremiumCapability,
    versionConflictDetailsSchema,
    versionConflictSideSchema,
} from './recipe.types.js';
export type {
    AllowedRecipePhotoMimeType,
    Collection,
    Ingredient,
    IngredientPortion,
    IngredientVariant,
    IngredientVariantPart,
    IsoDateTimeString,
    PaginatedResponse,
    PrivateRule,
    Recipe,
    RecipeCollection,
    RecipeDetail,
    RecipeImpact,
    RecipeError,
    RecipeFacetCount,
    RecipeIngredient,
    RecipeIngredientView,
    RecipeNutrition,
    RecipeDetailNutrition,
    NutritionFreshness,
    RecipePhoto,
    RecipeRating,
    RecipeSearchResult,
    RecipeSnapshot,
    RecipeSourceKind,
    RecipeSourceKindView,
    RecipeStatementKind,
    RecipeStatementKindView,
    RecipeStep,
    RecipeStepView,
    RecipeVersion,
    RecipeVersionPendingArchive,
    VersionConflictDetails,
    VersionConflictSide,
    HoldClearConflictReason,
    ImportLockedStage,
} from './recipe.types.js';
export {
    INT4_CEILING,
    MAX_RECIPE_CUISINE_LENGTH,
    MAX_RECIPE_DESCRIPTION_LENGTH,
    MAX_RECIPE_INGREDIENTS,
    MAX_RECIPE_INGREDIENT_GROUP_LABEL_LENGTH,
    MAX_RECIPE_INGREDIENT_NAME_LENGTH,
    MAX_RECIPE_INGREDIENT_PREPARATION_LENGTH,
    MAX_RECIPE_INGREDIENT_QUANTITY,
    MAX_RECIPE_INGREDIENT_SOURCE_LINE_LENGTH,
    MAX_RECIPE_LIST_PAGE_SIZE,
    MAX_RECIPE_SOURCE_ATTRIBUTION_LENGTH,
    MAX_RECIPE_SOURCE_URL_LENGTH,
    MAX_RECIPE_TAGS,
    MAX_RECIPE_TITLE_LENGTH,
    MAX_SEARCH_PAGE_SIZE,
    MIN_RECIPE_INGREDIENT_QUANTITY,
    NUMERIC_8_2_CEILING,
    recipeCuisineSchema,
    recipeDescriptionSchema,
    recipeExpectedVersionSchema,
    recipeIngredientGroupLabelSchema,
    recipeIngredientIdSchema,
    recipeIngredientNameSchema,
    recipeIngredientDisplayTextSchema,
    recipeIngredientNoteSchema,
    recipeIngredientPreparationSchema,
    recipeIngredientQuantitySchema,
    recipeIngredientSourceLineSchema,
    recipeIngredientSourcePhraseSchema,
    recipeIngredientUnitSchema,
    recipeLineNutritionSchema,
    recipeListMemberSchema,
    recipeMinutesSchema,
    recipeRatingStarsSchema,
    recipeServingsSchema,
    recipeSourceAttributionSchema,
    recipeSourceUrlSchema,
    recipeStepInstructionSchema,
    recipeTimerSecondsSchema,
    recipeTitleSchema,
} from './recipeRequestBounds.js';
export {
    RECIPE_PHOTO_THUMBNAIL_SUFFIX,
    ownerIdPrefix,
    ownerMediaPrefix,
    recipeIdPrefix,
    recipeMediaPrefix,
    recipePhotoKeyPrefix,
    isRecipePhotoCopyKey,
    recipePhotoLargeKey,
    recipePhotoOriginalKey,
    recipePhotoThumbnailKey,
    versionArchiveKeyUnder,
    type RecipeMediaKeys,
} from './recipeObjectKeys.js';
// NOTE: `recipeDatabaseName.ts` is deliberately NOT re-exported here. It is reachable ONLY as
// `@kitchensink/recipe-core/database-name` — see that module's doc comment for the reason (CDK infra apps
// that run as COMPILED JavaScript cannot load this barrel).
export {
    ACCOUNT_ALREADY_ERASED_CODE,
    ERASURE_QUEUE_MESSAGE_KINDS,
    erasureQueueMessageKind,
    isPseudonymizedAuthorHandle,
    pseudonymizedAuthorHandle,
} from './accountErasure.js';
export type {
    AccountErasureMessage,
    ErasureQueueMessage,
    ErasureQueueMessageKind,
    TestPrincipalResetMessage,
} from './accountErasure.js';
export {
    ERASURE_TRIGGER_SOURCES,
    SERVICE_ERASURE_TOKEN_ALG,
    SERVICE_ERASURE_TOKEN_AUDIENCE,
    SERVICE_ERASURE_TOKEN_AUDIENCE_FOOD,
    SERVICE_ERASURE_TOKEN_ISSUER,
    SERVICE_ERASURE_TOKEN_MAX_TTL_SECONDS,
    buildServiceErasureJwtClaims,
    isErasureTriggerSource,
    parseServiceErasureClaims,
} from './serviceErasureToken.js';
export type {
    ErasureTriggerSource,
    ServiceErasureJwtClaims,
    ServiceErasureTokenClaims,
} from './serviceErasureToken.js';
export { cdnPrefixInvalidationPath, cdnPathForKey } from './cdnInvalidation.js';
export type { CdnInvalidationPort } from './cdnInvalidation.js';
export {
    foodId,
    ingredientId,
    isFoodId,
    isIngredientId,
    isRecipeId,
    isMediaKey,
    isS3Key,
    parseMediaKey,
    isUserId,
    recipeId,
    s3Key,
    userId,
} from './ids.js';
export type { FoodId, IngredientId, MediaKey, RecipeId, S3Key, UserId } from './ids.js';
export { makeViewer } from './viewer.js';
export type { Viewer } from './viewer.js';
export { canClone, canRate, isOwner } from './recipeAccessPolicy.js';
export { sourceConflictOf } from './sourceConflict.js';
export type { SourceConflictInput, SourceEvidenceFacts } from './sourceConflict.js';
export { fromPersonOf } from './fromPerson.js';
export { PASTE_IMPORT_MODES, PASTE_IMPORT_SCOPE, pasteImportAllowed } from './pasteImport.js';
export type { PasteImportMode } from './pasteImport.js';
export { statementRequiredOf } from './statementRequired.js';
export type { StatementRequiredInput } from './statementRequired.js';
export {
    PUBLIC_CONFIRM_WORDINGS,
    PUBLIC_CONFIRMATION_FOR_API_WRITERS,
    STATEMENT_WORDINGS,
    STATEMENT_WORDINGS_BY_CHOICE,
    WORDING_LOCALE_MAX_LENGTH,
    WORDING_LOCALE_MIN_LENGTH,
} from './statementWordings.js';
export type { PublicConfirmWording, StatementWording } from './statementWordings.js';
export {
    HOLD_CLEAR_CAUSES,
    PAID_CONTENT_HOLD_MONTHS,
    PRIVATE_ONLY_SOURCE_KEYS,
    PRIVATE_ONLY_SOURCE_KEYS_JSON,
    SOURCE_CORRECTION_GROUNDS,
    SOURCE_CORRECTION_REASON_MAX_LENGTH,
    privateOnlySourceKey,
    sourceLockOf,
} from './sourceRules.js';
export type { CorrectableSourceFacts, HoldClearCause, SourceCorrectionGround, SourceLock } from './sourceRules.js';
export {
    OWN_SITE_DOMAIN,
    SOURCE_LINK_INPUT_MAX_LENGTH,
    SOURCE_LINK_MAX_LENGTH,
    extractSourceLink,
    parseSourceLink,
} from './sourceLink.js';
export type { SourceLink, SourceLinkExtraction, SourceLinkRefusal, SourceLinkResult } from './sourceLink.js';
export {
    ABSENT_QUANTITY,
    ingredientQuantitySchema,
    quantitiesEqual,
    quantityLowerBound,
    quantityUpperBound,
    statedQuantity,
} from './ingredientQuantity.js';
export { statedAmountSchema } from './ingredientQuantity.js';
export type { IngredientQuantity, StatedAmount } from './ingredientQuantity.js';
export { statedMeasureSchema } from './statedMeasure.js';
export { BOUND_BY_VALUES, boundBySchema, isBoundBy } from './boundBy.js';
export type { BoundBy } from './boundBy.js';
export type { StatedMeasure } from './statedMeasure.js';
export {
    UNRESOLVED_FOOD_REASON_CODES,
    UNRESOLVED_FOOD_STATUSES,
    unresolvedFoodReasonSchema,
} from './unresolvedFood.js';
export type { UnresolvedFoodReasonCode, UnresolvedFoodStatus } from './unresolvedFood.js';
// ⛔ `CASE_SENSITIVE_UNIT_ALIASES` is deliberately NOT re-exported here. It is module-scope-exported so
// `units.test.ts` can hold a TOTAL invariant over the live table rather than a hand-picked list of
// spellings; a consumer wants `normalizeUnit` or `unitSpellingDependsOnCase`, never the table itself.
export {
    classifyUnit,
    isSizeWord,
    normalizeUnit,
    SIZE_WORDS,
    unitSpellingDependsOnCase,
    unitToGrams,
    MASS_UNIT_TO_GRAMS,
    SUBJECTIVE_UNIT_VOCABULARY,
    UNIT_VOCABULARY,
} from './units.js';
export type { UnitClass } from './units.js';
export {
    computeRecipeNutrition,
    hasCatalogNutrition,
    hasUserEnteredIngredients,
    isCatalogWithheld,
    lineNutritionSource,
    nutritionFreshness,
    toNutritionLine,
} from './nutrition.js';
export type { LineCatalogNutrition, LineMeasure, LineNutritionSource, NutritionLine } from './nutrition.js';
// Plan U9 — the parse-job text admission. On the barrel (not only the subpath) because the AUTHORED wire
// contract `recipes/parseJobs.schema.ts` composes it, and a `*.schema.ts` may import only zod, this
// package's root, or a sibling schema (contract-gen's allowlist). Dependency-free and tiny, so safe for
// the web/mobile bundles the schema package reaches.
export {
    MAX_PARSE_JOB_LINES,
    PARSE_JOB_LINE_MAX_CHARS,
    PARSE_JOB_TEXT_MAX_CHARS,
    refuseParseJobLines,
    splitParseJobLines,
} from './parsing/parseJobText.js';
export type { ParseJobLineRefusal } from './parsing/parseJobText.js';

export {
    PUBLIC_VERSION_JOB_PATHS,
    PUBLIC_VERSION_JOB_REFUSALS,
    PUBLIC_VERSION_JOB_STATES,
    PUBLIC_VERSION_LIVE_JOB_STATES,
} from './publicVersion/jobStates.js';
export type {
    PublicVersionJobPath,
    PublicVersionJobRefusal,
    PublicVersionJobState,
} from './publicVersion/jobStates.js';
