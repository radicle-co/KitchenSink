/**
 * `reportableError` and the renderers that start with it: a failed database statement is written without its values.
 * The errors are built by shape, because this package imports neither the ORM nor the driver.
 */
import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import { renderLogAttributes, renderThrowable } from '../logAttributes.js';
import { reportableError } from '../reportableError.js';

const MARKER = 'zanzibar-quince';
const INSERT = 'insert into "recipes" ("title") values ($1)';

/** The shape the ORM raises around a failed statement. */
function failedStatement(params: readonly unknown[], cause?: unknown): Error {
    return Object.assign(new Error(`Failed query: ${INSERT}\nparams: ${params.join()}`, { cause }), {
        query: INSERT,
        params,
    });
}

/** The shape the driver raises for a refusal, with the value repeated as Postgres repeats it. */
function checkViolation(): Error {
    return Object.assign(new Error(`new row violates check constraint: ${MARKER}`), {
        severity: 'ERROR',
        code: '23514',
        detail: `Failing row contains (${MARKER}).`,
        where: `COPY recipes, line 1: "${MARKER}"`,
        table: 'recipes',
        column: 'title',
        constraint: 'recipes_title_check',
    });
}

/** Everything a sink could read off the value, hidden properties included. */
function everyWordOf(value: unknown): string {
    return inspect(value, { depth: Infinity, showHidden: true });
}

/** The stack of the answer for a thrown value. */
function stackOf(thrown: unknown): string {
    const report = reportableError(thrown);

    return report instanceof Error ? (report.stack ?? '') : '';
}

describe('reportableError', () => {
    it('keeps the name, SQLSTATE, table, column, constraint, statement and our frames', () => {
        const thrown = failedStatement([MARKER], checkViolation());
        const report = reportableError(thrown);

        expect(report).toMatchObject({
            name: 'Error',
            message:
                'Database statement failed (code 23514, table recipes, column title, constraint recipes_title_check): ' +
                INSERT,
        });
        expect(stackOf(thrown)).toContain('reportableError.test.ts');
        expect(everyWordOf(report)).not.toContain(MARKER);
    });

    it('names the code and the place of a bare refusal', () => {
        expect(reportableError(checkViolation())).toMatchObject({
            message:
                'Database statement failed (code 23514, table recipes, column title, constraint recipes_title_check)',
        });
    });

    it.each([
        ['a bare driver error', checkViolation()],
        ['one behind two causes', new Error(MARKER, { cause: new Error(MARKER, { cause: checkViolation() }) })],
        ['a value that looks like a frame', failedStatement([`x\n    at ${MARKER}`])],
    ])('keeps no value of %s', (_case, thrown) => {
        expect(everyWordOf(reportableError(thrown))).not.toContain(MARKER);
    });

    it('names the driver’s code of a statement that never reached Postgres', () => {
        const refused = Object.assign(new Error(MARKER), { code: 'ECONNREFUSED' });

        expect(reportableError(failedStatement([], refused))).toMatchObject({
            message: `Database statement failed (code ECONNREFUSED): ${INSERT}`,
        });
    });

    it('finds the frames of an error that was renamed after its stack was taken', () => {
        const thrown = failedStatement([MARKER]);
        thrown.name = 'RenamedError';

        expect(stackOf(thrown)).toContain('RenamedError: Database statement failed');
        expect(stackOf(thrown)).toContain('reportableError.test.ts');
        expect(stackOf(thrown)).not.toContain(MARKER);
    });

    it('gives no frames rather than a stack whose head it cannot find', () => {
        const thrown = failedStatement([MARKER]);
        // Reading the stack fixes its head.
        expect(thrown.stack).toContain(MARKER);
        thrown.message = 'changed after the stack was taken';

        expect(stackOf(thrown)).toBe(`Error: Database statement failed: ${INSERT}`);
        expect(stackOf(thrown)).not.toContain(MARKER);
    });

    it('says no more than it knows', () => {
        expect(reportableError(failedStatement([], new Error('x')))).toMatchObject({
            message: `Database statement failed: ${INSERT}`,
        });

        const stackless = failedStatement([MARKER]);
        delete stackless.stack;

        expect(stackOf(stackless)).toBe(`Error: Database statement failed: ${INSERT}`);
    });

    it.each([
        ['ends at its head', '', ''],
        ['has text after the message on its head line', ' trailing\n    at frame', '\n    at frame'],
    ])('keeps only the lines below the head of a stack that %s', (_case, after, frames) => {
        const thrown = failedStatement([]);
        thrown.stack = `Error: ${thrown.message}${after}`;

        expect(stackOf(thrown)).toBe(`Error: Database statement failed: ${INSERT}${frames}`);
    });

    it('ends on a cause chain that loops', () => {
        const looped = new Error('looped');
        looped.cause = looped;

        expect(reportableError(looped)).toBe(looped);
    });

    it.each([
        ['an ordinary error', new Error('not a statement')],
        ['an error with only a code', Object.assign(new Error('connect refused'), { code: 'ECONNREFUSED' })],
        ['an error with a query and no params', Object.assign(new Error('bad address'), { query: 'page=2' })],
        [
            'a severity and a longer code',
            Object.assign(new Error('too long'), { severity: 'ERROR', code: 'E_TOO_LONG' }),
        ],
        ['a severity that is no text', Object.assign(new Error('broken pipe'), { severity: 40, code: 'EPIPE' })],
        ['a code that is no text', Object.assign(new Error('odd'), { severity: 'ERROR', code: 12345 })],
        ['params that are no list', Object.assign(new Error('bad address'), { query: 'page=2', params: 'v' })],
        ['a query that is no text', Object.assign(new Error('bad address'), { query: { page: 2 }, params: [] })],
        ['a text', 'boom'],
    ])('hands back %s as it is', (_case, thrown) => {
        expect(reportableError(thrown)).toBe(thrown);
    });
});

/** A failed statement with `depth` errors wrapped around it. */
function wrapped(depth: number): Error {
    let error = failedStatement([MARKER], checkViolation());

    for (let level = 0; level < depth; level += 1) {
        error = new Error(`level ${String(level)}`, { cause: error });
    }

    return error;
}

describe('the renderers write a failed statement without its values', () => {
    it.each([0, 1, 3])('renderThrowable, %i causes deep', (depth) => {
        const rendered = renderThrowable(wrapped(depth));

        expect(rendered).toContain('recipes_title_check');
        expect(rendered).not.toContain(MARKER);
    });

    it('renderLogAttributes, for an error in the bag', () => {
        const rendered = JSON.stringify(renderLogAttributes({ error: wrapped(0) }));

        expect(rendered).toContain('recipes_title_check');
        expect(rendered).not.toContain(MARKER);
    });

    it('renderThrowable keeps the cause of an ordinary error', () => {
        expect(renderThrowable(new Error('outer', { cause: new Error('inner fault') }))).toContain('inner fault');
    });
});
