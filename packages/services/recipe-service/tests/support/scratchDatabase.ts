import pg from 'pg';

import { DATABASE_ROLES } from '@kitchensink/db-schema-guard';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { ensureDatabaseExists } from '../../src/lambdas/migrate/handler.js';

/** An empty recipe database of a suite's own, with the pools it is used through. */
export interface ScratchDatabase {
    /** The stand-in master, for what only it can read, such as another role's lock waits. */
    readonly master: pg.Pool;
    readonly migrator: pg.Pool;
    readonly service: pg.Pool;
    /** Ends the pools and drops the database. */
    drop(): Promise<void>;
}

/**
 * Makes a database of the given name, dropping one that a stopped run left.
 *
 * @param database - The database's name.
 * @returns The database, not yet migrated.
 * @sideEffect Drops and creates the database.
 */
export async function createScratchDatabase(database: string): Promise<ScratchDatabase> {
    const provisioned: RdsLikeDatabase = await provisionRdsLikeDatabase({
        roles: DATABASE_ROLES.recipe,
        database,
        createDatabase: false,
    });
    const master = new pg.Pool({ connectionString: provisioned.masterUrl, max: 1 });

    const dropDatabase = async (): Promise<void> => {
        await master.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    };

    await dropDatabase();
    const maintenancePool = new pg.Pool({ connectionString: provisioned.migratorMaintenanceUrl, max: 1 });
    await ensureDatabaseExists({ maintenancePool, databaseName: database });
    await maintenancePool.end();
    const migrator = poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.migrator, database));
    const service = poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.app, database));

    return {
        master,
        migrator,
        service,
        drop: async () => {
            await service.end();
            await migrator.end();
            await dropDatabase();
            await master.end();
        },
    };
}
