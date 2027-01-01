/**
 * The one reader of the Postgres error behind what a Drizzle statement threw, and the form of it that a log or an
 * error report may hold.
 *
 * Drizzle wraps the driver's error in a `DrizzleQueryError` whose `cause` is the `pg` `DatabaseError`. A DAL that
 * branches on a SQLSTATE, a constraint or Postgres's `detail` reads it through this function, so the unwrap and the
 * type check live once.
 */
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

/**
 * The Postgres error a statement threw, looked for on the error and then behind Drizzle's wrapper.
 *
 * @param error - What the statement threw.
 * @returns The driver's `DatabaseError`, or `undefined` for anything else. Pure.
 */
export function postgresErrorOf(error: unknown): DatabaseError | undefined {
    const cause = error instanceof DrizzleQueryError ? error.cause : error;

    return cause instanceof DatabaseError ? cause : undefined;
}

/**
 * What a log or an error report may say about a thrown value. A database refusal repeats the statement's values in its
 * `message` and `detail`, so for one the answer is a new error that holds the name, the code, the table, column and
 * constraint, the statement's text (places, no values) and the stack's frames, and no `cause`.
 *
 * @param error - What was thrown.
 * @returns The new error when a Drizzle or a Postgres error is in the `cause` chain, else `error` itself. Pure.
 */
export function reportableError(error: unknown): unknown {
    const chain = causeChainOf(error);
    const statement = chain.find((link) => link instanceof DrizzleQueryError);
    const refusal = chain.find((link) => link instanceof DatabaseError);
    const thrown = chain.at(0);

    if (thrown === undefined || (statement === undefined && refusal === undefined)) {
        return error;
    }

    const driver: unknown = refusal ?? statement?.cause;
    const facts = [
        fact('code', driver instanceof Error && 'code' in driver ? driver.code : undefined),
        fact('table', refusal?.table),
        fact('column', refusal?.column),
        fact('constraint', refusal?.constraint),
    ].filter((part) => part !== undefined);
    const message = [
        'Database statement failed',
        facts.length === 0 ? '' : ` (${facts.join(', ')})`,
        statement === undefined ? '' : `: ${statement.query}`,
    ].join('');
    const report = new Error(message);
    report.name = thrown.name;
    report.stack = `${thrown.name}: ${message}${framesOf(thrown)}`;

    return report;
}

/** The stack to log for a thrown value: {@link reportableError}'s, or the value as text. Pure. */
export function reportableStack(error: unknown): string {
    const report = reportableError(error);

    return report instanceof Error ? (report.stack ?? report.message) : String(report);
}

/** The error and each `cause` behind it, once each. */
function causeChainOf(error: unknown): Error[] {
    const chain = new Set<Error>();

    for (let link = error; link instanceof Error && !chain.has(link); link = link.cause) {
        chain.add(link);
    }

    return [...chain];
}

function fact(label: string, value: unknown): string | undefined {
    return typeof value === 'string' ? `${label} ${value}` : undefined;
}

/**
 * The stack below its `name: message` head. The head is cut at the message itself, never by a pattern over lines: a
 * value in the message can look like a frame. A message that the stack does not hold gives no frames.
 */
function framesOf(error: Error): string {
    const stack = error.stack ?? '';
    const at = stack.indexOf(error.message);

    if (at === -1) {
        return '';
    }

    const rest = stack.slice(at + error.message.length);
    const firstBreak = rest.indexOf('\n');

    return firstBreak === -1 ? '' : rest.slice(firstBreak);
}
