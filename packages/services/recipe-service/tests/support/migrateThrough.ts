import { mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type pg from 'pg';

import { DATABASE_ROLES, NO_TABLE_POLICY, applyMigrations, readMigrationManifest } from '@kitchensink/db-schema-guard';

const sourceDir = join(dirname(fileURLToPath(import.meta.url)), '../../src/database/migrations');

/**
 * Applies the recipe migrations up to and including `last`, as the database stood after that file.
 *
 * @param options - The pool and name of the database, the last file, and the tables that must exist after it.
 * @sideEffect Migrates the database, through a folder of links that it makes and removes.
 */
export async function migrateThrough(options: {
    readonly pool: pg.Pool;
    readonly database: string;
    readonly last: string;
    readonly expectedTables: string[];
}): Promise<void> {
    const { pool, database, last, expectedTables } = options;
    const migrationsDir = mkdtempSync(join(tmpdir(), 'migrateThrough-'));

    try {
        for (const file of readdirSync(sourceDir).filter(
            (name) => name.endsWith('.sql') && name.localeCompare(last) <= 0,
        )) {
            symlinkSync(join(sourceDir, file), join(migrationsDir, file));
        }

        await applyMigrations({
            pool,
            migrationsDir,
            label: 'recipe',
            expectedTables,
            expectManifestSha: readMigrationManifest(migrationsDir).sha,
            database,
            roles: DATABASE_ROLES.recipe,
            tablePolicy: NO_TABLE_POLICY,
        });
    } finally {
        rmSync(migrationsDir, { recursive: true, force: true });
    }
}
