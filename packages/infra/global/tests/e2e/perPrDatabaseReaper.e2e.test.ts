/**
 * The per-PR database reaper (ADR-0031) against REAL PostgreSQL.
 *
 * ## What a fake pool structurally cannot prove
 *
 * `perPrDatabaseReaper.test.ts` proves the reaper issues the statements it means to. It cannot prove any of
 * the things that make a `DROP DATABASE` capability correct in the world, and every one of them has a way of
 * being wrong that a call-log assertion reads straight past:
 *
 *  - **that the drop actually removes the database**, rather than erroring in a way nobody reads — the
 *    teardown script's own history is a lesson in this (`aws lambda invoke` exits 0 when the function threw);
 *  - **that `WITH (FORCE)` defeats a live session.** A torn-down preview leaves sessions behind, and without
 *    FORCE PostgreSQL answers `55006 object_in_use` and the database survives every future sweep. This is the
 *    single most load-bearing clause in the statement and only a real server can answer it;
 *  - **that the NEIGHBOURING PR survives** a reap, and that the pattern matches no BASE database. The scope predicate is asserted
 *    exhaustively in isolation; this asserts the whole path end to end, against the catalogue itself;
 *  - **that the `LIKE … ESCAPE` narrowing finds the per-PR databases and not `kitchensink_identity`** —
 *    `_` is a single-character wildcard in `LIKE`, so the obvious pattern matches names it has no business
 *    claiming, and the escaping is only observable against a real catalogue;
 *  - **that dropping an ABSENT database is a no-op**, so a teardown that runs twice (a re-run, then the daily
 *    reaper) is idempotent rather than an error that reads as a failed reclamation.
 *
 * ## How to run it
 *
 * `DATABASE_ADMIN_URL` must point at the MAINTENANCE database of a throwaway PostgreSQL as a superuser — the
 * reaper connects to `postgres` because `DROP DATABASE` cannot run from inside the database being dropped.
 * CI supplies one as a service container; locally:
 *
 *     docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres --name reaper-it-pg postgres:18
 *     DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:integration \
 *         --workspace=@kitchensink/infra-global
 *
 * ⛔ It CREATES and DROPS databases, so it must never be pointed at anything that matters. The names it
 * creates are the real ADR-0006 shapes on purpose — a fixture with invented names would not exercise the
 * predicate — which is exactly why the target must be disposable.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import pg from 'pg';

import { applyRoleModel, readRoleCensus, type DatabaseRoles } from '@kitchensink/db-schema-guard';
import { ensureStandInIamRole, runToken, runUniqueName } from '@kitchensink/service-test-harness';

import { perPrLikePattern } from '../../src/db-bootstrap/perPrInventory.js';
import { executeReap, readPerPrCatalog } from '../../src/db-reaper/handler.js';
import { PER_PR_DATABASE_BASES } from '../../src/db-reaper/perPrDatabaseScope.js';
import { planReap, type PerPrDatabaseCatalogRow } from '../../src/db-reaper/reapPlan.js';
import { throwawayServerUrl } from '@kitchensink/repo-guards/throwawayServer';

const ADMIN_URL = process.env['DATABASE_ADMIN_URL'];
/** The throwaway server — loopback only; a refused URL fails the run here (see `throwawayServer.ts`). */
const SERVER_URL = throwawayServerUrl(ADMIN_URL);

/** This run's token: digits, so a PR number built from it is well formed and no other run uses it. */
const RUN = runToken();

/** The PR under test, and a NEIGHBOUR whose survival is the point of the delimiter rule: its number starts the same. */
const TARGET = `pr-${RUN}1`;
const NEIGHBOUR = `pr-${RUN}15`;
const TARGET_FOOD = `kitchensink_food_pr_${RUN}1`;
const TARGET_RECIPES = `kitchensink_recipes_pr_${RUN}1`;
const NEIGHBOUR_FOOD = `kitchensink_food_pr_${RUN}15`;
/** A per-stage database that belongs to no PR. */
const STAGE_RECIPES = runUniqueName('kitchensink_recipes_dev');
/**
 * ⛔ The name that ONLY an unescaped `LIKE` pattern reaches. In `LIKE`, `_` is a single-character wildcard, so the
 * obvious `` `${base}_%` `` reads `kitchensink_food_%` as "kitchensink, any character, food, any character, anything",
 * which matches this. `perPrLikePattern` escapes it.
 */
const LOOKALIKE = `kitchensinkxfoodx_pr_${RUN}1`;

