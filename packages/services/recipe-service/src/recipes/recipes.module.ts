import { AuthorHandlesDal } from '../authors/dal/authorHandles.dal.js';
import { forwardRef, Module } from '@nestjs/common';
import type pg from 'pg';
import { ConfigService } from '@nestjs/config';

import { DEFAULT_AWS_REGION } from '../config/config.types.js';
import { DrizzleProvider, PgPoolProvider } from '../database/database.module.js';
import type { RecipeDrizzle } from '../database/client.js';
import { RecipesController } from './recipes.controller.js';
import { RecipeDetailAssembler } from './recipeDetail.assembler.js';
import { IngredientLinePlanner } from './ingredientLine.planner.js';
import { IngredientRebindService } from './ingredientRebind.service.js';
import { PublicStatementGate } from './publicStatement.gate.js';
import { RecipesService } from './recipes.service.js';
import {
    RECIPES_DAL,
    RECIPE_PHOTOS_DAL,
    RECIPE_PHOTOS_CDN_URL,
    RECIPE_RATINGS_DAL,
    RECIPE_LINE_VERIFICATIONS_DAL,
} from './recipes.tokens.js';
import { RecipesDal } from './dal/recipes.dal.js';
import { RecipeAddressDal } from './dal/recipeAddress.dal.js';
import { RecipeSourceEvidenceDal } from './dal/recipeSourceEvidence.dal.js';
import { SourceCorrectionsDal } from './dal/sourceCorrections.dal.js';
import { SourceHoldClearsDal } from './dal/sourceHoldClears.dal.js';
import { SourceCorrectionController } from './sourceCorrection.controller.js';
import { SourceCorrectionService } from './sourceCorrection.service.js';
import { SourceHoldClearService } from './sourceHoldClear.service.js';
import { RecipeStatementAttestationsDal } from './dal/recipeStatementAttestations.dal.js';
import { RatingsDal } from '../ratings/dal/ratings.dal.js';
import { PhotosDal } from '../photos/dal/photos.dal.js';
import { LineVerificationsDal } from './dal/lineVerifications.dal.js';
import { VersionsModule } from '../versions/versions.module.js';
import { IngredientsModule } from '../ingredients/ingredients.module.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { createSqsVerificationQueue, VERIFICATION_QUEUE, type VerificationQueuePort } from './verification.queue.js';
import { createSqsParseJobQueue, PARSE_JOB_QUEUE, type ParseJobQueuePort } from './parseJob.queue.js';
import { ParseJobsController } from './parseJobs.controller.js';
import { ParseJobsService, PARSE_COPY_FORWARD_MAX_AGE_HOURS, PARSE_JOBS_DAL } from './parseJobs.service.js';
import { DEFAULT_COPY_FORWARD_MAX_AGE_HOURS } from '../config/config.types.js';
import { ParseJobsDal } from './dal/parseJobs.dal.js';
import { ParseJobMatchesDal } from './dal/parseJobMatches.dal.js';
import {
    DEFAULT_MATCH_PROPOSAL_LIMITS,
    emitUnmadeProposals,
    MATCH_PROPOSAL_LIMITS,
    MatchProposalService,
    PARSE_JOB_MATCHES_DAL,
    UNMADE_PROPOSALS_SINK,
} from './matchProposal.service.js';
import { CURATION_DISAGREEMENT_SINK, emitCurationDisagreement, ParseJobMatchView } from './parseJobMatchView.js';

/**
 * Recipes module (US1). Owns recipe CRUD and ownership (`owner_id` = app-user ULID). Wires the
 * {@link RecipesDal} over the global Drizzle client, the {@link RecipesService} that authorizes and
 * shapes responses, and the {@link RecipesController} REST surface. The global `AuthMiddleware`
 * (applied in `AppModule`) populates `req.principal`; the global `ApiExceptionFilter` maps thrown
 * `RecipeDomainError`s to HTTP.
 *
 * **The verification gate's producer lives here (plan U11 / ADR-0024).** `RecipesService` is the ONE layer
 * holding every field the gate's contract needs — the persisted recipe id, the raw source line, the parsed
 * quantity and unit, and the catalog row's `foodId` — so this module provides the {@link VerificationQueuePort}
 * it enqueues through. It is a Port + Adapter over `@aws-sdk/client-sqs`, deliberately a SIBLING of
 * `AccountModule`'s `ERASURE_QUEUE` rather than a shared "queue client": the two carry different contracts and
 * have opposite failure semantics (an erasure is a compliance obligation with a durable row behind it; a lost
 * verification request degrades to the behaviour that predates the gate).
 */
