/**
 * The integration tier's database for `@kitchensink/recipe-workers`, provisioned the way a stage provisions
 * one (ADR-0039).
 *
 * ## ⛔ Why the suites do not connect as `postgres`
 *
 * A pool on a SUPERUSER URL satisfies every grant, so a privilege the deployed workers do NOT hold would
 * pass the whole tier and fail only in a stage. Under the role split these Lambdas hold `recipe_app`: DML and nothing
 * else — no DDL, no `TRUNCATE`, no temp tables, no write to `schema_migrations`. This module hands the
 * suites exactly that, so the tier can see what a stage sees.
 *
 * Fixture work that legitimately needs more — emptying tables, probing a constraint — goes through
 * {@link RoleDatabase.asOwner} or {@link RoleDatabase.truncate}, named at the call site rather than granted
 * silently.
 *
 * ## Where the disposable-database rules live
 *
 * The loopback Specification — "a URL being set is not permission to destroy what it points at" — lives in
 * the harness, as `decideAdminServerUrl` in `packages/tools/service-test-harness/src/adminServer.ts`
 * (covered by that package's `src/__tests__/adminServer.test.ts`). Its second half, "the database name must
 * end in `_test`", is a precondition on every database the fixture provisions (`roleDatabase`'s
 * `assertDisposable`, covered by `src/__tests__/roleDatabase.test.ts`). Neither rule is re-implemented here,
 * and there is one variable — `DATABASE_ADMIN_URL` — so no precedence to order.
 *
 * ## Where the schema comes from
 *
 * recipe-service OWNS these migrations; recipe-workers reads them by FILESYSTEM PATH rather than importing
 * across the workspace boundary — recipe-service devDepends on recipe-workers, so that import would be a
 * cycle, and a deployable exports only its `./infra`. `engineMigrator` applies them with the same engine the
 * production runner uses (`@kitchensink/db-schema-guard`'s `applyMigrations`: the advisory lock, the ledger,
 * the privilege statements, the ownership audit and `expectManifestSha`).
 *
 * DESIGN PATTERN: Object Mother — one declaration of "how this package's test database is built", consumed
 * by `globalSetup.ts` to provision and by every suite to connect.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DATABASE_ROLES, NO_TABLE_POLICY } from '@kitchensink/db-schema-guard';
import {
    engineMigrator,
    roleDatabase,
    type RoleDatabase,
    type RoleDatabaseSpec,
} from '@kitchensink/service-test-harness';

/** This package's throwaway database. */
export const RECIPE_WORKERS_TEST_DATABASE = 'recipe_workers_test';

/** recipe-service owns these files; this package reads them by path, never by import. */
const migrationsDir = join(
    dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    'recipe-service',
    'src',
    'database',
    'migrations',
);

/**
 * The tables THESE workers read or write — a contract with recipe's schema, not a copy of it: asserting
 * recipe's whole shape is recipe-service's own runner suite's job. The engine refuses an empty list by name,
 * because it is the only thing between "every migration is recorded" and "the schema they were supposed to
 * produce exists".
 *
 * ⛔ IT IS A HAND-KEPT ROSTER, AND THE OMISSION DIRECTION IS THE SILENT ONE. The engine rejects an empty
 * list and a MISSING table, never a superfluous one — so a table the workers touch that nobody added here is
 * simply not validated, and nothing says so. That is not hypothetical: `recipe_verification_attempts` is
 * INSERTed, UPDATEd and DELETEd by `src/verification/verdictStore.ts` and was absent from this list until it
 * was measured. "A copy of a list cannot detect that the list is incomplete" — so the list no longer stands
 * on a claim that somebody checked it. `expectedTablesCoverage.integration.test.ts` DERIVES the set from the SQL
 * this package actually issues and asserts set equality with this array in BOTH directions, which is what
 * makes the sentence above true rather than asserted.
 */
