/**
 * @module dropRunDatabases — drops the databases and roles of ONE LOCAL e2e run, by its token (`runDatabases.ts`).
 *
 * Run as a program, it finishes the job of a run that was interrupted: vitest exits at once on Ctrl-C or SIGTERM, and
 * an exiting process cannot wait for a database. `runDatabases.ts` starts it then. A person can run it for a leftover:
 *
 *     DATABASE_ADMIN_URL=<loopback server> node packages/tools/service-test-harness/src/dropRunDatabases.ts <token>
 *
 * It imports through the package's `#` map, because plain Node loads it.
 */
import pg from 'pg';

import { adminServerUrl } from '#adminServer';

/** Ten digits of Unix seconds and six random ones. Digits only, so a per-PR name built from it is a real one. */
export const RUN_TOKEN = /^[0-9]{16}$/u;

/**
 * Drop every database, then every role, whose name carries `token`.
 *
 * `strpos`, not `LIKE`, in which `_` matches any character. The roles go in ONE statement: PostgreSQL then resolves the
 * memberships they granted each other, whatever the order. One refused drop does not stop the others.
 *
 * @param token - The run's token.
 * @throws {Error} when it is not a whole token, which could match another run's names.
 * @throws {AggregateError} naming what could not be dropped.
 * @sideEffect Drops databases and roles on the admin server.
 */
export async function dropRunDatabases(token: string): Promise<void> {
    if (!RUN_TOKEN.test(token)) {
        throw new Error(`refusing to drop by '${token}': it is not a whole run token`);
    }

    const superuser = new pg.Client({ connectionString: adminServerUrl() });
    const refused: unknown[] = [];

    /** The names `sql` selects, quoted for a statement. */
    const named = async (sql: string): Promise<readonly string[]> =>
        (await superuser.query<{ name: string }>(sql, [token])).rows.map(({ name }) => pg.escapeIdentifier(name));

    await superuser.connect();

    try {
        const databases = await named('SELECT datname AS name FROM pg_database WHERE strpos(datname, $1) > 0');

        for (const database of databases) {
            await superuser
                .query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`)
                .catch((error: unknown) => refused.push(error));
        }

        const roles = await named('SELECT rolname AS name FROM pg_roles WHERE strpos(rolname, $1) > 0');

        if (roles.length > 0) {
            await superuser
                .query(`DROP ROLE IF EXISTS ${roles.join(', ')}`)
                .catch((error: unknown) => refused.push(error));
        }
    } finally {
        await superuser.end();
    }

    if (refused.length > 0) {
        throw new AggregateError(refused, `run ${token} left databases or roles behind: ${refused.join('; ')}`);
    }
}

if (import.meta.main) {
    await dropRunDatabases(process.argv[2] ?? '');
}
