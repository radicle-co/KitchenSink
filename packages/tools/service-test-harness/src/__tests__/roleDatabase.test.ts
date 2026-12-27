/**
 * The role-database fixture's PURE half: which connection each principal gets, which database names may be
 * provisioned, and what `truncate()` issues.
 *
 * The impure half — provisioning, migrating, and the privileges the service role actually holds — is
 * `tests/roleDatabase.integration.test.ts`, against real PostgreSQL. A unit test cannot observe a grant.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { DATABASE_ROLES, MIGRATION_LEDGER_TABLE } from '@kitchensink/db-schema-guard';

import { isNonDisposableDatabaseError, roleDatabase, truncateScript, truncateStatement } from '../roleDatabase.js';

const ADMIN = 'postgres://postgres:postgres@localhost:5432/postgres';
const spec = (database: string) => ({
    roles: DATABASE_ROLES.food,
    database,
    migrationsDir: '/nowhere',
    migrate: async () => undefined,
});

afterEach(() => {
    delete process.env['DATABASE_ADMIN_URL'];
});

describe('roleDatabase — the connections it hands out', () => {
    it('gives the subject the SERVICE role and the migrator its own, on the same server and database', () => {
        process.env['DATABASE_ADMIN_URL'] = ADMIN;

        const db = roleDatabase(spec('food_test'));
        const app = new URL(db.appUrl);
        const migrator = new URL(db.migratorUrl);

        expect(app.username).toBe(DATABASE_ROLES.food.app);
        expect(app.pathname).toBe('/food_test');
        expect(app.hostname).toBe('localhost');
        expect(migrator.username).toBe(DATABASE_ROLES.food.migrator);
        expect(migrator.pathname).toBe('/food_test');
    });

    it('⛔ never hands out the owner — it is NOLOGIN, and elevation goes through asOwner', () => {
        process.env['DATABASE_ADMIN_URL'] = ADMIN;

        const db = roleDatabase(spec('food_test'));

        expect(JSON.stringify({ app: db.appUrl, migrator: db.migratorUrl })).not.toContain(DATABASE_ROLES.food.owner);
    });
});

describe('roleDatabase — the seeder’s connection (curated catalog plan U18)', () => {
    it('hands a seeded database its seeder, on the same database', () => {
        process.env['DATABASE_ADMIN_URL'] = ADMIN;

        const seeder = new URL(roleDatabase(spec('food_test')).seederUrl);

        expect(seeder.username).toBe('food_seeder');
        expect(seeder.pathname).toBe('/food_test');
    });

    it('⛔ refuses for a database that has no seeder, rather than handing out another role', () => {
        process.env['DATABASE_ADMIN_URL'] = ADMIN;

        const db = roleDatabase({ ...spec('recipe_test'), roles: DATABASE_ROLES.recipe });

        expect(() => db.seederUrl).toThrow(/no seeder/u);
    });
});

describe('roleDatabase — which database names it will provision', () => {
    it('⛔ REFUSES a name that is not disposable, naming the rule', () => {
        process.env['DATABASE_ADMIN_URL'] = ADMIN;

        const error = (() => {
            try {
                roleDatabase(spec('kitchensink_food'));

                return undefined;
            } catch (caught: unknown) {
                return caught;
            }
        })();

        expect(isNonDisposableDatabaseError(error)).toBe(true);
        expect((error as Error).message).toMatch(/runDatabaseName/u);
    });

    it("⛔ REFUSES a `kitchensink_` name even with the suffix — the reaper's census counts those", () => {
        process.env['DATABASE_ADMIN_URL'] = ADMIN;

        expect(() => roleDatabase(spec('kitchensink_food_test'))).toThrow(/kitchensink_/u);
    });

    it('refuses ON USE when no admin server is configured, so a handle built at module scope never fails an import', () => {
        // The tier's global setup refuses a run with no server first, with one error. An import-time throw would
        // instead fail every suite file on its own, naming none of them.
        const db = roleDatabase(spec('food_test'));

        expect(() => db.appUrl).toThrow(/DATABASE_ADMIN_URL/u);
        expect(() => db.migratorUrl).toThrow(/DATABASE_ADMIN_URL/u);
    });
});

describe('truncateStatement', () => {
    it('empties every table in one statement, restarting identities and cascading', () => {
        expect(truncateStatement(['food', 'food_source'])).toBe(
            'TRUNCATE TABLE "food", "food_source" RESTART IDENTITY CASCADE',
        );
    });

    it('⛔ EXCLUDES the migration ledger — truncating it would re-run every migration on the next reset', () => {
        expect(truncateStatement(['food', MIGRATION_LEDGER_TABLE])).toBe(
            'TRUNCATE TABLE "food" RESTART IDENTITY CASCADE',
        );
    });

    it('is a no-op statement when there is nothing to empty', () => {
        expect(truncateStatement([MIGRATION_LEDGER_TABLE])).toBeUndefined();
    });
});

describe('truncateScript', () => {
    const GUARD = { table: 'evidence', trigger: 'trg_evidence_no_truncate' };

    it('is the one TRUNCATE alone when no table guards itself against it', () => {
        expect(truncateScript(['food'], [])).toEqual(['TRUNCATE TABLE "food" RESTART IDENTITY CASCADE']);
    });

    it('⛔ switches each TRUNCATE guard OFF before the TRUNCATE and back ON after it, in that order', () => {
        expect(truncateScript(['food', 'evidence'], [GUARD])).toEqual([
            'ALTER TABLE "evidence" DISABLE TRIGGER "trg_evidence_no_truncate"',
            'TRUNCATE TABLE "food", "evidence" RESTART IDENTITY CASCADE',
            'ALTER TABLE "evidence" ENABLE TRIGGER "trg_evidence_no_truncate"',
        ]);
    });

    it('quotes the names it is handed', () => {
        expect(truncateScript(['t'], [{ table: 'we"ird', trigger: 'tr"g' }])).toEqual([
            'ALTER TABLE "we""ird" DISABLE TRIGGER "tr""g"',
            'TRUNCATE TABLE "t" RESTART IDENTITY CASCADE',
            'ALTER TABLE "we""ird" ENABLE TRIGGER "tr""g"',
        ]);
    });

    it('is empty when there is nothing to empty, even with guards: nothing is switched off for nothing', () => {
        expect(truncateScript([MIGRATION_LEDGER_TABLE], [GUARD])).toEqual([]);
    });
});