/**
 * Every database this suite creates. ⛔ The base `kitchensink_food` is not one: its name is fixed, so every run on the
 * server would share it. The base's exclusion is asserted on the pattern itself.
 */
const FIXTURE_DATABASES = [TARGET_FOOD, TARGET_RECIPES, NEIGHBOUR_FOOD, STAGE_RECIPES, LOOKALIKE] as const;

/** The catalogue rows of this run, for an assertion about the whole instance: other runs have databases on it too. */
async function readOwnCatalog(pool: pg.Pool): Promise<readonly PerPrDatabaseCatalogRow[]> {
    return (await readPerPrCatalog(pool)).filter((row) => row.datname.includes(RUN));
}

/** The paths of `census` that pass through a role of this run. */
function ownPathsToRdsIam(census: Awaited<ReturnType<typeof readRoleCensus>>): readonly (readonly string[])[] {
    return census.currentUserPathsToRdsIam.filter((path) => path.some((role) => role.includes(RUN)));
}

describe('per-PR database reaper against real PostgreSQL (ADR-0031)', () => {
    const pool = new pg.Pool({ connectionString: SERVER_URL, max: 2 });

    /** Whether a database exists, asked of the catalogue rather than inferred from a return value. */
    async function exists(name: string): Promise<boolean> {
        const found = await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);

        return (found.rowCount ?? 0) > 0;
    }

    async function dropIfPresent(name: string): Promise<void> {
        await pool.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }

    beforeEach(async () => {
        for (const name of FIXTURE_DATABASES) {
            await dropIfPresent(name);
            await pool.query(`CREATE DATABASE "${name}"`);
        }
    });

    afterEach(async () => {
        for (const name of FIXTURE_DATABASES) {
            await dropIfPresent(name);
        }
    });

    afterAll(async () => {
        await pool.end();
    });

    it('reads the per-PR databases out of the catalogue, and not a look-alike or the system ones', async () => {
        const names = (await readPerPrCatalog(pool)).map((row) => row.datname).sort();

        expect(names).toContain(TARGET_FOOD);
        expect(names).toContain(NEIGHBOUR_FOOD);
        expect(names).not.toContain('postgres');
        expect(names).not.toContain('template1');
        // The escaping, asserted rather than assumed — see the fixture list.
        expect(names).not.toContain(LOOKALIKE);
    });

    it.each(PER_PR_DATABASE_BASES)('⛔ matches no base: the pattern for %s refuses the base itself', async (base) => {
        const matched = await pool.query<{ base: boolean; child: boolean }>(
            "SELECT $1 LIKE $2 ESCAPE '\\' AS base, $1 || '_pr_1' LIKE $2 ESCAPE '\\' AS child",
            [base, perPrLikePattern(base)],
        );

        expect(matched.rows).toEqual([{ base: false, child: true }]);
    });

    it("drops exactly the target PR's databases, and NOTHING else on the instance", async () => {
        const request = { action: 'drop', pr: TARGET } as const;
        const outcome = await executeReap(pool, planReap(await readPerPrCatalog(pool), request), request);

        expect(outcome.dropped).toEqual([TARGET_FOOD, TARGET_RECIPES]);

        expect(await exists(TARGET_FOOD)).toBe(false);
        expect(await exists(TARGET_RECIPES)).toBe(false);

        // ⛔ The two survivors, each for a different reason: the NEIGHBOURING PR that a prefix rule would have
        // claimed, and a per-stage database belonging to no PR at all.
        expect(await exists(NEIGHBOUR_FOOD)).toBe(true);
        expect(await exists(STAGE_RECIPES)).toBe(true);
    });

    it('⛔ FORCES a database that still has an open session — the clause the whole drop hangs on', async () => {
        // A torn-down preview leaves sessions behind. Without `WITH (FORCE)` PostgreSQL answers
        // `55006 object_in_use`, the drop fails, and the database survives every subsequent sweep.
        const squatter = new pg.Pool({
            connectionString: `${SERVER_URL?.replace(/\/[^/]*$/, '')}/${TARGET_FOOD}`,
            max: 1,
        });

        // FORCE terminates this connection server-side, which `pg` surfaces as a `57P01` error event on the
        // now-idle client. That is the SUCCESS path here, so it is absorbed — left unhandled it becomes an
        // uncaught exception that reds the whole run and hides any real failure behind it.
        squatter.on('error', () => undefined);

        try {
            await squatter.query('SELECT 1');

            const request = { action: 'drop', pr: TARGET } as const;

            await executeReap(pool, planReap(await readPerPrCatalog(pool), request), request);

            expect(await exists(TARGET_FOOD)).toBe(false);
        } finally {
            await squatter.end();
        }
    });

    it('is idempotent — a second reap of the same PR reports absence rather than failing', async () => {
        const request = { action: 'drop', pr: TARGET } as const;

        await executeReap(pool, planReap(await readPerPrCatalog(pool), request), request);

        const second = planReap(await readPerPrCatalog(pool), request);
        const outcome = await executeReap(pool, second, request);

        expect(outcome.dropped).toEqual([]);
        expect(outcome.absent).toEqual([TARGET_FOOD, TARGET_RECIPES]);
    });

    it('reaps a PR that owns only SOME of its databases', async () => {
        // The neighbour has a food database and no recipe one — a food-only preview, or a recipe deploy that failed
        // before its migration trigger ran. The reaper needs no stack, so it reclaims what is there.
        const request = { action: 'drop', pr: NEIGHBOUR } as const;
        const outcome = await executeReap(pool, planReap(await readPerPrCatalog(pool), request), request);

        expect(outcome.dropped).toEqual([NEIGHBOUR_FOOD]);
        expect(outcome.absent).toEqual([`kitchensink_recipes_pr_${RUN}15`]);
        expect(await exists(NEIGHBOUR_FOOD)).toBe(false);
    });

    it('⛔ COUNTS without dropping — every fixture database survives a census', async () => {
        const plan = planReap(await readOwnCatalog(pool), { action: 'count' });
        const outcome = await executeReap(pool, plan, { action: 'count' });

        expect(outcome.dropped).toEqual([]);
        expect(plan.census.total).toBe(3);
        expect(plan.census.byToken).toEqual({
            [TARGET]: [TARGET_FOOD, TARGET_RECIPES],
            [NEIGHBOUR]: [NEIGHBOUR_FOOD],
        });
        expect(plan.census.unrecognized).toEqual([STAGE_RECIPES]);

        for (const name of FIXTURE_DATABASES) {
            expect(await exists(name), name).toBe(true);
        }
    });

    /**
     * Step 0 of the database role split (`docs/plans/2026-09-11-database-role-split.md`): the census the reaper
     * reports so the LIVE graph can be measured before anything is built on assumptions about it. What matters is
     * that it SEES a nested path to `rds_iam` — the shape AWS says forces IAM auth on the master — and reports none
     * when there is none; a census that could not see the path would certify every lock-out as safe.
     */
    describe('role census (role-split Step 0)', () => {
        const APP = runUniqueName('ks_census_app');
        const OWNER = runUniqueName('ks_census_owner');

        it('reports the connecting role, its attributes, and the owner of every kitchensink database', async () => {
            const census = await readRoleCensus(pool);
            const me = (await pool.query<{ u: string }>('SELECT current_user AS u')).rows[0]?.u;

            expect(census.currentUser).toBe(me);
            expect(census.serverVersion).toMatch(/^\d+/u);
            expect(typeof census.attributes.createdb).toBe('boolean');
            expect(census.databaseOwners).toEqual(expect.arrayContaining([{ datname: TARGET_FOOD, owner: me }]));
        });

        it('reports whether the connecting role holds ADMIN on each role the split must grant — measured, not assumed', async () => {
            // Step 0 found the sandbox master holds NO pg_auth_members edge to food_app/recipe_app — not even the
            // ADMIN-only one PostgreSQL 16+ records for a role a CREATEROLE user creates. Whether it can still
            // GRANT them (e.g. via rds_superuser) is not in that catalog, so it is asked of `pg_has_role`, from a
            // NON-superuser CREATEROLE role: ADMIN on a role it created, none on a role it did not.
            const MASTER = runUniqueName('ks_census_master');
            const MINE = runUniqueName('ks_census_mine');
            const THEIRS = runUniqueName('ks_census_theirs');
            const base = SERVER_URL.replace(/\/\/[^@]*@/u, `//${MASTER}:pw@`);
            let master: pg.Pool | undefined;

            try {
                await pool.query(`CREATE ROLE ${MASTER} LOGIN PASSWORD 'pw' NOSUPERUSER CREATEROLE CREATEDB`);
                await pool.query(`CREATE ROLE ${THEIRS} NOLOGIN`);
                master = new pg.Pool({ connectionString: base, max: 1 });
                await master.query(`CREATE ROLE ${MINE} NOLOGIN`);

                const census = await readRoleCensus(master, { adminProbe: [MINE, THEIRS, 'ks_census_absent'] });

                expect(census.currentUser).toBe(MASTER);
                expect(census.adminOn).toEqual({ [MINE]: true, [THEIRS]: false, ks_census_absent: null });
            } finally {
                await master?.end();
                await pool.query(`DROP ROLE IF EXISTS ${MINE}`);
                await pool.query(`DROP ROLE IF EXISTS ${THEIRS}`);
                await pool.query(`DROP ROLE IF EXISTS ${MASTER}`);
            }
        });

        it('⛔ SEES a nested path from the connecting role to rds_iam, and reports none without one', async () => {
            const me = (await pool.query<{ u: string }>('SELECT current_user AS u')).rows[0]?.u ?? '';

            try {
                await ensureStandInIamRole(pool);
                await pool.query(`CREATE ROLE ${APP} NOLOGIN`);
                await pool.query(`CREATE ROLE ${OWNER} NOLOGIN`);
                await pool.query(`GRANT rds_iam TO ${APP}`);
                // A membership in a role that does NOT reach rds_iam — the shape the design gives the master.
                await pool.query(`GRANT ${OWNER} TO "${me}"`);

                expect(ownPathsToRdsIam(await readRoleCensus(pool))).toEqual([]);

                // The trap: the master joins a role that holds rds_iam.
                await pool.query(`GRANT ${APP} TO "${me}"`);

                expect(ownPathsToRdsIam(await readRoleCensus(pool))).toEqual([[me, APP, 'rds_iam']]);
            } finally {
                await pool.query(`DROP ROLE IF EXISTS ${APP}`);
                await pool.query(`DROP ROLE IF EXISTS ${OWNER}`);
            }
        });
    });
});

