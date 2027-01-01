/**
 * @module recipes/config — Configuration contract for the recipe service, living in its own
 * `config/` module at `packages/services/recipe-service/src/config/`.
 *
 * There is **no** shared `@kitchensink/shared-config` package: like the identity and food services,
 * each service owns its config module (schemas + loader). This file documents the recipe service's
 * config contract; the schemas below are defined and validated inside that service's `config/` module.
 */

import { z } from 'zod';
import { hasExactlyOneAzpMode } from '@kitchensink/clerk-verify';
import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import { PASTE_IMPORT_MODES } from '@kitchensink/recipe-core';
import { BASE_RECIPE_DATABASE_NAME } from '@kitchensink/recipe-core/database-name';
import { TEST_PRINCIPAL_CONTAINMENT_MODES } from '../common/containmentPolicy.js';
import { RATE_LIMIT_DEFAULTS } from '../common/throttle/throttleDefaults.js';
import { isDeployedEnvironment } from './cors.js';
import { MAX_MATCH_SEARCH_TIMEOUT_MS } from './matchBudget.js';

// ---------------------------------------------------------------------------
// Environment
// ---------------------------------------------------------------------------

/**
 * Valid deployment environments.
 * Used as the discriminator for environment-specific behavior.
 */
export const ENVIRONMENTS = ['development', 'staging', 'production'] as const;

/** Union type of valid environment names. */
export type Environment = (typeof ENVIRONMENTS)[number];

/** Zod schema for environment validation. */
export const environmentSchema = z.enum(ENVIRONMENTS);

// ---------------------------------------------------------------------------
// Config Source: where a value comes from
// ---------------------------------------------------------------------------

/**
 * Describes how a config value is resolved at runtime.
 *
 * - `env` — Read from `process.env` (the default for all values)
 * - `ssm` — Fetched from AWS SSM Parameter Store at boot (secrets in local dev / Lambda)
 * - `infra` — Injected by CDK/ECS task definition from SSM → env var (production default for secrets)
 *
 * In production, secrets flow: SSM Parameter Store → CDK ECS TaskDef → container env var → `env` source.
 * The `ssm` source is a fallback for contexts where infra injection isn't available (local dev, Lambda).
 */
export const CONFIG_SOURCES = ['env', 'ssm', 'infra'] as const;

/** Union type of config value sources. */
export type ConfigSource = (typeof CONFIG_SOURCES)[number];

// ---------------------------------------------------------------------------
// SSM Configuration (for runtime fetch mode)
// ---------------------------------------------------------------------------

/**
 * Configuration for SSM Parameter Store access.
 * Only needed when `ssm` source is used (local dev, Lambda).
 */
export const ssmConfigSchema = z.object({
    /** AWS region for SSM calls. Defaults to `us-east-1`. */
    region: z.string().default('us-east-1'),

    /**
     * SSM parameter path prefix. Parameters are namespaced:
     * `/{prefix}/{environment}/{key}`
     *
     * Example: `/commise/production/SENTRY_DSN`. Note the database is passwordless (RDS-IAM),
     * so there is no `DATABASE_URL`/DB-password parameter in SSM.
     */
    prefix: z.string().default('/commise'),

    /** Whether to decrypt SecureString parameters. Defaults to `true`. */
    withDecryption: z.boolean().default(true),

    /**
     * TTL in seconds for cached SSM values. `0` means no caching (fetch every time).
     * Defaults to 300 (5 minutes).
     */
    cacheTtlSeconds: z.number().int().min(0).default(300),
});

/** Typed SSM configuration. */
export type SsmConfig = z.infer<typeof ssmConfigSchema>;

// ---------------------------------------------------------------------------
// Secret vs Non-Secret Marker
// ---------------------------------------------------------------------------

/**
 * Metadata for a config field indicating whether it contains sensitive data.
 * Used by the config loader to determine SSM fetch behavior and logging redaction.
 */
export interface ConfigFieldMeta {
    /** If `true`, value is never logged, always redacted in diagnostics. */
    readonly secret: boolean;

    /**
     * SSM parameter name override. Defaults to the env var name lowercased.
     * Example: `DATABASE_URL` → `database_url` in SSM path.
     */
    readonly ssmKey?: string;

    /** Human-readable description for documentation and error messages. */
    readonly description: string;
}

// ---------------------------------------------------------------------------
// Base App Config (shared by ALL apps/services)
// ---------------------------------------------------------------------------

/**
 * Base configuration schema shared by every app and service.
 * All values sourced from environment variables, validated at startup.
 */
export const baseConfigSchema = z.object({
    /** Deployment environment. */
    NODE_ENV: environmentSchema,

    /** HTTP port for the server. Defaults to 3000. */
    PORT: z.coerce.number().int().positive().default(3000),

    /** Log level. */
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),

    /** Sentry DSN for error reporting. Empty string disables Sentry. */
    SENTRY_DSN: z.string().default(''),

    /** Sentry environment tag. Defaults to NODE_ENV value. */
    SENTRY_ENVIRONMENT: z.string().optional(),
});

/** Typed base configuration. */
export type BaseConfig = z.infer<typeof baseConfigSchema>;

// ---------------------------------------------------------------------------
// Database Config
// ---------------------------------------------------------------------------

/**
 * The recipe service's logical database on the shared RDS cluster when `DB_NAME` is unset. The env schema's
 * default and the pool builder's fallback both read this one constant (`database/poolConfig.ts`).
 */
export const RECIPE_DB_NAME = BASE_RECIPE_DATABASE_NAME;

/** The least-privilege role the recipe workloads authenticate as (passwordless, RDS-IAM). */
export const RECIPE_DB_USERNAME = DATABASE_ROLES.recipe.app;

