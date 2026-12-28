/**
 * The food role model in a real PostgreSQL, as a stage's platform bootstrap leaves it (curated catalog plan U7).
 *
 * A per-PR food database is created empty from `template0` by the migrator and seeded by the seed step, so a suite
 * that exercises that path needs the roles, the migrator's maintenance connection and the master to clean up. It never
 * needs the base database `kitchensink_food`, so this does not create it: that name is fixed, and every run on the
 * server would share it.
 */
import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import { provisionRdsLikeDatabase, type RdsLikeDatabase } from '@kitchensink/service-test-harness';

import { BASE_FOOD_DATABASE_NAME } from '../../src/lambdas/migrate/handler.js';

/**
 * Create the food role model if absent. Idempotent.
 *
 * @returns Each principal's connection strings. The ones that name the base open only where a stage created it.
 * @sideEffect Connects to PostgreSQL and may execute `CREATE ROLE`.
 */
export async function ensureFoodRoleModel(): Promise<RdsLikeDatabase> {
    // The production role model, applied by a NOSUPERUSER stand-in for the RDS master.
    return provisionRdsLikeDatabase({
        roles: DATABASE_ROLES.food,
        database: BASE_FOOD_DATABASE_NAME,
        createDatabase: false,
    });
}
