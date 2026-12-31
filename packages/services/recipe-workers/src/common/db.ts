import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import { rdsPoolConfig } from '@kitchensink/rds-iam-auth';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

import { requireEnv } from './config.js';
import { logger } from './logger.js';

/**
 * Passwordless connection to this stage's recipe logical database on the shared RDS instance — the base
 * `kitchensink_recipes` on a base stage, or the preview's own `kitchensink_recipes_pr_{N}` (ADR-0006). Which
 * one is NOT decided here: `RECIPE_DB_NAME` is set by `RecipeWorkersStack`, which derives it from the same
 * `recipeDatabaseNameForStage` authority the recipe service uses, and is required rather than defaulted.
 *
 * Auth is RDS-IAM: the `recipe_app` role has no password secret — instead each new pooled
 * connection mints a short-lived IAM auth token (~15 min TTL) via `@aws-sdk/rds-signer`, passed as
 * the pg password. TLS is mandatory for IAM auth. The pool + drizzle instance are cached across
 * warm invocations (module scope) so a container reuses one pool.
 *
 * **Schema-less by design, not by omission.** The handle is `NodePgDatabase<Record<string, never>>` — no
 * Drizzle schema is passed — and every handler issues raw `sql\`…\`` statements rather than relational
 * queries. That is deliberate: the `kitchensink_recipes` Drizzle models live inside `recipe-service`'s
 * `src` (not a shared package), and importing them here would couple these Lambdas to that service's
 * internals — the exact coupling the raw-SQL boundary avoids. Passing a schema would buy typed relational
 * queries that no handler uses, so it is a genuine no-op until a SHARED recipe-schema package exists AND a
 * handler actually needs a relational query. Neither is true today; when both are, add `{ schema, casing }`
 * here and the seam is ready for it.
 */

const DEFAULT_DB_PORT = 5432;
const DEFAULT_DB_USER = DATABASE_ROLES.recipe.app;
const DEFAULT_POOL_MAX = 5;
/** How long a query waits for a connection before rejecting. `pg`'s default is forever. Matches recipe-service. */
const CONNECT_TIMEOUT_MS = 5_000;
/** How long an idle pooled connection is kept. Matches recipe-service. */
const IDLE_TIMEOUT_MS = 30_000;

let pool: Pool | null = null;
let dbInstance: NodePgDatabase<Record<string, never>> | null = null;

/**
 * Resolve (and cache) the recipe database handle, authenticating with a freshly-signed RDS-IAM
 * token on each new physical connection.
 *
 * @sideEffect opens a pooled TLS connection to RDS on first call.
 */
export const getRecipeDb = (): NodePgDatabase<Record<string, never>> => {
    if (dbInstance) {
        return dbInstance;
    }

    const host = requireEnv('RECIPE_DB_HOST');
    const port = Number(process.env['RECIPE_DB_PORT'] ?? String(DEFAULT_DB_PORT));
    // REQUIRED, never defaulted (#119). A default here reads as harmless but is the second copy of the
    // footgun that pointed all six workers at the SHARED `kitchensink_recipes` while the API used the
    // preview's own `kitchensink_recipes_pr_73` — with three destructive scheduled sweepers among them.
    // Which database a worker mutates is not a value with a sensible fallback: unset must stop the worker.
    const database = requireEnv('RECIPE_DB_NAME');
    const user = process.env['RECIPE_DB_USER'] ?? DEFAULT_DB_USER;
    // Required rather than defaulted: the signer must sign for the region the database is in, and the Lambda
    // runtime always sets it.
    requireEnv('AWS_REGION');

    pool = new Pool({
        // IAM auth, a per-connection token FUNCTION and TLS — the wiring lives once in `@kitchensink/rds-iam-auth`.
        ...rdsPoolConfig({ host, port, database, username: user }),
        max: Number(process.env['RECIPE_DB_POOL_MAX'] ?? String(DEFAULT_POOL_MAX)),
        // A stopped or half-open database must REJECT, not hang until the Lambda timeout: the single-concurrency
        // consumers would stall their queue, and the lease/degrade paths only fall back on a rejection.
        connectionTimeoutMillis: CONNECT_TIMEOUT_MS,
        idleTimeoutMillis: IDLE_TIMEOUT_MS,
    });

    // `pg-pool` re-emits an idle connection's error on the pool, and an EventEmitter with no listener throws it.
    // The pool has already dropped the client; the next query opens a new one.
    pool.on('error', (error) => {
        logger.error('recipe-pg-pool-idle-client-error', { cause: String(error) });
    });

    // A client that is checked out has no listener of the pool's, and pg emits its connection's death on it. The query
    // that was running rejects too, and its caller handles that.
    pool.on('connect', (client) => {
        client.on('error', () => undefined);
    });

    dbInstance = drizzle(pool);

    return dbInstance;
};

/**
 * The raw pool under {@link getRecipeDb}, for the one consumer that needs parameterized TEXT rather than a
 * drizzle statement: the band-authority store, whose SQL is authored once in `@kitchensink/recipe-core`
 * over a text-in/rows-out port (see `verification/bandFeedback.ts`). Everything else keeps using the
 * drizzle handle.
 *
 * @sideEffect opens the pooled TLS connection on first call, via {@link getRecipeDb}.
 */
export const getRecipePool = (): Pool => {
    getRecipeDb();

    if (pool === null) {
        throw new Error('recipe database pool failed to initialise');
    }

    return pool;
};
