/**
 * Schema barrel for `@kitchensink/recipe-service` (T015). Re-exports every Drizzle table + inferred row
 * type + controlled value set. This is the object passed to `drizzle(pool, { schema })` in `client.ts`.
 *
 * There is deliberately NO `users` table (D2): recipe `owner_id` / `created_by` / collection `owner_id`
 * store the app-user ULID directly (`VARCHAR(255) NOT NULL`, no FK, no user replication).
 */

// ── recipes + recipe_steps (T011) ─────────────────────────────────────────────────────────────────
export {
    tsvector,
    recipes,
    recipeSteps,
    RECIPE_VISIBILITIES,
    RECIPE_SOURCE_TYPES,
    RECIPE_DIFFICULTIES,
    RECIPE_STATUSES,
} from './recipes.js';
export type {
    RecipeRow,
    NewRecipeRow,
    RecipeStepRow,
    NewRecipeStepRow,
    RecipeVisibility,
    RecipeSourceType,
    RecipeDifficulty,
    RecipeStatus,
} from './recipes.js';

// ── the ingredient grain (0051): line → binding → food XOR unresolved food ────────────────────────
//
// `ingredients` is THE RECIPE LINE (it replaced `recipe_ingredients`); `food_lookups` is the binding it
// points at; `unresolved_foods` is what the cascade concluded when it could not resolve a phrase. The old
// shared name catalog — and `FOOD_RESOLUTION_STATUSES` with it — is gone: a line's name and its
// user-entered-ness are DERIVED by following the binding, so neither has a column to disagree with.
export { ingredients } from './ingredients.js';
export type { IngredientRow, NewIngredientRow } from './ingredients.js';
export { foodLookups } from './foodLookups.js';
export type { FoodLookupRow, NewFoodLookupRow } from './foodLookups.js';
// The failure-record vocabulary (reason codes, statuses) is recipe-core's, because the wire carries it too.
export { unresolvedFoods } from './unresolvedFoods.js';
export type { UnresolvedFoodRow, NewUnresolvedFoodRow } from './unresolvedFoods.js';

// ── ingredient_resolutions (plan U2, 0035) — the cascade's provenance events ─────────────────────
export { ingredientResolutions } from './ingredientResolutions.js';
export type { IngredientResolutionRow, NewIngredientResolutionRow } from './ingredientResolutions.js';

// ── recipe_parse_jobs + lines (plan U8/U9, 0039) — the async parse-job substrate ────────────────
export { recipeParseJobs, recipeParseJobLines, PARSE_JOB_STATUSES, PARSE_JOB_LINE_STATUSES } from './parseJobs.js';
export type {
    ParseJobStatus,
    ParseJobLineStatus,
    RecipeParseJobRow,
    NewRecipeParseJobRow,
    RecipeParseJobLineRow,
    NewRecipeParseJobLineRow,
} from './parseJobs.js';

// ── recipe_parse_job_matches (ADR-0071, 0057) — a paste job's match proposals ──────────────────
export { recipeParseJobMatches, MATCH_PROPOSING_TIERS } from './parseJobMatches.js';
export type { MatchProposingTier, RecipeParseJobMatchRow, NewRecipeParseJobMatchRow } from './parseJobMatches.js';

// ── recipe_ingredient_verification_redrive (plan U4c, 0037) — the pending re-drive substrate ─────
export { verificationAttempts } from './verificationAttempts.js';
export type { VerificationAttemptRow, NewVerificationAttemptRow } from './verificationAttempts.js';
export { verificationRedrive } from './verificationRedrive.js';
export type { VerificationRedriveRow, NewVerificationRedriveRow } from './verificationRedrive.js';

// ── resolution_band_* (plan U3, 0036) — earned autonomy's memory ─────────────────────────────────
export {
    resolutionBandAuthority,
    resolutionBandObservations,
    resolutionBandSkips,
    BAND_STATES,
    BAND_OBSERVATION_SOURCES,
} from './resolutionBands.js';
export type {
    BandStateValue,
    BandObservationSource,
    ResolutionBandAuthorityRow,
    NewResolutionBandAuthorityRow,
    ResolutionBandObservationRow,
    NewResolutionBandObservationRow,
    ResolutionBandSkipRow,
    NewResolutionBandSkipRow,
} from './resolutionBands.js';

