/**
 * What a log or an error report may say about a thrown value. It reads a database error by its SHAPE, so this package
 * depends on neither the ORM nor the driver.
 */

/** A failed statement as the ORM raises it. */
type FailedStatement = Error & { readonly query: string };

/** A refusal as the database driver raises it. */
type Refusal = Error & {
    readonly code: string;
    readonly table?: unknown;
    readonly column?: unknown;
    readonly constraint?: unknown;
};

/**
 * For a failed database statement the answer is a new error that holds the name, the code, the table, column and
 * constraint, the statement's text (places, no values) and the stack's frames: no values, no `detail` and no `cause`.
 *
 * @param error - What was thrown.
 * @returns The new error when a failed statement or a refusal is in the `cause` chain, else `error` itself. Pure.
 */
export function reportableError(error: unknown): unknown {
    const chain = causeChainOf(error);
    const statement = chain.find(isFailedStatement);
    const refusal = chain.find(isRefusal);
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

function isFailedStatement(link: Error): link is FailedStatement {
    return 'query' in link && typeof link.query === 'string' && 'params' in link && Array.isArray(link.params);
}

/** A severity and a five-character SQLSTATE. */
function isRefusal(link: Error): link is Refusal {
    return (
        'severity' in link &&
        typeof link.severity === 'string' &&
        'code' in link &&
        typeof link.code === 'string' &&
        /^[0-9A-Z]{5}$/u.test(link.code)
    );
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
