/**
 * `postgresErrorOf` — the one reader of the Postgres error behind what a Drizzle statement threw.
 *
 * Drizzle wraps the driver's error in a `DrizzleQueryError` whose `cause` is the `pg` `DatabaseError`. A DAL that
 * reads a SQLSTATE, constraint or detail must look through that wrapper, and must not mistake some other error that
 * happens to carry a `code` for a database refusal.
 */
import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

import { postgresErrorOf, reportableError, reportableStack } from '../postgresError.js';

/** A driver error as `pg` raises it for a foreign-key refusal. */
function foreignKeyRefusal(): DatabaseError {
    return Object.assign(new DatabaseError('violates foreign key constraint', 0, 'error'), {
        code: '23503',
        constraint: 'ingredients_food_lookup_id_fkey',
    });
}

describe('postgresErrorOf', () => {
    it('reads the driver error through Drizzle’s wrapper', () => {
        const refusal = foreignKeyRefusal();

        expect(postgresErrorOf(new DrizzleQueryError('insert into "ingredients"', [], refusal))).toBe(refusal);
    });

    it('reads a driver error thrown bare', () => {
        const refusal = foreignKeyRefusal();

        expect(postgresErrorOf(refusal)).toBe(refusal);
    });

    it('⛔ answers undefined for another error that merely carries a code', () => {
        const lookalike = Object.assign(new Error('not a database refusal'), { code: '23503' });

        expect(postgresErrorOf(lookalike)).toBeUndefined();
        expect(postgresErrorOf(new DrizzleQueryError('select 1', [], lookalike))).toBeUndefined();
    });

    it('answers undefined for a wrapper with no cause, and for a thrown non-error', () => {
        expect(postgresErrorOf(new DrizzleQueryError('select 1', []))).toBeUndefined();
        expect(postgresErrorOf('boom')).toBeUndefined();
        expect(postgresErrorOf(null)).toBeUndefined();
    });
});

/** A word that stands for the cook's own text: it must appear nowhere in a report. */
const MARKER = 'zanzibar-quince';

const INSERT = 'insert into "recipes" ("title") values ($1)';

/** A real driver error, with the statement's values repeated in its `message` and `detail`, as Postgres does. */
function checkViolation(): DatabaseError {
    return Object.assign(new DatabaseError(`new row "${MARKER}" violates check constraint`, 0, 'error'), {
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

describe('reportableError', () => {
    it('keeps the name, SQLSTATE, table, column, constraint, statement and our frames', () => {
        const thrown = new DrizzleQueryError(INSERT, [MARKER], checkViolation());
        const report = reportableError(thrown);

        expect(report).toBeInstanceOf(Error);
        expect(report).toMatchObject({
            name: 'Error',
            message:
                'Database statement failed (code 23514, table recipes, column title, constraint recipes_title_check): ' +
                INSERT,
        });
        expect(reportableStack(thrown)).toContain('postgresError.test.ts');
        expect(everyWordOf(report)).not.toContain(MARKER);
    });

    it.each([
        ['a bare driver error', checkViolation()],
        ['one behind two causes', new Error(MARKER, { cause: new Error(MARKER, { cause: checkViolation() }) })],
        ['a value that looks like a frame', new DrizzleQueryError(INSERT, [`x\n    at ${MARKER}`])],
    ])('keeps no value of %s', (_case, thrown) => {
        expect(everyWordOf(reportableError(thrown))).not.toContain(MARKER);
        expect(reportableStack(thrown)).not.toContain(MARKER);
    });

    it('names the driver’s code of a statement that never reached Postgres', () => {
        const refused = Object.assign(new Error(MARKER), { code: 'ECONNREFUSED' });

        expect(reportableError(new DrizzleQueryError('select 1', [], refused))).toMatchObject({
            message: 'Database statement failed (code ECONNREFUSED): select 1',
        });
    });

    it('finds the frames of an error that was renamed after its stack was taken', () => {
        const thrown = new DrizzleQueryError(INSERT, [MARKER]);
        thrown.name = 'RenamedError';

        expect(reportableStack(thrown)).toContain('RenamedError: Database statement failed');
        expect(reportableStack(thrown)).toContain('postgresError.test.ts');
        expect(reportableStack(thrown)).not.toContain(MARKER);
    });

    it('gives no frames rather than a stack whose head it cannot find', () => {
        const thrown = new DrizzleQueryError(INSERT, [MARKER]);
        // Reading the stack fixes its head.
        expect(thrown.stack).toContain(MARKER);
        thrown.message = 'changed after the stack was taken';

        expect(reportableStack(thrown)).toBe(`Error: Database statement failed: ${INSERT}`);
        expect(reportableStack(thrown)).not.toContain(MARKER);
    });

    it('says no more than it knows', () => {
        expect(reportableError(new DrizzleQueryError('select 1', [], new Error('x')))).toMatchObject({
            message: 'Database statement failed: select 1',
        });
        expect(reportableError(checkViolation())).toMatchObject({
            message:
                'Database statement failed (code 23514, table recipes, column title, constraint recipes_title_check)',
        });

        const stackless = new Error('no stack');
        delete stackless.stack;

        expect(reportableStack(stackless)).toBe('no stack');
    });

    it.each([
        ['ends at its head', '', ''],
        ['has text after the message on its head line', ' trailing\n    at frame', '\n    at frame'],
    ])('keeps only the lines below the head of a stack that %s', (_case, after, frames) => {
        const thrown = new DrizzleQueryError('select 1', []);
        thrown.stack = `Error: ${thrown.message}${after}`;

        expect(reportableStack(thrown)).toBe(`Error: Database statement failed: select 1${frames}`);
    });

    it('ends on a cause chain that loops', () => {
        const looped = new Error('looped');
        looped.cause = looped;

        expect(reportableError(looped)).toBe(looped);
    });

    it('hands back every other value as it is', () => {
        const plain = new Error('not a statement');

        expect(reportableError(plain)).toBe(plain);
        expect(reportableError('boom')).toBe('boom');
        expect(reportableStack(plain)).toBe(plain.stack);
        expect(reportableStack('boom')).toBe('boom');
    });
});
