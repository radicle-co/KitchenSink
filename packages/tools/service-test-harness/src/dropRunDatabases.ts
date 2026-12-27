/**
 * @module dropRunDatabases — drops what ONE LOCAL e2e run created, by its token (`runDatabases.ts`): its databases and
 * roles here, and its queues, buckets and tables through `dropRunLocalStack.ts`.
 *
 * Run as a program, it finishes the job of a run that was interrupted: vitest exits at once on Ctrl-C or SIGTERM, and
 * an exiting process cannot wait for a server. `runDatabases.ts` starts it then. A person can run it for a leftover:
 *
 *     DATABASE_ADMIN_URL=<loopback server> node packages/tools/service-test-harness/src/dropRunDatabases.ts <token>
 *
 * Name the LocalStack services after the token (`<token> s3 sqs dynamodb`) to delete there too, on `AWS_ENDPOINT_URL`.
 *
 * It imports through the package's `#` map, because plain Node loads it.
 */
import pg from 'pg';

import { adminServerUrl } from '#adminServer';
import { dropRunLocalStack, isLocalStackService, type LocalStackService } from '#dropRunLocalStack';

/** Ten digits of Unix seconds and six random ones. Digits only, so a per-PR name built from it is a real one. */
export const RUN_TOKEN = /^\d{16}$/u;

/**
 * Drop every database, then every role, whose name carries `token`.
 *
 * `strpos`, not `LIKE`, in which `_` matches any character. The roles go in ONE statement: PostgreSQL then resolves the
 * memberships they granted each other, whatever the order. One refused drop does not stop the others.
 *
 * @param token - The run's token.
 * @throws {AggregateError} naming what could not be dropped.
 * @sideEffect Drops databases and roles on the admin server.
 */
async function dropRunDatabases(token: string): Promise<void> {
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

/**
 * Drop everything of one run. A server that fails does not stop the drop on the other.
 *
 * @param token - The run's token.
 * @param localStack - The LocalStack services to delete from.
 * @throws {Error} when `token` is not a whole token, which could match another run's names.
 * @throws {AggregateError} naming what could not be dropped.
 * @sideEffect Drops databases and roles on the admin server, and queues, buckets and tables on LocalStack.
 */
export async function dropRun(token: string, localStack: readonly LocalStackService[]): Promise<void> {
    if (!RUN_TOKEN.test(token)) {
        throw new Error(`refusing to drop by '${token}': it is not a whole run token`);
    }

    const drops = await Promise.allSettled([dropRunDatabases(token), dropRunLocalStack(token, localStack)]);
    const failures = drops.flatMap((drop) => (drop.status === 'rejected' ? [drop.reason as unknown] : []));

    if (failures.length > 0) {
        throw new AggregateError(failures, failures.join('; '));
    }
}

if (import.meta.main) {
    const [token = '', ...services] = process.argv.slice(2);
    const unknown = services.filter((service) => !isLocalStackService(service));

    if (unknown.length > 0) {
        throw new Error(`cannot delete from ${unknown.join(', ')}: this program knows s3, sqs and dynamodb`);
    }

    await dropRun(token, services.filter(isLocalStackService));
}