/** Default AWS region used when minting RDS IAM auth tokens. */
export const DEFAULT_AWS_REGION = 'us-east-1';

/**
 * Database CONNECTION config — passwordless **RDS-IAM**, mirroring the shipped food service
 * (`packages/services/food-service/src/database/poolConfig.ts`). There is deliberately **no**
 * database password secret and **no** `secret: true` `DATABASE_URL` fetched from SSM.
 *
 * Either/or, exactly like the food service's `EnvironmentSchema`:
 * - `DATABASE_URL` — **LOCAL DEV ONLY** (a full libpq URL against docker Postgres). It is **not** a
 *   production secret; deployed stages never set it.
 * - the discrete `DB_HOST` / `DB_PORT` / `DB_NAME` (=`kitchensink_recipes`) / `DB_USERNAME`
 *   (=`recipe_app`) parts plus `AWS_REGION`. Deployed stages authenticate `recipe_app`
 *   passwordlessly: the `pg` pool's `password` provider mints a short-lived (~15-min) RDS IAM auth
 *   token per new connection via `@aws-sdk/rds-signer` `new Signer({ hostname, port, username, region
 *   }).getAuthToken()`, so the token is refreshed transparently as the pool opens/recycles
 *   connections — no rotation, no stored secret. TLS is required by RDS IAM auth.
 */
export const databaseConnectionSchema = z.union([
    z.object({
        /** LOCAL DEV ONLY libpq URL (docker Postgres). NOT a production secret; unset in deployed stages. */
        DATABASE_URL: z.string().url(),
    }),
    z.object({
        /** RDS endpoint host. */
        DB_HOST: z.string().min(1),
        /** RDS port. Defaults to 5432. */
        DB_PORT: z.coerce.number().int().positive().default(5432),
        /** Recipe logical database name. Defaults to `kitchensink_recipes`. */
        DB_NAME: z.string().min(1).default(RECIPE_DB_NAME),
        /** Least-privilege role. Defaults to `recipe_app`. */
        DB_USERNAME: z.string().min(1).default(RECIPE_DB_USERNAME),
        /** Region for minting the RDS IAM auth token (`@aws-sdk/rds-signer`). */
        AWS_REGION: z.string().min(1).default(DEFAULT_AWS_REGION),
    }),
]);

/** Typed database connection configuration (URL form or discrete IAM form). */
export type DatabaseConnectionConfig = z.infer<typeof databaseConnectionSchema>;

/**
 * Non-secret connection-pool tuning knobs. Kept as a plain object schema (separate from the
 * either/or {@link databaseConnectionSchema}) so it can be `.merge()`d into the composite
 * {@link apiConfigSchema}; the connection union is applied with `.and()`.
 */
export const databasePoolConfigSchema = z.object({
    /** Connection pool size. Defaults to 50. */
    DATABASE_POOL_SIZE: z.coerce.number().int().positive().default(50),

    /** Connection pool idle timeout in ms. Defaults to 10000. */
    DATABASE_IDLE_TIMEOUT_MS: z.coerce.number().int().min(0).default(10_000),
});

/** Typed pool configuration. */
export type DatabasePoolConfig = z.infer<typeof databasePoolConfigSchema>;

/** Full typed database configuration: connection (either form) plus pool knobs. */
export type DatabaseConfig = DatabaseConnectionConfig & DatabasePoolConfig;

/**
 * Secret/non-secret metadata for database config fields. Every field is **non-secret**: there is no
 * database password anywhere under RDS-IAM. `DATABASE_URL` is a local-dev-only convenience, not a
 * production secret, so it is not marked `secret`.
 */
export const databaseConfigMeta: Record<string, ConfigFieldMeta> = {
    DATABASE_URL: {
        secret: false,
        description: 'LOCAL DEV ONLY libpq URL (docker Postgres); unset in deployed stages',
    },
    DB_HOST: { secret: false, description: 'RDS endpoint host' },
    DB_PORT: { secret: false, description: 'RDS port (default 5432)' },
    DB_NAME: { secret: false, description: 'Recipe logical database (kitchensink_recipes)' },
    DB_USERNAME: { secret: false, description: 'Least-privilege recipe_app role (RDS-IAM, passwordless)' },
    AWS_REGION: { secret: false, description: 'Region for minting RDS IAM auth tokens' },
    DATABASE_POOL_SIZE: { secret: false, description: 'Connection pool size' },
    DATABASE_IDLE_TIMEOUT_MS: { secret: false, description: 'Pool idle timeout (ms)' },
};

// ---------------------------------------------------------------------------
// Clerk Config
// ---------------------------------------------------------------------------

/**
 * Clerk configuration for networkless session-token verification.
 * Both fields are non-secret: `CLERK_JWT_KEY` is the instance's public PEM key
 * and `CLERK_AUTHORIZED_PARTIES` is the `azp` allowlist. There is no client
 * secret, audience, or JWKS-URI round trip — `@clerk/backend` `verifyToken`
 * validates the token offline against the public key.
 */
export const clerkConfigSchema = z.object({
    /** Clerk instance public JWT key (PEM). Used by `verifyToken` for offline verification. */
    CLERK_JWT_KEY: z.string().min(1),

    /** Comma-separated `azp` allowlist (exact-match mode). Exactly one of this or `CLERK_AZP_PATTERN`. */
    CLERK_AUTHORIZED_PARTIES: z.string().min(1).optional(),

    /**
     * Preview-subdomain base domain (pattern mode, e.g. `sandbox.commise.app`). When set, `azp` is
     * validated against an anchored per-PR pattern instead of the exact-match list. Mutually exclusive
     * with the list and forbidden in `production` — enforced by {@link apiConfigSchema}'s `superRefine`.
     */
    CLERK_AZP_PATTERN: z.string().min(1).optional(),
});