// ── ingredient_resolution_mappings + ingredient_resolution_memos (plan U10, 0021) ───────────────
export {
    ingredientResolutionMappings,
    ingredientResolutionMemos,
    RESOLUTION_MAPPING_SCOPES,
    RESOLUTION_MAPPING_ORIGINS,
} from './resolutionMappings.js';
export type {
    IngredientResolutionMappingRow,
    NewIngredientResolutionMappingRow,
    IngredientResolutionMemoRow,
    NewIngredientResolutionMemoRow,
} from './resolutionMappings.js';

// ── ingredient_parse_corrections (plan U21, 0029) — the parse pipeline's TOP tier ─────────────────
export {
    ingredientParseCorrections,
    PARSE_CORRECTION_SCOPES,
    PARSE_CORRECTION_ORIGINS,
} from './ingredientParseCorrections.js';
export type {
    CorrectedParse,
    IngredientParseCorrectionRow,
    JsonValue,
    NewIngredientParseCorrectionRow,
} from './ingredientParseCorrections.js';

// ── recipe_ingredient_verifications (plan U11/U14, 0023) — READ-ONLY here; recipe-workers writes it ──
export { recipeIngredientVerifications, LINE_VERIFICATION_BANDS } from './lineVerifications.js';
export type { RecipeIngredientVerificationRow } from './lineVerifications.js';

// ── ingredient_parse_leases (0049) — which lines are being parsed right now; never an answer ──
export { ingredientParseLeases } from './ingredientParseLeases.js';
export type { IngredientParseLeaseRow } from './ingredientParseLeases.js';

// ── ingredient_parse_cache (plan U20 / KTD-13, KTD-14, 0028) — engine parses, keyed by digest+engine ──
export { ingredientParseCache, PARSE_CACHE_ENGINES } from './ingredientParseCache.js';
export type { IngredientParseCacheRow, CachedParsePayload } from './ingredientParseCache.js';

// ── recipe_versions + recipe_version_pending_archives (T013, T121) ────────────────────────────────
export { recipeVersions, recipeVersionPendingArchives, PENDING_ARCHIVE_STATUSES } from './versions.js';
export type {
    RecipeVersionRow,
    NewRecipeVersionRow,
    RecipeVersionPendingArchiveRow,
    NewRecipeVersionPendingArchiveRow,
    PendingArchiveStatus,
} from './versions.js';

// ── recipe_photos (T013) ──────────────────────────────────────────────────────────────────────────
export { recipePhotos } from './photos.js';
export type { RecipePhotoRow, NewRecipePhotoRow } from './photos.js';

// ── recipe_ratings (CR-001 / FR-013) ──────────────────────────────────────────────────────────────
export { recipeRatings } from './ratings.js';
export type { RecipeRatingRow, NewRecipeRatingRow } from './ratings.js';

export { ownerMediaKeys } from './ownerMediaKeys.js';
export { recipePublicIds, recipeRetiredPublicIds } from './recipePublicIds.js';
export { authorHandles } from './authorHandles.js';
export type { AuthorHandleRow, AuthorHandleInsert } from './authorHandles.js';

// ── collections + recipe_collections (T014, T119) ─────────────────────────────────────────────────
export { collections, recipeCollections, COLLECTION_VISIBILITIES, RECIPE_COLLECTION_ADDED_VIA } from './collections.js';
export type {
    CollectionRow,
    NewCollectionRow,
    RecipeCollectionRow,
    NewRecipeCollectionRow,
    CollectionVisibility,
    RecipeCollectionAddedVia,
} from './collections.js';

// ── account_erasure_jobs (T122) ───────────────────────────────────────────────────────────────────
export { accountErasureJobs, ERASURE_JOB_STATUSES, ACTIVE_ERASURE_JOB_STATUSES } from './account.js';
export type {
    AccountErasureJobRow,
    NewAccountErasureJobRow,
    ErasureJobStatus,
    ActiveErasureJobStatus,
} from './account.js';

