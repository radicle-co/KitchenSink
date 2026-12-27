/**
 * @module runDatabases — the databases and roles of ONE LOCAL e2e run, named by it and dropped by it.
 *
 * Several runs share one PostgreSQL server on a developer's machine. A fixed name makes two of them build, empty and
 * drop the same database. So each run mints a token in its global setup, every name it creates carries that token, and
 * its teardown drops exactly the names that carry it, whether the suites passed, failed or never started.
 *
 * ⛔ The token is the whole authority to drop. Nothing here looks for leftovers of another run: a database that looks
 * abandoned can belong to a run that is between two connections.
 *
 * ⚠️ A run killed with SIGKILL drops nothing. Its names start their token with the Unix time in seconds, so a person
 * can see how old they are.
 *
 * DESIGN PATTERN: Bracket (scoped resource) — {@link withRunDatabases} acquires the token and releases what it names.
 */
import { randomInt } from 'node:crypto';

import pg from 'pg';

import { adminServerUrl } from './adminServer.js';

/** Where the token lives: the global setup writes it, and vitest's workers inherit it. */
export const RUN_TOKEN_VARIABLE = 'KITCHENSINK_E2E_RUN_TOKEN';

/** The suffix a disposable database's name must carry. */
export const DISPOSABLE_DATABASE_NAME_SUFFIX = '_test';

/** Ten digits of Unix seconds and six random ones. Digits only, so a per-PR name built from it is a real one. */
const RUN_TOKEN = /^[0-9]{16}$/u;

/** PostgreSQL cuts a longer identifier short without an error, which would cut the token off. */
const MAX_IDENTIFIER_LENGTH = 63;

/** Raised when a database about to be created does not carry this run's token. */
export class UnownedDatabaseNameError extends Error {
    public constructor(database: string) {
        super(
            `refusing to create '${database}': its name does not carry this run's token, so another run on this server ` +
                `can be using it. Name it with runDatabaseName('<suite>') or runUniqueName('<prefix>').`,
        );
        this.name = 'UnownedDatabaseNameError';
        Object.setPrototypeOf(this, UnownedDatabaseNameError.prototype);
    }
}

/**
 * Type guard for {@link UnownedDatabaseNameError}.
 *
 * @param error - Anything thrown.
 * @returns Whether it is the refusal.
 */
export function isUnownedDatabaseNameError(error: unknown): error is UnownedDatabaseNameError {
    return error instanceof UnownedDatabaseNameError;
}

/**
 * A new run's token.
 *
 * @returns Sixteen digits.
 * @sideEffect Reads the clock and the system's random source.
 */
export function mintRunToken(): string {
    const seconds = Math.floor(Date.now() / 1000);

    return `${String(seconds)}${String(randomInt(1_000_000)).padStart(6, '0')}`;
}

/**
 * This run's token.
 *
 * ⚠️ Call it, or a function that names something, only once the global setup has started: not at the top level of a
 * module that `globalSetup.ts` imports.
 *
 * @returns The token.
 * @throws {Error} when the tier's global setup is not {@link withRunDatabases}.
 * @sideEffect Reads the environment.
 */
export function runToken(): string {
    const token = process.env[RUN_TOKEN_VARIABLE] ?? '';

    if (!RUN_TOKEN.test(token)) {
        throw new Error(
            "this run has no token, so its databases cannot be told from another run's: the tier's globalSetup must " +
                'export `setup = withRunDatabases(…)`',
        );
    }

    return token;
}

/**
 * A role's name, or a database's where the code under test accepts only its own shape (`kitchensink_food_pr_…`).
 *
 * @param prefix - What it is for.
 * @returns `<prefix>_<token>`.
 * @throws {Error} when the run has no token, or PostgreSQL would cut the name short.
 * @sideEffect Reads the environment.
 */
export function runUniqueName(prefix: string): string {
    return withinLimit(`${prefix}_${runToken()}`);
}

/**
 * The name of a throwaway database.
 *
 * @param suite - The tier or suite it belongs to, for example `food_e2e`.
 * @returns `<suite>_<token>_test`.
 * @throws {Error} when the run has no token, or PostgreSQL would cut the name short.
 * @sideEffect Reads the environment.
 */
export function runDatabaseName(suite: string): string {
    return withinLimit(`${suite}_${runToken()}${DISPOSABLE_DATABASE_NAME_SUFFIX}`);
}

/** `name`, refused when PostgreSQL would cut it short. Pure. */
function withinLimit(name: string): string {
    if (Buffer.byteLength(name) > MAX_IDENTIFIER_LENGTH) {
        throw new Error(`'${name}' is longer than the ${String(MAX_IDENTIFIER_LENGTH)} bytes PostgreSQL keeps`);
    }

    return name;
}

/**
 * Refuse to create a database that is not this run's.
 *
 * @param database - The name about to be created.
 * @throws {UnownedDatabaseNameError} when it does not carry the token.
 * @sideEffect Reads the environment.
 */
export function assertRunOwnsDatabase(database: string): void {
    const token = process.env[RUN_TOKEN_VARIABLE] ?? '';

    if (!RUN_TOKEN.test(token) || !database.includes(token)) {
        throw new UnownedDatabaseNameError(database);
    }
}

/**
 * A LOCAL e2e tier's vitest global setup: `export const setup = withRunDatabases(async () => { … })`.
 *
 * The token is always new. One inherited from the environment belongs to the run that set it.
 *
 * @param prepare - What the tier builds before its suites. It may name this run's databases.
 * @returns The global setup. It returns the teardown that vitest runs after the suites, failed ones included.
 */
export function withRunDatabases(
    prepare: () => Promise<void> = async () => undefined,
): () => Promise<() => Promise<void>> {
    return async () => {
        const token = mintRunToken();

        process.env[RUN_TOKEN_VARIABLE] = token;

        try {
            await prepare();
        } catch (error) {
            // Vitest gets no teardown from a setup that throws. The setup's error is the one to report.
            await dropRunDatabases(token).catch((dropError: unknown) => {
                console.error(`could not drop the databases of run ${token}:`, dropError);
            });

            throw error;
        }

        return async () => dropRunDatabases(token);
    };
}

/**
 * Drop every database, then every role, whose name carries `token`.
 *
 * `strpos`, not `LIKE`, in which `_` matches any character. The roles go in ONE statement: PostgreSQL then resolves the
 * memberships they granted each other, whatever the order.
 *
 * @param token - The run's token.
 * @sideEffect Drops databases and roles on the admin server.
 */
async function dropRunDatabases(token: string): Promise<void> {
    const superuser = new pg.Client({ connectionString: adminServerUrl() });

    await superuser.connect();

    try {
        const databases = await superuser.query<{ name: string }>(
            'SELECT datname AS name FROM pg_database WHERE strpos(datname, $1) > 0',
            [token],
        );

        for (const { name } of databases.rows) {
            await superuser.query(`DROP DATABASE IF EXISTS ${pg.escapeIdentifier(name)} WITH (FORCE)`);
        }

        const roles = await superuser.query<{ name: string }>(
            'SELECT rolname AS name FROM pg_roles WHERE strpos(rolname, $1) > 0',
            [token],
        );

        if (roles.rows.length > 0) {
            await superuser.query(`DROP ROLE ${roles.rows.map(({ name }) => pg.escapeIdentifier(name)).join(', ')}`);
        }
    } finally {
        await superuser.end();
    }
}