/** Typed Clerk configuration. */
export type ClerkConfig = z.infer<typeof clerkConfigSchema>;

/** Secret/non-secret metadata for Clerk config fields. */
export const clerkConfigMeta: Record<keyof ClerkConfig, ConfigFieldMeta> = {
    CLERK_JWT_KEY: { secret: false, description: 'Clerk instance public JWT key (PEM)' },
    CLERK_AUTHORIZED_PARTIES: { secret: false, description: 'Authorized parties (azp) allowlist' },
    CLERK_AZP_PATTERN: { secret: false, description: 'Preview-subdomain base domain (azp pattern mode)' },
};

// ---------------------------------------------------------------------------
// Service-principal auth Config (CR-002 / U4a)
// ---------------------------------------------------------------------------

/**
 * Config for the GREENFIELD service-principal account-erasure path (CR-002 / U4a). The deletion-worker
 * Lambda signs a short-lived, single-target erasure token with a PRIVATE key; this service verifies it
 * networklessly with the corresponding PUBLIC key — mirroring the Clerk public-key posture (no secret on
 * this public-ALB service, no network round-trip).
 *
 * `RECIPE_SERVICE_PRINCIPAL_JWT_KEY` is OPTIONAL: a stage that has not yet provisioned the key (or local
 * dev) simply has no service-principal path — `ServiceErasureAuthService`
 * fails CLOSED (rejects every service token) rather than failing to boot. This lets U4b provision the key
 * without a lockstep deploy. Non-secret: it is a PUBLIC verification key, not a signing secret.
 */
export const serviceAuthConfigSchema = z.object({
    /** Public SPKI PEM (EdDSA) used to verify the deletion-worker's erasure token. Absent ⇒ service path fails closed. */
    RECIPE_SERVICE_PRINCIPAL_JWT_KEY: z.string().min(1).optional(),
});

/** Typed service-principal auth configuration. */
export type ServiceAuthConfig = z.infer<typeof serviceAuthConfigSchema>;

/** Secret/non-secret metadata for service-principal auth config fields. */
export const serviceAuthConfigMeta: Record<keyof ServiceAuthConfig, ConfigFieldMeta> = {
    RECIPE_SERVICE_PRINCIPAL_JWT_KEY: {
        secret: false,
        description: 'Public EdDSA SPKI PEM verifying the deletion-worker service-erasure token (CR-002 / U4a)',
    },
};

// ---------------------------------------------------------------------------
// Public-reader signing key (003A)
// ---------------------------------------------------------------------------

/**
 * The private JWK recipe-service signs public-reader tokens with, from the ECS secret of `PublicReaderKeyStack`'s
 * signing generation. Any string is accepted, and absent too: a wrong or missing key never stops the service, so
 * `PublicReaderTokenSigner` judges it.
 */
export const publicReaderConfigSchema = z.object({
    RECIPE_PUBLIC_READER_SIGNING_KEY: z.string().optional(),
});

/** Typed public-reader configuration. */
export type PublicReaderConfig = z.infer<typeof publicReaderConfigSchema>;

/** Secret/non-secret metadata for public-reader config fields. */
export const publicReaderConfigMeta: Record<keyof PublicReaderConfig, ConfigFieldMeta> = {
    RECIPE_PUBLIC_READER_SIGNING_KEY: {
        secret: true,
        description: 'Private Ed25519 JWK signing public-reader tokens to food-service (003A)',
    },
};

// ---------------------------------------------------------------------------
// S3 / Storage Config
// ---------------------------------------------------------------------------

/**
 * An optional setting whose blank value means "not set": a `.env` template line like `NAME=` arrives as `''`, which
 * `.url()` and `.min(1)` would otherwise reject before any fallback or deployed-task check could read it as absent.
 */
function blankIsAbsent<S extends z.ZodType>(schema: S) {
    return z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
}

/**
 * The secret that keys the fingerprints of a public version's source. Absent, the service starts and every key read is
 * `unreadable`.
 */
const fingerprintKeyConfigSchema = z.object({
    FINGERPRINT_KEYRING_SECRET: blankIsAbsent(z.string().min(1)),
});

/** S3 and CloudFront configuration for photo storage and serving. */
export const storageConfigSchema = z.object({
    /** S3 endpoint URL. Override for LocalStack in dev. Omit for real AWS. */
    S3_ENDPOINT: z.string().url().optional(),

    /** Force path-style S3 access (required for LocalStack). Defaults to false. */
    S3_FORCE_PATH_STYLE: z.coerce.boolean().default(false),

    /** S3 bucket for recipe photos. */
    S3_BUCKET_PHOTOS: z.string().min(1),

    /** S3 bucket for recipe version archives. */
    S3_BUCKET_VERSIONS: z.string().min(1),

    /**
     * The media CDN's public base URL (ADR-0064): every stored photo key is composed against it at read time.
     * REQUIRED on a deployed task (`apiConfigSchema` refuses to boot without it) and read from SSM, where the global
     * app publishes it. Optional on a developer machine, where it falls back to the LocalStack bucket in path style.
     */
    MEDIA_CDN_URL: blankIsAbsent(z.string().url()),

    /**
     * The media distribution's id, for invalidations on photo delete + GDPR erasure (HAZ-051/067/039). REQUIRED on a
     * deployed task: a delete or an erasure that cannot purge the edge leaves the photo served. Optional locally,
     * where invalidation is a logged no-op (`photos/cdnInvalidation.ts`).
     */
    MEDIA_DISTRIBUTION_ID: blankIsAbsent(z.string().min(1)),

    /** Presigned URL expiry in seconds. Defaults to 900 (15 min). */
    PRESIGNED_URL_EXPIRY_SECONDS: z.coerce.number().int().positive().default(900),

    /**
     * Cover-thumbnail rendition — longest-edge bound in px (FOLLOW-UP-CR-001-A). The confirm path makes
     * it from the large copy, as a JPEG bounded to this size and serves it as `coverPhotoUrl`. Default 400
     * (comfortably covers a ~300px card tile at 1–1.5× density). Tunable per stage; format is fixed JPEG.
     */
    THUMBNAIL_MAX_PX: z.coerce.number().int().positive().default(400),

    /** Cover-thumbnail JPEG quality (1–100). Default 80 — the size/quality trade-off for a card tile. */
    THUMBNAIL_QUALITY: z.coerce.number().int().min(1).max(100).default(80),
});

