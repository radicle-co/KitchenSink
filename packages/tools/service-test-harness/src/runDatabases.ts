/**
 * @module runDatabases — the databases, roles, queues, buckets and tables of ONE LOCAL e2e run, named by it and dropped
 * by it.
 *
 * Several runs share one PostgreSQL server and one LocalStack on a developer's machine. A fixed name makes two of them
 * build, empty and drop the same database, or take each other's messages. So each run mints a token in its global setup, every name it creates carries that token, and
 * its teardown drops exactly the names that carry it, whether the suites passed, failed or never started.
 *
 * ⛔ The token is the whole authority to drop. Nothing here looks for leftovers of another run: a name that looks
 * abandoned can belong to a run that is between two connections.
 *
 * An interrupted run (Ctrl-C, SIGTERM) leaves the drop to a process of its own, `dropRunDatabases.ts`.
 *
 * ⚠️ A run killed with SIGKILL drops nothing. The setup prints the token, and that same program drops a leftover by it.
 * The token starts with the Unix time in seconds, which shows how old a leftover is.
 *
 * DESIGN PATTERN: Bracket (scoped resource) — {@link withRunDatabases} acquires the token and releases what it names.
 */
import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { dropRun, RUN_TOKEN } from './dropRunDatabases.js';
import type { LocalStackService } from './dropRunLocalStack.js';

/** Where the token lives: the global setup writes it, and vitest's workers inherit it. */
export const RUN_TOKEN_VARIABLE = 'KITCHENSINK_E2E_RUN_TOKEN';

/** The suffix a disposable database's name must carry. */
export const DISPOSABLE_DATABASE_NAME_SUFFIX = '_test';

/** PostgreSQL cuts a longer identifier short without an error, which would cut the token off. */
const MAX_IDENTIFIER_LENGTH = 63;

/** What S3 accepts as a bucket's name, less the dots. SQS and DynamoDB accept all of it. */
const RESOURCE_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/u;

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

/**
 * The name of a queue, a bucket or a DynamoDB table on LocalStack. The tier's global setup must name the service in
 * {@link withRunDatabases}, or nothing deletes it.
 *
 * @param prefix - What it is for, for example `recipe-parse-line`.
 * @returns `<prefix>-<token>`. The same prefix gives the same name for the whole run.
 * @throws {Error} when the run has no token, or S3 would refuse the name.
 * @sideEffect Reads the environment.
 */
export function runResourceName(prefix: string): string {
    const name = `${prefix}-${runToken()}`;

    if (prefix === '' || !RESOURCE_NAME.test(name)) {
        throw new Error(`'${name}' is not 3 to 63 lower-case letters, digits and hyphens, which is what S3 accepts`);
    }

    return name;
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
 * @throws {Error} when the run has no token.
 * @sideEffect Reads the environment.
 */
export function assertRunOwnsDatabase(database: string): void {
    if (!database.includes(runToken())) {
        throw new UnownedDatabaseNameError(database);
    }
}

/**
 * A LOCAL e2e tier's vitest global setup: `export const setup = withRunDatabases(async () => { … })`.
 *
 * The token is always new. One inherited from the environment belongs to the run that set it.
 *
 * @param prepare - What the tier builds before its suites. It may name what this run creates.
 * @param localStack - The LocalStack services the tier creates something on.
 * @returns The global setup. It returns the teardown that vitest runs after the suites, failed ones included.
 * @sideEffect The setup writes the token to the environment and prints it. The teardown drops what carries it.
 */
export function withRunDatabases(
    prepare: () => Promise<void> = () => Promise.resolve(),
    localStack: readonly LocalStackService[] = [],
): () => Promise<() => Promise<void>> {
    return async () => {
        const token = mintRunToken();

        process.env[RUN_TOKEN_VARIABLE] = token;
        console.info(
            `everything this run creates carries the token ${token}. If it is killed, drop what it left with: ` +
                `dropRunDatabases.ts ${[token, ...localStack].join(' ')}`,
        );

        const dropInItsOwnProcess = (): void => {
            startDropping(token, localStack);
        };

        const drop = async (): Promise<void> => {
            await dropRun(token, localStack);
            // Only now: an interrupt during the drop still needs the other process.
            process.off('exit', dropInItsOwnProcess);
        };

        process.once('exit', dropInItsOwnProcess);

        try {
            await prepare();
        } catch (error) {
            // Vitest gets no teardown from a setup that throws. The setup's error is the one to report.
            await drop().catch((dropError: unknown) => {
                console.error(`could not drop everything of run ${token}:`, dropError);
            });

            throw error;
        }

        return async () => {
            try {
                await drop();
            } catch (error) {
                // Vitest only logs a teardown that throws, so without this a run that leaks would still pass.
                process.exitCode = 1;

                throw error;
            }
        };
    };
}

/**
 * Start the drop in a process that outlives this one, which is exiting and can wait for nothing.
 *
 * @param token - The run's token.
 * @param localStack - The LocalStack services to delete from.
 * @sideEffect Starts a detached process.
 */
function startDropping(token: string, localStack: readonly LocalStackService[]): void {
    const program = fileURLToPath(new URL('./dropRunDatabases.ts', import.meta.url));

    spawn(process.execPath, [program, token, ...localStack], { detached: true, stdio: 'ignore' }).unref();
}