// ── test_principals + test_reset_jobs (ADR-0040, migrations 0044 + 0045) ──────────────────────────
export {
    testPrincipals,
    testResetJobs,
    TEST_RESET_JOB_STATUSES,
    ACTIVE_TEST_RESET_JOB_STATUSES,
} from './testPrincipals.js';
export type { TestPrincipalRow, NewTestPrincipalRow, TestResetJobRow, NewTestResetJobRow } from './testPrincipals.js';

// ── analytics_events + recipe_impact_signals (analytics plan U1, migration 0043) ──────────────────
export { analyticsEvents, recipeImpactSignals, ANALYTICS_EVENT_TYPES } from './analyticsEvents.js';
export type {
    AnalyticsEventType,
    AnalyticsEventRow,
    NewAnalyticsEventRow,
    RecipeImpactSignalRow,
} from './analyticsEvents.js';

// ── import_allowance_events (004 FR-022, 0058) — the daily import allowance ledger ──────────────
export { importAllowanceEvents, IMPORT_ALLOWANCE_CHANNELS } from './importAllowanceEvents.js';
export type {
    ImportAllowanceChannel,
    ImportAllowanceEventRow,
    NewImportAllowanceEventRow,
} from './importAllowanceEvents.js';

// ── recipe_source_evidence (0086) — the append-only record of every third-party source ever stated ──
export { recipeSourceEvidence, SOURCE_EVIDENCE_CAPTURES } from './recipeSourceEvidence.js';
export type {
    NewRecipeSourceEvidenceRow,
    RecipeSourceEvidenceRow,
    SourceEvidenceCapture,
} from './recipeSourceEvidence.js';

// ── recipe_source_corrections (0092) — the append-only record of every staff correction of a source answer ──
export { recipeSourceCorrections } from './recipeSourceCorrections.js';
export type { NewRecipeSourceCorrectionRow, RecipeSourceCorrectionRow } from './recipeSourceCorrections.js';
export { recipeSourceHoldClears } from './recipeSourceHoldClears.js';
export type { RecipeSourceHoldClearRow } from './recipeSourceHoldClears.js';
// Migration 0122: the confirmation that the person a recipe is from agreed (ADR-0109).
export { recipeGiverPermissions } from './recipeGiverPermissions.js';

// ── recipe_statement_attestations (0088) — the append-only record of every statement and Public confirmation ──
export {
    ATTESTATION_ACTIONS,
    ATTESTATION_CHOICES,
    ATTESTATION_MODES,
    recipeStatementAttestations,
} from './recipeStatementAttestations.js';
export type {
    AttestationAction,
    AttestationChoice,
    AttestationMode,
    NewRecipeStatementAttestationRow,
    RecipeStatementAttestationRow,
} from './recipeStatementAttestations.js';

// ── recipe_imports, recipe_import_items, recipe_import_lines (ADR-0072, 0059) — bulk recipe import ──
export {
    recipeImports,
    recipeImportItems,
    recipeImportLines,
    IMPORT_MATCH_MODES,
    IMPORT_VISIBILITIES,
    IMPORT_STAGES,
    IMPORT_ITEM_REVIEWS,
    IMPORT_STATEMENT_KINDS,
    IMPORT_SOURCE_KINDS,
    IMPORT_MATCHED_BY,
    IMPORT_LINE_REVIEWS,
} from './recipeImports.js';
export type {
    ImportStage,
    ImportStatementKind,
    ImportSourceKind,
    RecipeImportRow,
    NewRecipeImportRow,
    RecipeImportItemRow,
    NewRecipeImportItemRow,
    RecipeImportLineRow,
    NewRecipeImportLineRow,
} from './recipeImports.js';

// ── convenience re-exports ────────────────────────────────────────────────────────────────────────
export type { InferInsertModel, InferSelectModel } from 'drizzle-orm';

// ── public versions (0111): what an import read from its page, and the writing of one public version ──────────
export { recipeSourceRecords } from './recipeSourceRecords.js';
export { publicVersionJobs } from './publicVersionJobs.js';

// ── source lists (0119): the websites and licences that classify an imported page ──────────────────────────
export { recipeSourceLists } from './recipeSourceLists.js';