/** Typed storage configuration. */
export type StorageConfig = z.infer<typeof storageConfigSchema>;

/** Secret/non-secret metadata for storage config fields. */
export const storageConfigMeta: Record<keyof StorageConfig, ConfigFieldMeta> = {
    S3_ENDPOINT: { secret: false, description: 'S3 endpoint (LocalStack override)' },
    S3_FORCE_PATH_STYLE: { secret: false, description: 'Force path-style S3 (LocalStack)' },
    S3_BUCKET_PHOTOS: { secret: false, description: 'Photo storage bucket' },
    S3_BUCKET_VERSIONS: { secret: false, description: 'Version archive bucket' },
    MEDIA_CDN_URL: { secret: false, description: 'Media CDN base URL (required when deployed)' },
    MEDIA_DISTRIBUTION_ID: {
        secret: false,
        description: 'Media distribution id for invalidations (HAZ-051/067/039); required when deployed',
    },
    PRESIGNED_URL_EXPIRY_SECONDS: { secret: false, description: 'Presigned URL TTL' },
    THUMBNAIL_MAX_PX: { secret: false, description: 'Cover-thumbnail longest-edge bound (px)' },
    THUMBNAIL_QUALITY: { secret: false, description: 'Cover-thumbnail JPEG quality (1–100)' },
};

// ---------------------------------------------------------------------------
// Rate Limiting Config
// ---------------------------------------------------------------------------

/** Rate limiting configuration per endpoint category. */
export const rateLimitConfigSchema = z.object({
    /**
     * Read endpoint limit (req/min per client) for the common path — list/detail/get, including the
     * Home widget's reads. This is the default throttler's limit: any route without a category override
     * inherits it, so it is deliberately the most generous. Defaults to 120.
     */
    RATE_LIMIT_READ: z.coerce.number().int().positive().default(RATE_LIMIT_DEFAULTS.RATE_LIMIT_READ),

    /** Write endpoint limit (req/min per user). Defaults to 30. */
    RATE_LIMIT_WRITE: z.coerce.number().int().positive().default(RATE_LIMIT_DEFAULTS.RATE_LIMIT_WRITE),

    /** Photo upload limit (req/min per user). Defaults to 10. */
    RATE_LIMIT_PHOTO_UPLOAD: z.coerce.number().int().positive().default(RATE_LIMIT_DEFAULTS.RATE_LIMIT_PHOTO_UPLOAD),

    /** Search endpoint limit (req/min per user). Defaults to 60. */
    RATE_LIMIT_SEARCH: z.coerce.number().int().positive().default(RATE_LIMIT_DEFAULTS.RATE_LIMIT_SEARCH),

    /**
     * GDPR account-export limit (req/min per user). Defaults to 10 — the tightest category. The export
     * assembles six owner-scoped tables into one document, so it is the heaviest single read and a
     * data-egress surface; a portability download is issued rarely, so a low cap curbs abuse/exfiltration
     * without impeding a genuine "download my data" request.
     */
    RATE_LIMIT_EXPORT: z.coerce.number().int().positive().default(RATE_LIMIT_DEFAULTS.RATE_LIMIT_EXPORT),

    /** Analytics ingest door requests/min per user (plan U4, R13). */
    RATE_LIMIT_ANALYTICS: z.coerce.number().int().positive().default(RATE_LIMIT_DEFAULTS.RATE_LIMIT_ANALYTICS),
});

/** Typed rate limiting configuration. */
export type RateLimitConfig = z.infer<typeof rateLimitConfigSchema>;

// ---------------------------------------------------------------------------
// Food Service Integration Config
// ---------------------------------------------------------------------------

/**
 * What a post-commit response needs AFTER its food lookup, inside the recipe client's deadline: the transaction,
 * the verification enqueue, serialisation, and the client → ALB round trip. Named so the ceiling below is derived
 * from it rather than leaving it as whatever a ceiling happens to leave over.
 */
export const POST_COMMIT_RESPONSE_HEADROOM_MS = 5_000;

/**
 * The ceiling on `FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS`.
 *
 * ⛔ Derived, not chosen: a single-recipe lookup is at most TWO requests (one chunk plus the authored call), and
 * twice this ceiling PLUS {@link POST_COMMIT_RESPONSE_HEADROOM_MS} must fit inside the recipe client's own 10 s
 * per-attempt deadline (`DEFAULT_REQUEST_TIMEOUT_MS` in `@kitchensink/recipe-service-client`), or a write that
 * succeeded is reported to the cook as a timeout. `loadConfig.test.ts` asserts the relation against the client's
 * constant.
 */
export const MAX_POST_COMMIT_NUTRITION_TIMEOUT_MS = 2_500;

/**
 * What a READ response needs OUTSIDE its food lookup, inside the recipe client's deadline: the recipe aggregate,
 * photo, ingredient and private-owner reads before it, the verdict and pending-state reads after it, serialisation,
 * and the client → ALB round trip.
 *
 * That work is milliseconds on a healthy service; the 5 s is not that figure. It is sized to the recipe pool's
 * `connectionTimeoutMillis` (5 s, `database.module.ts`), the longest a healthy-but-saturated service can wait for a
 * connection before any of those reads starts — the one non-food wait on this path that is itself bounded at seconds.
 */