/**
 * The reaper under the role split (ADR-0039), connected as a NOSUPERUSER stand-in for the RDS master — the shape
 * it has on sandbox. Everything above runs as `postgres`, a SUPERUSER, which may drop any database whoever owns it:
 * that suite could not have failed on the defect that made the role split necessary (`must be owner of database`,
 * 14 per-PR databases leaked on sandbox).
 *
 * The shape: per-PR databases are created by the MIGRATOR, `OWNER <svc>_owner`, exactly as the runners create them;
 * the master reaches the owner through the INHERIT membership `applyRoleModel` grants it outside prod, and holds
 * `pg_signal_backend` (RDS confers it through `rds_superuser`). The superuser only builds fixtures and reads the
 * catalogue. Roles are prefixed `ksr_` so this never collides with a harness provisioning the real names.
 */
describe('per-PR database reaper as a NOSUPERUSER master, under the role split', () => {
    const MASTER = runUniqueName('ksr_master');
    const PASSWORD = 'ksr-pw';
    const FOOD: DatabaseRoles = {
        owner: runUniqueName('ksr_food_owner'),
        migrator: runUniqueName('ksr_food_migrator'),
        app: runUniqueName('ksr_food_app'),
    };
    const RECIPE: DatabaseRoles = {
        owner: runUniqueName('ksr_recipe_owner'),
        migrator: runUniqueName('ksr_recipe_migrator'),
        app: runUniqueName('ksr_recipe_app'),
    };
    /** A PR whose databases the migrators own, and one whose database the service role owns. */
    const OWNED_PR = `pr-${RUN}3`;
    const APP_OWNED_PR = `pr-${RUN}4`;
    const OWNED_FOOD = `kitchensink_food_pr_${RUN}3`;
    const OWNED_RECIPES = `kitchensink_recipes_pr_${RUN}3`;
    const OWNED = [OWNED_FOOD, OWNED_RECIPES] as const;
    const APP_OWNED = `kitchensink_food_pr_${RUN}4`;

    const admin = new pg.Pool({ connectionString: SERVER_URL, max: 2 });
    let master: pg.Pool;

    const urlFor = (role: string, database: string): string => {
        const url = new URL(SERVER_URL);

        url.username = role;
        url.password = PASSWORD;
        url.pathname = `/${database}`;

        return url.toString();
    };

    async function exists(name: string): Promise<boolean> {
        const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);

        return (found.rowCount ?? 0) > 0;
    }

    async function ownerOf(name: string): Promise<string | undefined> {
        const found = await admin.query<{ owner: string }>(
            'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = $1',
            [name],
        );

        return found.rows[0]?.owner;
    }

    /** Create `database` as `roles.migrator`, `OWNER roles.owner` — the runners' per-PR shape. */
    async function createAsMigrator(roles: DatabaseRoles, database: string): Promise<void> {
        const migrator = new pg.Client({ connectionString: urlFor(roles.migrator, 'postgres') });

        await migrator.connect();

        try {
            await migrator.query(`CREATE DATABASE "${database}" OWNER "${roles.owner}"`);
        } finally {
            await migrator.end();
        }
    }

    async function cleanUp(): Promise<void> {
        for (const database of [...OWNED, APP_OWNED]) {
            await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
        }

        for (const role of [...Object.values(FOOD), ...Object.values(RECIPE), MASTER]) {
            await admin.query(`DROP ROLE IF EXISTS "${role}"`);
        }
    }

    beforeAll(async () => {
        await cleanUp();
        await ensureStandInIamRole(admin);
        await admin.query(`CREATE ROLE ${MASTER} LOGIN NOSUPERUSER CREATEROLE CREATEDB PASSWORD '${PASSWORD}'`);
        await admin.query(`GRANT rds_iam TO ${MASTER} WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`);
        await admin.query(`GRANT pg_signal_backend TO ${MASTER}`);

        master = new pg.Pool({ connectionString: urlFor(MASTER, 'postgres'), max: 2 });

        // The REAL role model, applied by the stand-in master. `inherit-or-set`: vanilla PostgreSQL records the
        // stand-in's ADMIN as rows RDS holds without one (see dbBootstrap.integration.test.ts).
        for (const roles of [FOOD, RECIPE]) {
            await applyRoleModel(master, {
                roles,
                context: { master: MASTER, isProd: false, lockOutEdges: 'inherit-or-set' },
            });
            await admin.query(`ALTER ROLE "${roles.migrator}" PASSWORD '${PASSWORD}'`);
            await admin.query(`ALTER ROLE "${roles.app}" PASSWORD '${PASSWORD}'`);
        }
    });

    beforeEach(async () => {
        for (const database of [...OWNED, APP_OWNED]) {
            await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
        }

        await createAsMigrator(FOOD, OWNED_FOOD);
        await createAsMigrator(RECIPE, OWNED_RECIPES);
    });

    afterAll(async () => {
        await master?.end();
        await cleanUp();
        await admin.end();
    });

    it('drops the per-PR databases a MIGRATOR created OWNER <svc>_owner — through the master INHERITing the owner', async () => {
        expect(await ownerOf(OWNED_FOOD)).toBe(FOOD.owner);
        expect(await ownerOf(OWNED_RECIPES)).toBe(RECIPE.owner);

        const request = { action: 'drop', pr: OWNED_PR } as const;
        const outcome = await executeReap(master, planReap(await readPerPrCatalog(master), request), request);

        expect(outcome.dropped).toEqual([...OWNED]);

        for (const database of OWNED) {
            expect(await exists(database), database).toBe(false);
        }
    });

    it("⛔ FORCES the service role's open session — the master may terminate it through pg_signal_backend", async () => {
        // A fresh database still grants CONNECT to PUBLIC; the runner closes it on its first migration.
        const squatter = new pg.Pool({ connectionString: urlFor(FOOD.app, OWNED_FOOD), max: 1 });

        squatter.on('error', () => undefined);

        try {
            await squatter.query('SELECT 1');

            const request = { action: 'drop', pr: OWNED_PR } as const;

            await executeReap(master, planReap(await readPerPrCatalog(master), request), request);

            expect(await exists(OWNED_FOOD)).toBe(false);
        } finally {
            await squatter.end();
        }
    });

    it('⛔ NEGATIVE CONTROL: refuses an APP-owned database with 42501 and leaves it standing', async () => {
        // The pre-split shape: the service role owned its per-PR database. The master is not a member of the app
        // role (it must never be — the app holds rds_iam), so PostgreSQL refuses the drop. This is the failure the
        // superuser suite above cannot produce, and the reason the owner role exists.
        await admin.query(`CREATE DATABASE "${APP_OWNED}" OWNER "${FOOD.app}"`);

        const request = { action: 'drop', pr: APP_OWNED_PR } as const;
        const plan = planReap(await readPerPrCatalog(master), request);

        expect(plan.drop).toEqual([APP_OWNED]);
        await expect(executeReap(master, plan, request)).rejects.toMatchObject({ code: '42501' });
        expect(await exists(APP_OWNED)).toBe(true);
    });
});