@Module({
    // forwardRef: RecipesService records versions on every write; VersionsService drives a recipe write
    // on restore. The two modules depend on each other by design (see VersionsModule's matching ref).
    imports: [forwardRef(() => VersionsModule), IngredientsModule, AnalyticsModule],
    controllers: [RecipesController, ParseJobsController, SourceCorrectionController],
    providers: [
        {
            provide: VERIFICATION_QUEUE,
            inject: [ConfigService],
            useFactory: (config: ConfigService): VerificationQueuePort =>
                createSqsVerificationQueue({
                    // `getOrThrow` states the invariant locally too: the boot-time Zod schema already
                    // requires this, so a stage wired with no verification queue fails the DEPLOY rather
                    // than silently asking the gate nothing — which is the state U11 shipped in.
                    queueUrl: config.getOrThrow<string>('INGREDIENT_VERIFICATION_QUEUE_URL'),
                    region: config.get<string>('AWS_REGION') ?? DEFAULT_AWS_REGION,
                    // ⚠️ The SAME `SQS_ENDPOINT` the erasure queue reads. One process, one LocalStack.
                    endpoint: config.get<string>('SQS_ENDPOINT'),
                }),
        },
        {
            // Plan U9 — the parse-job producer, the THIRD SQS port and deliberately not a shared "queue
            // client" (see `parseJob.queue.ts`): its failure semantics are its own (a lost message IS the
            // work, so `ParseJobsService` marks lines `failed_retryable` instead of swallowing).
            provide: PARSE_JOB_QUEUE,
            inject: [ConfigService],
            useFactory: (config: ConfigService): ParseJobQueuePort =>
                createSqsParseJobQueue({
                    queueUrl: config.getOrThrow<string>('RECIPE_PARSE_QUEUE_URL'),
                    region: config.get<string>('AWS_REGION') ?? DEFAULT_AWS_REGION,
                    // ⚠️ The SAME `SQS_ENDPOINT` the other two queues read. One process, one LocalStack.
                    endpoint: config.get<string>('SQS_ENDPOINT'),
                }),
        },
        {
            // The copy-forward window, in hours. ⚠️ Bounded in practice by `expireParseJobs`' purge (~8
            // days), so a larger value is fiction; `0` disables copy-forward outright.
            provide: PARSE_COPY_FORWARD_MAX_AGE_HOURS,
            inject: [ConfigService],
            useFactory: (config: ConfigService): number =>
                config.get<number>('PARSE_COPY_FORWARD_MAX_AGE_HOURS') ?? DEFAULT_COPY_FORWARD_MAX_AGE_HOURS,
        },
        {
            // Plan U9 — its OWN instance over the shared Drizzle client, the embedded-DAL pattern.
            provide: PARSE_JOBS_DAL,
            inject: [DrizzleProvider, PgPoolProvider],
            useFactory: (db: RecipeDrizzle, pool: pg.Pool): ParseJobsDal => new ParseJobsDal(db, pool),
        },
        {
            // ADR-0071 — the paste job's match proposals. Its OWN instance over the shared Drizzle client.
            provide: PARSE_JOB_MATCHES_DAL,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): ParseJobMatchesDal => new ParseJobMatchesDal(db),
        },
        {
            provide: RECIPES_DAL,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): RecipesDal => new RecipesDal(db),
        },
        // The in-app read's address lookup: a current public id or a row id, to the row id.
        {
            provide: RecipeAddressDal,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): RecipeAddressDal => new RecipeAddressDal(db),
        },
        // Migration 0086 — the append-only evidence of every third-party source ever stated. Stateless: each call takes the
        // write's own transaction; its one committed read serves the owner-only hints on a detail response.
        {
            provide: RecipeSourceEvidenceDal,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): RecipeSourceEvidenceDal => new RecipeSourceEvidenceDal(db),
        },
        // The append-only record of every statement and Public confirmation (migration 0088). INSERT only, always in the
        // write's own transaction, so it holds no client of its own.
        RecipeStatementAttestationsDal,
        // ADR-0100 — the staff correction: stateless writes over the caller's transaction, and the Command that orders them.
        {
            provide: SourceCorrectionsDal,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): SourceCorrectionsDal => new SourceCorrectionsDal(db),
        },
        SourceCorrectionService,
        // ADR-0106 — the two ways back from a correction hold: the DAL over the caller's transaction, and the Command.
        {
            provide: SourceHoldClearsDal,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): SourceHoldClearsDal => new SourceHoldClearsDal(db),
        },
        SourceHoldClearService,
        // Judges and records every write that can leave a recipe public (ADR-0095): the one owner of both tables above.
        PublicStatementGate,
        {
            // Plan 2026-10-15-010 D8 — the byline read model a write resolves its author from. Its OWN instance over
            // the shared Drizzle client, the embedded-DAL pattern `CollectionsModule` already uses for it.
            provide: AuthorHandlesDal,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): AuthorHandlesDal => new AuthorHandlesDal(db),
        },
        {
            // Its OWN PhotosDal instance over the shared Drizzle client, to embed a recipe's photos in the
            // detail read WITHOUT importing PhotosModule (which imports RecipesService → would be a cycle).
            provide: RECIPE_PHOTOS_DAL,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): PhotosDal => new PhotosDal(db),
        },
        {
            // Its OWN RatingsDal instance over the shared Drizzle client, to read the viewer's own rating for
            // `RecipeDetail.viewerRating` WITHOUT importing RatingsModule (which imports RecipesService →
            // would be a cycle). Same "own DAL instance" pattern as the embedded PhotosDal above.
            provide: RECIPE_RATINGS_DAL,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): RatingsDal => new RatingsDal(db),
        },
        {
            // U14 — its OWN LineVerificationsDal instance over the shared Drizzle client, to read what the
            // U11 verification gate concluded about each line. Same "own DAL instance" pattern as the two
            // above; `recipe_ingredient_verifications` is WRITTEN only by `recipe-workers`.
            provide: RECIPE_LINE_VERIFICATIONS_DAL,
            inject: [DrizzleProvider],
            useFactory: (db: RecipeDrizzle): LineVerificationsDal => new LineVerificationsDal(db),
        },
        {
            provide: RECIPE_PHOTOS_CDN_URL,
            inject: [ConfigService],
            useFactory: (config: ConfigService): string => config.getOrThrow<string>('MEDIA_CDN_URL'),
        },
        // ⛔ THE READ-SIDE COLLABORATOR (Nest resolves it by class token; array order is immaterial). Every detail
        // projection that needs the food service lives here behind three public methods; `RecipesService`
        // keeps the orchestration and the writes. It is also injected into `RecipesController` directly for
        // the nutrition-batch route, which is a read and has no business going through the orchestrator.
        RecipeDetailAssembler,
        // Plan 002 U4 — a write's lines are planned outside its transaction (bindings, names, search text).
        IngredientLinePlanner,
        RecipesService,
        // Plan 002 U5 — one line's rebind, executed through `RecipesService.update`.
        IngredientRebindService,
        ParseJobsService,
        // ADR-0071 — matches a paste job's parsed foods as proposals, as the cook.
        MatchProposalService,
        // ADR-0071 — adds each proposed food's match to every parse-job view.
        ParseJobMatchView,
        // ADR-0071: the view's curated-contradiction report, provided here so the view names no default of its own.
        { provide: CURATION_DISAGREEMENT_SINK, useValue: emitCurationDisagreement },
        { provide: MATCH_PROPOSAL_LIMITS, useValue: DEFAULT_MATCH_PROPOSAL_LIMITS },
        { provide: UNMADE_PROPOSALS_SINK, useValue: emitUnmadeProposals },
    ],
    // What the bulk import's services drive (ADR-0072); the import module composes them and re-provides none.
    exports: [
        RecipesService,
        ParseJobsService,
        MatchProposalService,
        PARSE_JOB_MATCHES_DAL,
        RECIPE_LINE_VERIFICATIONS_DAL,
        CURATION_DISAGREEMENT_SINK,
        IngredientRebindService,
    ],
})
export class RecipesModule {}