export const READ_RESPONSE_HEADROOM_MS = 5_000;

/**
 * The ceiling on `FOOD_NUTRITION_READ_DEADLINE_MS`.
 *
 * ⛔ Derived, not chosen: the read deadline is ONE bound over every request a lookup issues (chunks, waves and the
 * authored call — `FoodNutritionGateway`), so the ceiling plus {@link READ_RESPONSE_HEADROOM_MS} must fit inside the
 * recipe client's 10 s per-attempt deadline (`DEFAULT_REQUEST_TIMEOUT_MS`). Before the deadline existed each request
 * took the food client's 8 s default and a detail issued two in series — 16 s, past the client — and a 500-recipe
 * card batch up to ten (80 s). `loadConfig.test.ts` asserts the relation against the client's constant. 4.5 s, not
 * 5 s: at 5 s the sum is EXACTLY the client's 10 s, leaving nothing for the serialisation and network the headroom's
 * pool wait does not cover.
 */
export const MAX_READ_NUTRITION_DEADLINE_MS = 4_500;

/**
 * Config for the outbound call to the food service (003) that the ingredients vertical resolves
 * nutrition through (`@kitchensink/food-service-client`). Declaring it here means the env is validated
 * at boot instead of being read as unchecked raw `process.env` (T043b).
 *
 * **`FOOD_SERVICE_URL` is REQUIRED, with no in-code default (issue #120).** It used to fall back to
 * `http://localhost:3002` inside `IngredientsModule`, which is the failure mode `web/src/config/env.ts` and
 * `mobile/src/config/env.ts` were rewritten to eliminate, and it did exactly what those defaults did: the
 * deployed task was never given the variable, so it called `localhost:3002` — itself, on food's port — and
 * every cross-service call was connection-refused. The failure was INVISIBLE because `FoodCatalogGateway` is
 * total: the ingredient typeahead silently degraded to recipe-local-only forever. A missing endpoint must
 * fail the boot loudly instead. Local development keeps a zero-config localhost value the same way those apps
 * do — the committed `.env.development`, loaded ONLY when `NODE_ENV=development` (see `config.module.ts`), so
 * it is invisible to every deployed stage.
 *
 * **There is deliberately NO `FOOD_SERVICE_TOKEN`.** Food's `FoodAuthGuard` verifies a *Clerk* token, and a
 * long-lived static env string cannot satisfy that verifier (session tokens live ~60s) — the variable was
 * read as a static bearer and was never set anywhere in the repo. Recipe now forwards the CALLER's own
 * verified token instead (`auth/CallerToken.ts` → `ingredients/FoodServiceClients.factory.ts`), so there
 * is no service credential to configure here.
 */
export const foodServiceConfigSchema = z.object({
    /** Food-service origin the ingredients vertical resolves against. REQUIRED — no default anywhere. */
    FOOD_SERVICE_URL: z.string().url(),

    /**
     * Switch for recipe's reads of food's catalog: the filter's `/ingredients/search` and the cascade's lexical tier.
     * Absent (or anything but `false`) means ON; `false` makes both answer WITHOUT any cross-service call (the search
     * answers an empty list, the lexical tier passes), which `FoodCatalogGateway` reports as `disabled`, distinct
     * from the transient `unavailable`, so a deliberate switch-off never reads as an outage. The operator escape
     * hatch for a food-service incident that the per-request timeout alone does not make cheap enough.
     */
    FOOD_CATALOG_BLEND_ENABLED: z.stringbool().optional(),

    /**
     * Per-keystroke bound (ms) on the catalog-blend request to food-service. Tunable because the right value
     * depends on observed inter-service latency, and the blast radius of a wrong one is bounded by design (too
     * low simply means the catalog section degrades to empty). `IngredientsModule` applies a default.
     *
     * The ceiling is not a free choice: the paste matcher (ADR-0071) runs two of these searches per food inside its
     * own deadline, so {@link MAX_MATCH_SEARCH_TIMEOUT_MS} (`matchBudget.ts`) caps it, or no wave could ever start.
     */
    FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS: z.coerce
        .number()
        .int()
        .min(50)
        .max(MAX_MATCH_SEARCH_TIMEOUT_MS, {
            message:
                `must be at most ${String(MAX_MATCH_SEARCH_TIMEOUT_MS)} ms: above that the paste matcher can never start ` +
                'a wave inside its request deadline and would match nothing (ADR-0071, config/matchBudget.ts)',
        })
        .optional(),

    /**
     * Per-request bound (ms) on the nutrition lookup a recipe response makes AFTER its write has committed.
     * Tunable because no recipe→food latency measurement exists yet; bounded above by
     * {@link MAX_POST_COMMIT_NUTRITION_TIMEOUT_MS}. `IngredientsModule` applies a default.
     */
    FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS: z.coerce
        .number()
        .int()
        .min(250)
        .max(MAX_POST_COMMIT_NUTRITION_TIMEOUT_MS)
        .optional(),

    /**
     * The deadline (ms) over everything one nutrition READ (the GET detail, the card batch) waits on food, bounded
     * above by {@link MAX_READ_NUTRITION_DEADLINE_MS}. `IngredientsModule` applies a default. Too low degrades
     * honestly: cached figures marked `stale`, the rest incomplete — never zero.
     */
    FOOD_NUTRITION_READ_DEADLINE_MS: z.coerce.number().int().min(250).max(MAX_READ_NUTRITION_DEADLINE_MS).optional(),
});

/** Typed food-service integration configuration. */
export type FoodServiceConfig = z.infer<typeof foodServiceConfigSchema>;

