/**
 * `recipe_source_lists` (migration 0119) against a real PostgreSQL: the service reads the lists and cannot change them,
 * and a later migration can.
 *
 * Every row a test adds is removed by the migrator, the only role that can.
 */
import { readMigrationManifest } from '@kitchensink/db-schema-guard';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';

import { runMigrations } from '../../../src/lambdas/migrate/handler.js';
import { migrationsDir, recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();
const INSUFFICIENT_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const REFUSED = { code: INSUFFICIENT_PRIVILEGE, message: 'recipe_source_lists is changed only by a migration' };

describe('migration 0119 — the source lists', () => {
    let app: pg.Pool;

    const add = (list: string, value: string): Promise<void> =>
        roleDb.asOwner(async (client) => {
            await client.query('INSERT INTO recipe_source_lists (list, value) VALUES ($1, $2)', [list, value]);
        });

    beforeAll(async () => {
        app = new pg.Pool({ connectionString: roleDb.appUrl, max: 2 });
        const migrator = new pg.Pool({ connectionString: roleDb.migratorUrl, max: 1 });

        // A second run of the real runner grants the service role its table rights again, so the refusals below are the
        // trigger's and not a missing grant.
        await runMigrations({
            pool: migrator,
            migrationsDir,
            expectManifestSha: readMigrationManifest(migrationsDir).sha,
            database: roleDb.database,
        });
        await migrator.end();
    });

    afterEach(async () => {
        await roleDb.asOwner(async (client) => {
            await client.query('DELETE FROM recipe_source_lists');
        });
    });

    afterAll(async () => {
        await app.end();
    });

    it('is empty after the migrations', async () => {
        const { rows } = await app.query<{ list: string }>('SELECT list FROM recipe_source_lists');

        expect(rows).toEqual([]);
    });

    it('lets the service read a row that the migrator added', async () => {
        await add('paidSite', 'example.com');

        const { rows } = await app.query<{ list: string; value: string }>(
            'SELECT list, value FROM recipe_source_lists',
        );

        expect(rows).toEqual([{ list: 'paidSite', value: 'example.com' }]);
    });

    it.each([
        ['INSERT', "INSERT INTO recipe_source_lists (list, value) VALUES ('paidSite', 'other.example')"],
        ['UPDATE', "UPDATE recipe_source_lists SET value = 'other.example'"],
        ['DELETE', 'DELETE FROM recipe_source_lists'],
    ])('refuses %s by the service, although it holds the right', async (privilege, statement) => {
        await add('paidSite', 'example.com');
        const { rows } = await app.query<{ held: boolean }>(
            `SELECT has_table_privilege('recipe_source_lists', $1) AS held`,
            [privilege],
        );

        expect(rows).toEqual([{ held: true }]);
        await expect(app.query(statement)).rejects.toMatchObject(REFUSED);
    });

    it('gives the service no TRUNCATE', async () => {
        await expect(app.query('TRUNCATE recipe_source_lists')).rejects.toMatchObject({ code: INSUFFICIENT_PRIVILEGE });
    });

    it('holds one value on two lists, and once on each', async () => {
        await add('paidSite', 'example.com');
        await add('federalPublisher', 'example.com');

        await expect(add('paidSite', 'example.com')).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    });

    it('refuses a fourth list', async () => {
        await expect(add('otherList', 'example.com')).rejects.toMatchObject({
            code: CHECK_VIOLATION,
            constraint: 'recipe_source_lists_list_check',
        });
    });

    it.each([
        'Example.com',
        'www.example.com',
        'example.com.',
        '.example.com',
        'example.com:443',
        'example.com/a',
        'bücher.example',
        '',
    ])('refuses the website %j on both website lists', async (value) => {
        for (const list of ['paidSite', 'federalPublisher']) {
            await expect(add(list, value)).rejects.toMatchObject({
                code: CHECK_VIOLATION,
                constraint: 'recipe_source_lists_website_check',
            });
        }
    });

    it('takes a licence address as written', async () => {
        await expect(add('honouredLicence', 'https://example.org/licences/by/4.0/')).resolves.toBeUndefined();
    });
});