export const EXPECTED_TABLES = [
    'account_erasure_jobs',
    'analytics_events',
    'author_handles',
    'collections',
    'import_allowance_events',
    'ingredient_parse_cache',
    'ingredient_parse_leases',
    'ingredient_parse_corrections',
    'ingredient_resolution_mappings',
    'ingredient_resolution_memos',
    'ingredient_resolutions',
    // The ingredient grain (0051): `ingredients` is the recipe LINE, `food_lookups` the binding it points
    // at, `unresolved_foods` what the cascade concluded. `recipe_ingredients` is gone.
    'ingredients',
    'food_lookups',
    'unresolved_foods',
    'recipe_impact_signals',
    // Bulk recipe import (ADR-0072, 0059): the sweep and the purge delete the header, and items and lines follow by cascade (the e2e proves the cascade, so the roster names them).
    'recipe_imports',
    'recipe_import_items',
    'recipe_import_lines',
    // Public versions (0111): the erasure and the purge delete a cook's jobs, and the e2e shows the records stay.
    'public_version_jobs',
    'recipe_source_records',
    // The band tables (0036): the gate's band feedback and the revocation drain write and read them through
    // recipe-core's `BandAuthorityStore`, and `pasteOrigin.e2e.test.ts` reads them to prove a verdict names no band.
    'resolution_band_authority',
    'resolution_band_observations',
    'recipe_ingredient_verification_redrive',
    'recipe_ingredient_verifications',
    'recipe_parse_job_lines',
    'recipe_parse_jobs',
    'recipe_collections',
    'recipe_photos',
    'recipe_ratings',
    // The evidence rule (0086): erasure's donate step reads the database function over it, and the e2e writes its rows.
    'recipe_source_evidence',
    // The staff correction record (0092): erasure relabels `actor_account_id` on it, and the e2e reads the rows.
    'recipe_source_corrections',
    // The hold-clear record (0100): erasure relabels `actor_account_id` on it, and the e2e reads and writes the rows.
    'recipe_source_hold_clears',
    // The acts of the giver's permission (0122): erasure relabels `actor_account_id` on them, and the e2e reads them.
    'recipe_giver_permissions',
    // The attestation record (0088): erasure replaces `account_id` on the rows of a recipe it keeps, and the e2e reads them.
    'recipe_statement_attestations',
    'recipe_verification_attempts',
    'recipe_steps',
    'recipe_version_pending_archives',
    'recipe_versions',
    'recipes',
    // The cook's media-folder key (0106): erasure, the sweeper and the reset read it.
    'owner_media_keys',
    // A recipe's public id (0118): the erasure e2e reads it to show that a kept recipe keeps its own.
    'recipe_public_ids',
    'test_principals',
    'test_reset_jobs',
    'verification_spend',
] as const;

/**
 * How this package's test database is built: recipe's roles, recipe's migrations, the shared engine.
 *
 * @returns The spec, for `globalSetup.ts` to provision and {@link recipeWorkersDb} to connect through.
 */
export function recipeWorkersDbSpec(): RoleDatabaseSpec {
    return {
        roles: DATABASE_ROLES.recipe,
        database: RECIPE_WORKERS_TEST_DATABASE,
        migrationsDir,
        migrate: engineMigrator({
            label: 'recipe (for recipe-workers)',
            roles: DATABASE_ROLES.recipe,
            expectedTables: [...EXPECTED_TABLES],
            tablePolicy: NO_TABLE_POLICY,
        }),
    };
}

/**
 * The handle: `appUrl` — `recipe_app`, the role the deployed workers hold — for the subject, and `asOwner`
 * for fixture work that needs the owner. Pure; `globalSetup.ts` does the provisioning once per run.
 *
 * @returns The role-database handle.
 * @throws {NonDisposableAdminServerError} when no admin server is configured.
 * @sideEffect Reads `DATABASE_ADMIN_URL`.
 */
export function recipeWorkersDb(): RoleDatabase {
    return roleDatabase(recipeWorkersDbSpec());
}