/** Secret/non-secret metadata for food-service config fields. */
export const foodServiceConfigMeta: Record<keyof FoodServiceConfig, ConfigFieldMeta> = {
    FOOD_SERVICE_URL: { secret: false, description: 'Food service (003) origin — REQUIRED, no default' },
    FOOD_CATALOG_BLEND_ENABLED: {
        secret: false,
        description: 'Stage-2 blended ingredient typeahead switch (default on)',
    },
    FOOD_CATALOG_TYPEAHEAD_TIMEOUT_MS: {
        secret: false,
        description:
            'Per-keystroke food-catalog search timeout (ms); capped by the paste matcher budget (matchBudget.ts)',
    },
    FOOD_NUTRITION_POST_COMMIT_TIMEOUT_MS: {
        secret: false,
        description: 'Per-request food nutrition timeout on a response sent after a committed write (ms)',
    },
    FOOD_NUTRITION_READ_DEADLINE_MS: {
        secret: false,
        description: 'Deadline over every food request one recipe nutrition read issues (ms)',
    },
};

// ---------------------------------------------------------------------------
// Account Erasure Config
// ---------------------------------------------------------------------------

/**
 * Config for the GDPR account-erasure hand-off (C-007 / D7): the `account-erasure` SQS queue the
 * service enqueues to on `POST /api/v1/account/erasure`, drained by the worker in
 * `@kitchensink/recipe-workers`.
 *
 * `ACCOUNT_ERASURE_QUEUE_URL` is REQUIRED, not optional. The service can technically accept an erasure
 * request without it — the `account_erasure_jobs` row is the durable record and the cron sweeper
 * re-drains it — but a stage wired without a queue would silently degrade every "erase my data" request
 * to "whenever the next cron tick notices", with nothing but a log line to say so. A compliance path is
 * exactly where a misconfiguration should fail the deploy loudly instead of the request quietly.
 */
export const accountErasureConfigSchema = z.object({
    /** URL of the `account-erasure` SQS queue. */
    ACCOUNT_ERASURE_QUEUE_URL: z.string().url(),

    /** SQS endpoint URL. Override for LocalStack in dev/test. Omit for real AWS. */
    SQS_ENDPOINT: z.string().url().optional(),
});

/** Typed account-erasure configuration. */
export type AccountErasureConfig = z.infer<typeof accountErasureConfigSchema>;

/** Secret/non-secret metadata for account-erasure config fields. Neither is a secret: a queue URL is not. */
export const accountErasureConfigMeta: Record<keyof AccountErasureConfig, ConfigFieldMeta> = {
    ACCOUNT_ERASURE_QUEUE_URL: { secret: false, description: 'account-erasure SQS queue URL (GDPR, C-007)' },
    SQS_ENDPOINT: { secret: false, description: 'SQS endpoint (LocalStack override)' },
};

// ---------------------------------------------------------------------------
// Ingredient Verification Config
// ---------------------------------------------------------------------------

/**
 * Config for the LLM verification gate's hand-off (plan U11 / ADR-0024): the `recipe-verification` SQS queue
 * this service enqueues onto after a recipe save, drained by `verifyLine` in `@kitchensink/recipe-workers`.
 *
 * ⛔ `INGREDIENT_VERIFICATION_QUEUE_URL` is REQUIRED, and the reason is this unit's own history rather than
 * symmetry with the erasure queue. U11 shipped the gate's consumer — a Lambda, its queue, its DLQ, its IAM
 * grant, its alarms and its spend ledger — with NOTHING producing a message, and every check in the
 * repository stayed green while the gate verified nothing. An optional URL is exactly how that state comes
 * back: the service would boot, save recipes, and silently ask nobody. This is ADR-0010's lesson applied
 * (`RECIPE_FOOD_SERVICE_URL`'s conditional passthrough is what left a preview with no food service at all),
 * and it is what `FOOD_SERVICE_URL` already does for the same reason.
 *
 * ⚠️ The SQS ENDPOINT override is deliberately NOT redeclared here — it is one client setting for one
 * process, and both queue adapters read the same `SQS_ENDPOINT` from `accountErasureConfigSchema`. Two
 * endpoint variables would be two ways to point the same process at two different LocalStacks.
 */
export const ingredientVerificationConfigSchema = z.object({
    /** URL of the `recipe-verification` SQS queue (published per stage by `RecipeWorkersStack`). */
    INGREDIENT_VERIFICATION_QUEUE_URL: z.string().url(),
});

/** Typed ingredient-verification configuration. */
export type IngredientVerificationConfig = z.infer<typeof ingredientVerificationConfigSchema>;

/** Secret/non-secret metadata. A queue URL is not a secret. */
export const ingredientVerificationConfigMeta: Record<keyof IngredientVerificationConfig, ConfigFieldMeta> = {
    INGREDIENT_VERIFICATION_QUEUE_URL: {
        secret: false,
        description: 'ingredient-verification SQS queue URL (plan U11, ADR-0024)',
    },
};

/**
 * How old a previously landed answer may be and still be copied forward, when nothing configures it.
 *
 * ⚠️ SEVEN DAYS, chosen against a hard bound rather than by feel: `expireParseJobs` DELETES a job seven days
 * past its 24-hour expiry, cascading to its lines, so no candidate can ever be older than ~8 days whatever
 * this says. A larger default would be fiction.
 *
 * ⛔ Declared HERE rather than beside the service that reads it, because config owns defaults (as it does
 * for `PORT`) and the reverse import would pull Nest and the whole recipes module into the config leaf.
 */
export const DEFAULT_COPY_FORWARD_MAX_AGE_HOURS = 168;

/**
 * The parse-job hand-off's config contract (plan U9, origin D9/R13) — the queue this service produces onto,
 * and the copy-forward window it applies before producing at all.
 */
export const parseJobConfigSchema = z.object({
    /**
     * URL of the `recipe-parse-line` SQS queue this service enqueues one message per pasted line onto,
     * drained by `parseLine` in `@kitchensink/recipe-workers` (plan U9, origin D9/R13).
     *
     * ⛔ REQUIRED for the same historical reason `INGREDIENT_VERIFICATION_QUEUE_URL` is (see above): an
     * optional URL is how a consumer ships with nothing producing — the service would boot, accept parse
     * jobs, and silently enqueue nowhere, leaving every line `pending` until the TTL sweep expired the job.
     * Derived per stage by `RecipeServiceStack` (`recipeQueueUrl`, ADR-0036), the queue `RecipeWorkersStack` names.
     */
    RECIPE_PARSE_QUEUE_URL: z.string().url(),
    /**
     * How old a previously landed answer may be and still be COPIED FORWARD instead of re-queued.
     *
     * ⚠️ Defaults to {@link DEFAULT_COPY_FORWARD_MAX_AGE_HOURS}, which carries the derivation — the number
     * is argued there rather than restated here.
     *
     * ⛔ It is a PROXY for version-awareness, never the check — `recipe_parse_job_lines` carries no engine
     * version, so a model pin changed inside the window still serves the old answer (see
     * `recipes/domain/copyForwardPolicy.ts`). `0` disables copy-forward entirely, which is the kill switch
     * for the corrections watermark's install-wide blast radius.
     *
     * ⛔ `z.coerce` because an env var is a STRING: `config.get<number>` would otherwise hand the policy a
     * string that multiplies correctly and compares wrongly — a type lie the schema exists to stop.
     */
    PARSE_COPY_FORWARD_MAX_AGE_HOURS: z.coerce.number().int().min(0).default(DEFAULT_COPY_FORWARD_MAX_AGE_HOURS),
});

/** Typed parse-job configuration. */
export type ParseJobConfig = z.infer<typeof parseJobConfigSchema>;

/** Secret/non-secret metadata. A queue URL is not a secret. */
export const parseJobConfigMeta: Record<keyof ParseJobConfig, ConfigFieldMeta> = {
    RECIPE_PARSE_QUEUE_URL: {
        secret: false,
        description: 'recipe-parse-line SQS queue URL (plan U9)',
    },
    PARSE_COPY_FORWARD_MAX_AGE_HOURS: {
        secret: false,
        description: 'how old a landed parse may be and still be copied forward, in hours (0 disables)',
    },
};

// ---------------------------------------------------------------------------
// Test-Principal Containment Config (ADR-0040)
// ---------------------------------------------------------------------------

/**
 * Whether this stage CONTAINS signed test principals — refuses their publish, rate, foreign clone, correction
 * promotion, analytics capture and erasure (see `common/containmentPolicy.ts`).
 *
 * ⛔ DEFAULTS TO `enforce`, and an unrecognised value FAILS THE BOOT. Owner ruling 2026-09-13: production enforces,
 * sandbox and every `pr-{N}` run `off`. A stage that forgets the variable must therefore land on the safe side —
 * `off` on production is precisely the leak the switch exists to prevent — and a typo must not pick either side for
 * the operator. `RecipeServiceStack` sets `off` only on sandbox and `pr-{N}`.
 */
export const testPrincipalContainmentConfigSchema = z.object({
    TEST_PRINCIPAL_CONTAINMENT: z.enum(TEST_PRINCIPAL_CONTAINMENT_MODES).default('enforce'),
});

/** Typed test-principal containment configuration. */
export type TestPrincipalContainmentConfig = z.infer<typeof testPrincipalContainmentConfigSchema>;

/** Secret/non-secret metadata. A mode switch is not a secret. */
export const testPrincipalContainmentConfigMeta: Record<keyof TestPrincipalContainmentConfig, ConfigFieldMeta> = {
    TEST_PRINCIPAL_CONTAINMENT: {
        secret: false,
        description: 'Contain signed test principals (enforce | off; default enforce) — ADR-0040',
    },
};

// ---------------------------------------------------------------------------
// Public Versions Config (FR-090)
// ---------------------------------------------------------------------------

/**
 * The switch of public versions (FR-090): market codes with commas. Empty is off; `no` is Norway. It is read as text,
 * so that no value stops the service.
 */
const publicVersionConfigSchema = z.object({
    PUBLIC_VERSION_MARKETS: z.string().default(''),
});

// ---------------------------------------------------------------------------
// Paste Import Config
// ---------------------------------------------------------------------------

/**
 * The paste switch: whether a create may say it is a paste (`pasteImportAllowed`).
 *
 * An absent or unrecognised value is `closed`, and the service still starts: a switch for one new way in may not take
 * the whole service down.
 */
const pasteImportConfigSchema = z.object({
    IMPORT_PASTE_MODE: z.enum(PASTE_IMPORT_MODES).default('closed').catch('closed'),
});

// ---------------------------------------------------------------------------
// Composite: Full API Config
// ---------------------------------------------------------------------------

/**
 * Complete configuration schema for the recipe NestJS service (`@kitchensink/recipe-service`).
 * Merges all config domains into a single validated schema.
 *
 * Usage at app boot:
 * ```typescript
 * import { loadConfig } from './loadConfig.js';
 * import { apiConfigSchema } from './config.types.js';
 * const config = loadConfig(apiConfigSchema);
 * ```
 */
export const apiConfigSchema = baseConfigSchema
    .merge(databasePoolConfigSchema)
    .merge(clerkConfigSchema)
    .merge(serviceAuthConfigSchema)
    .extend(publicReaderConfigSchema.shape)
    .merge(storageConfigSchema)
    .extend(fingerprintKeyConfigSchema.shape)
    .merge(rateLimitConfigSchema)
    .merge(foodServiceConfigSchema)
    .merge(accountErasureConfigSchema)
    .merge(ingredientVerificationConfigSchema)
    .merge(parseJobConfigSchema)
    .merge(testPrincipalContainmentConfigSchema)
    .extend(pasteImportConfigSchema.shape)
    .extend(publicVersionConfigSchema.shape)
    // The DB connection is an either/or (URL vs discrete IAM parts), so it is intersected in rather
    // than merged — a union is not a ZodObject and cannot be `.merge()`d.
    .and(databaseConnectionSchema)
    // Exactly one azp mode: both is ambiguous, neither skips the azp check (fail-open). Pattern mode is
    // non-prod only. (A `.superRefine` here — not on `clerkConfigSchema` — because a refined schema is a
    // ZodEffects and could not be `.merge()`d into this composite.)
    .superRefine((config, ctx) => {
        const hasList = (config.CLERK_AUTHORIZED_PARTIES ?? '').trim().length > 0;
        const hasPattern = (config.CLERK_AZP_PATTERN ?? '').trim().length > 0;

        if (config.NODE_ENV === 'production' && hasPattern) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message:
                    'CLERK_AZP_PATTERN is not allowed in production — production uses exact-match CLERK_AUTHORIZED_PARTIES',
                path: ['CLERK_AZP_PATTERN'],
            });
        }

        if (!hasExactlyOneAzpMode(hasList, hasPattern)) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'exactly one of CLERK_AUTHORIZED_PARTIES or CLERK_AZP_PATTERN must be set',
                path: ['CLERK_AUTHORIZED_PARTIES'],
            });
        }

        // ADR-0064: a deployed task with no media CDN serves photo URLs that do not resolve, and one with no
        // distribution erases a photo and leaves it cached. Both are refused at boot. A blank value is absent.
        if (isDeployedEnvironment(config.NODE_ENV)) {
            for (const name of ['MEDIA_CDN_URL', 'MEDIA_DISTRIBUTION_ID'] as const) {
                if ((config[name] ?? '').trim().length === 0) {
                    ctx.addIssue({
                        code: z.ZodIssueCode.custom,
                        message: `${name} is required on a deployed task (ADR-0064): it is read from SSM /kitchensink/{baseStage}/media/`,
                        path: [name],
                    });
                }
            }
        }
    })
    // The media CDN URL is ALWAYS present downstream. Locally it is the LocalStack bucket in path style, which is
    // unsigned, so a developer machine needs no CDN; a deployed task has already been refused above if it lacks one.
    .transform((config) => ({
        ...config,
        MEDIA_CDN_URL:
            config.MEDIA_CDN_URL ??
            (config.S3_ENDPOINT === undefined
                ? `https://${config.S3_BUCKET_PHOTOS}.s3.amazonaws.com`
                : `${config.S3_ENDPOINT.replace(/\/+$/, '')}/${config.S3_BUCKET_PHOTOS}`),
    }));

/** Typed full API configuration. */
export type ApiConfig = z.infer<typeof apiConfigSchema>;

// ---------------------------------------------------------------------------
// Config Loader Interface
// ---------------------------------------------------------------------------

/**
 * Options for the config loader.
 *
 * The loader resolves values in this order:
 * 1. `process.env` (always checked first — covers infra-injected secrets + non-secrets)
 * 2. SSM Parameter Store (if `ssmFallback` is enabled and env var is missing)
 * 3. Zod schema default (if defined)
 * 4. Validation error (if required and no value found)
 */
export interface LoadConfigOptions {
    /**
     * Enable SSM fallback for missing env vars marked as secret.
     * When `true`, the loader fetches missing secret values from SSM Parameter Store.
     *
     * Typical usage:
     * - `true` in local development (secrets not in env, fetched from SSM)
     * - `true` in Lambda (no ECS task def to inject secrets)
     * - `false` in Fargate production (CDK injects all secrets as env vars)
     *
     * Defaults to `false`.
     */
    readonly ssmFallback?: boolean;

    /** SSM configuration. Required if `ssmFallback` is `true`. */
    readonly ssm?: SsmConfig;

    /**
     * Environment override. Defaults to `process.env.NODE_ENV`.
     * Used to construct SSM path: `/{prefix}/{environment}/{key}`.
     */
    readonly environment?: Environment;
}

/**
 * Signature of the SSM-capable config loader, `loadConfigWithSsm` (the synchronous `loadConfig` takes an env
 * source instead).
 *
 * Validates all environment variables against the provided Zod schema,
 * optionally fetching secrets from SSM Parameter Store for missing values.
 *
 * Fails fast on startup with a clear error listing ALL missing/invalid values
 * (not one at a time).
 *
 * @example
 * ```typescript
 * // In the recipe service's NestJS main.ts
 * import { loadConfigWithSsm } from './loadConfig.js';
 * import { apiConfigSchema } from './config.types.js';
 *
 * async function bootstrap() {
 *   const config = await loadConfigWithSsm(apiConfigSchema, {
 *     ssmFallback: process.env.NODE_ENV === 'development',
 *     ssm: { prefix: '/commise', region: 'us-east-1' },
 *   });
 *
 *   const app = await NestFactory.create(AppModule);
 *   app.listen(config.PORT);
 * }
 * ```
 *
 * @example
 * ```typescript
 * // In a worker Lambda handler (its own config/ module)
 * import { loadConfigWithSsm } from './loadConfig.js';
 * import { workerConfigSchema } from './config.types.js';
 *
 * const config = await loadConfigWithSsm(workerConfigSchema, {
 *   ssmFallback: true,
 *   ssm: { prefix: '/commise' },
 * });
 * ```
 */
export type LoadConfigFn = <T extends z.ZodRawShape>(
    schema: z.ZodObject<T>,
    options?: LoadConfigOptions,
) => Promise<z.infer<z.ZodObject<T>>>;
