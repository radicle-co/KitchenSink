/**
 * A paste create over the REAL HTTP pipeline, with the database MOCKED (`docs/CODING_STANDARDS.md` §7.1a): the real
 * auth, zod pipe, import service, header and item repositories and exception filter, over a recording stand-in for the
 * Drizzle client, so a case can say which statements reached the database.
 *
 * What it pins:
 *
 *  - A closed switch is `403` before any statement, and a create without the word is untouched by it.
 *  - The channel is written on the insert only, and a second create of one id with the other channel is `409`,
 *    whatever stage the held item has reached.
 *  - A paste is one recipe: more is refused before any statement.
 *  - A paste's header is written in the same transaction as its item.
 *
 * What the real database does with the transaction is the LOCAL e2e tier's: `tests/e2e/import/importPaste.e2e.test.ts`.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PASTE_IMPORT_SCOPE } from '@kitchensink/recipe-core';
import { recipeApiErrorSchema } from '@kitchensink/schema-recipe';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { DrizzleProvider } from '../../../src/database/database.module.js';
import { recipeImportItems, recipeImports } from '../../../src/database/schema/recipeImports.js';
import { IMPORT_ID, makeImportView } from '../../../src/import/__fixtures__/importFixtures.js';
import { IMPORT_PASTE_MODE } from '../../../src/import/import.tokens.js';
import { ImportViewBuilder } from '../../../src/import/importView.builder.js';
import { generateClerkKeypair, mintToken } from '../../../tests/support/jwt.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const COOK = '01JIMPORTPASTECOOK0000001';
const AZP = 'https://recipes.example.com';
const BASE = '/api/v1/import';
const keypair = generateClerkKeypair();
const savedEnv: Record<string, string | undefined> = {};

interface Statement {
    readonly op: 'begin' | 'commit' | 'rollback' | 'insert' | 'select' | 'update' | 'delete' | 'execute';
    readonly table?: unknown;
    readonly values?: Record<string, unknown>;
    /** The outermost transaction whose handle sent it; absent for the client itself. */
    readonly transaction?: number;
}

const statements: Statement[] = [];
let header: Record<string, unknown> | undefined;
let held: Record<string, unknown>[] = [];
let transactions = 0;

/** A held item row as the database answers it, with the columns the insert leaves to their defaults. */
function heldRow(values: Record<string, unknown>): Record<string, unknown> {
    return { stage: 'received', review: 'pending', visibility: null, refusal: null, heldReason: null, ...values };
}

/** The rows a `select` of `table` answers. */
function rowsOf(table: unknown, asksRow: boolean): unknown[] {
    if (table === recipeImportItems) {
        return held;
    }

    if (table !== recipeImports || header === undefined) {
        return [];
    }

    return asksRow ? [{ row: header, createdAtIso: '2026-10-27T12:00:00.000000Z' }] : [header];
}

/** Rows that answer a plain `await` and a locking `.for()`. */
function answer(rows: unknown[]) {
    return Object.assign(Promise.resolve(rows), { for: () => Promise.resolve(rows) });
}

/** Store an inserted row, and answer as the insert does: awaited, or asked which rows it created. */
function inserted(table: unknown, values: Record<string, unknown>) {
    let created: unknown[] = [];

    if (table === recipeImportItems) {
        held.push(heldRow(values));
    } else if (header === undefined) {
        const now = new Date();
        header = { ...values, cursorOrdinal: 0, reviewClosedAt: null, createdAt: now, updatedAt: now };
        created = [{ id: values['id'] }];
    }

    return Object.assign(Promise.resolve(), {
        onConflictDoNothing: () => ({ returning: () => Promise.resolve(created) }),
    });
}

/** A stand-in for the client, or for a transaction's handle: each statement says which of the two sent it. */
function handle(transaction?: number) {
    const record = (statement: Statement) =>
        statements.push({ ...statement, ...(transaction === undefined ? {} : { transaction }) });

    return {
        select: (fields?: Record<string, unknown>) => ({
            from: (table: unknown) => ({
                where: () => {
                    record({ op: 'select', table });

                    return answer(rowsOf(table, fields !== undefined && 'row' in fields));
                },
            }),
        }),
        insert: (table: unknown) => ({
            values: (values: Record<string, unknown>) => {
                record({ op: 'insert', table, values });

                return inserted(table, values);
            },
        }),
        update: (table: unknown) => ({
            set: (values: Record<string, unknown>) => ({
                where: () => {
                    record({ op: 'update', table, values });

                    return Promise.resolve();
                },
            }),
        }),
        delete: (table: unknown) => ({
            where: () => {
                record({ op: 'delete', table });

                return Object.assign(Promise.resolve(), { returning: () => Promise.resolve([{ id: IMPORT_ID }]) });
            },
        }),
        execute: () => {
            record({ op: 'execute' });

            return Promise.resolve({ rows: [{ bytes: '0' }] });
        },
        transaction: async (work: (tx: unknown) => Promise<unknown>): Promise<unknown> => {
            record({ op: 'begin' });
            const before = { header, held: [...held] };

            try {
                const result = await work(handle(transaction ?? ++transactions));
                record({ op: 'commit' });

                return result;
            } catch (error) {
                ({ header, held } = before);
                record({ op: 'rollback' });
                throw error;
            }
        },
    };
}

const database = handle();

const doubles = [
    { provide: DrizzleProvider, useValue: database },
    { provide: ImportViewBuilder, useValue: { build: () => Promise.resolve(makeImportView()) } },
];

/** The stage as it deploys (no switch value), and a stage that opens paste to the signed grant. */
let closed: BootedServiceApp;
let granted: BootedServiceApp;

beforeAll(async () => {
    for (const key of ['CLERK_JWT_KEY', 'CLERK_AUTHORIZED_PARTIES', 'RECIPE_DEV_AUTH_USER_ID', 'IMPORT_PASTE_MODE']) {
        savedEnv[key] = process.env[key];
    }

    delete process.env['RECIPE_DEV_AUTH_USER_ID'];
    delete process.env['IMPORT_PASTE_MODE'];
    process.env['CLERK_JWT_KEY'] = keypair.publicKeyPem;
    process.env['CLERK_AUTHORIZED_PARTIES'] = AZP;

    closed = await bootMockedRecipeApp({ doubles });
    granted = await bootMockedRecipeApp({ doubles: [...doubles, { provide: IMPORT_PASTE_MODE, useValue: 'granted' }] });
});

afterAll(async () => {
    await closed?.close();
    await granted?.close();

    for (const [key, value] of Object.entries(savedEnv)) {
        if (value === undefined) {
            delete process.env[key];
        } else {
            process.env[key] = value;
        }
    }
});

beforeEach(() => {
    statements.length = 0;
    header = undefined;
    held = [];
    transactions = 0;
});

interface Grants {
    readonly scopes?: readonly string[];
    readonly permissions?: readonly string[];
}

const GRANT: Grants = { scopes: [PASTE_IMPORT_SCOPE] };

async function call(app: BootedServiceApp, method: string, path: string, body?: unknown, grants: Grants = {}) {
    const token = mintToken(keypair.privateKeyPem, { sub: `user_${COOK}`, azp: AZP, externalId: COOK, ...grants });

    return fetch(`${app.baseUrl}${BASE}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

const recipe = { title: 'Pancakes', ingredientLines: ['2 cups flour'], steps: [{ instruction: 'Mix and cook.' }] };
const item = { ordinal: 0, recipe };
const bulk = { id: IMPORT_ID, expectedTotal: 1, matchMode: 'keepAsWritten', visibility: 'private', items: [item] };
const paste = { ...bulk, channel: 'paste' };

/** The writes of the item table and of the import's activity clock: what a refused replay must not send. */
function itemWrites() {
    return statements.filter(
        ({ op, table }) =>
            (table === recipeImportItems && op !== 'select') || (table === recipeImports && op === 'update'),
    );
}

const insertedItems = () => statements.filter((s) => s.op === 'insert' && s.table === recipeImportItems);

async function errorOf(response: Response) {
    return { status: response.status, ...recipeApiErrorSchema.parse(await response.json()) };
}

describe('the switch is asked at the create, before anything is written', () => {
    it('⛔ a stage with no value refuses a paste, the grant included, and sends no statement', async () => {
        const refused = await errorOf(await call(closed, 'POST', '', paste, GRANT));

        expect(refused).toMatchObject({
            status: 403,
            code: 'FORBIDDEN',
            details: { requiredScope: PASTE_IMPORT_SCOPE },
        });
        expect(statements).toEqual([]);
    });

    it('takes the same body without the word, as a bulk import', async () => {
        const { status } = await call(closed, 'POST', '', bulk);

        expect(status).toBe(201);
        expect(insertedItems().map((s) => s.values?.['channel'])).toEqual(['bulk']);
    });

    it('⛔ refuses a granted stage to a cook without the grant, and sends no statement', async () => {
        const refused = await errorOf(await call(granted, 'POST', '', paste, { scopes: ['recipes:import:public'] }));

        expect(refused.status).toBe(403);
        expect(statements).toEqual([]);
    });

    it.each([
        ['scopes', GRANT],
        ['permissions', { permissions: [PASTE_IMPORT_SCOPE] }],
    ])('takes a paste from a cook whose %s hold the grant', async (_where, grants) => {
        const { status } = await call(granted, 'POST', '', paste, grants);

        expect(status).toBe(201);
    });

    it('a paste made while the switch was open is still sent and deleted after it closes', async () => {
        await call(granted, 'POST', '', paste, GRANT);
        statements.length = 0;

        const sent = await call(closed, 'PUT', `/${IMPORT_ID}/items`, { items: [item] });
        const deleted = await call(closed, 'DELETE', `/${IMPORT_ID}`);

        expect([sent.status, deleted.status]).toEqual([200, 204]);
    });
});

describe('a paste is one item, written with its header', () => {
    it('writes the paste item at place 0 with its channel, and leaves the counters to their defaults', async () => {
        await call(granted, 'POST', '', paste, GRANT);

        expect(insertedItems()).toHaveLength(1);
        expect(insertedItems()[0]?.values).toMatchObject({ ordinal: 0, channel: 'paste' });
        expect(Object.keys(insertedItems()[0]?.values ?? {}).filter((key) => key.startsWith('public'))).toEqual([]);
    });

    it('⛔ writes the header inside the transaction that writes the item', async () => {
        await call(granted, 'POST', '', paste, GRANT);

        expect(statements[0]).toMatchObject({ op: 'begin' });
        expect(statements.at(-1)).toMatchObject({ op: 'commit' });
        expect(statements.filter(({ op }) => op === 'insert')).toMatchObject([
            { table: recipeImports, transaction: 1 },
            { table: recipeImportItems, transaction: 1 },
        ]);
    });

    it('a bulk create writes its header before its item transaction, as before', async () => {
        await call(granted, 'POST', '', bulk, GRANT);

        expect(statements[0]).toMatchObject({ op: 'insert', table: recipeImports });
    });

    it('a later request that stores the first item of a bulk import writes it as bulk', async () => {
        await call(granted, 'POST', '', bulk, GRANT);
        held = [];
        statements.length = 0;

        const { status } = await call(granted, 'PUT', `/${IMPORT_ID}/items`, { items: [item] });

        expect(status).toBe(200);
        expect(insertedItems().map((s) => s.values?.['channel'])).toEqual(['bulk']);
    });

    it.each([
        ['a total of 2', { ...paste, expectedTotal: 2 }],
        ['two items', { ...paste, expectedTotal: 2, items: [item, { ...item, ordinal: 1 }] }],
        ['an item past place 0', { ...paste, items: [{ ...item, ordinal: 1 }] }],
        ['a counter on the item', { ...paste, items: [{ ...item, publicAttempts: 0 }] }],
    ])('⛔ refuses a paste with %s before any statement', async (_name, body) => {
        const { status } = await call(granted, 'POST', '', body, GRANT);

        expect(status).toBe(400);
        expect(statements).toEqual([]);
    });

    it.each([
        ['an item past the one recipe', { items: [{ ...item, ordinal: 1 }] }],
        ['a counter', { items: [{ ...item, publicWriterCalls: 0 }] }],
    ])('⛔ a later request for items with %s is refused and writes nothing', async (_name, body) => {
        await call(granted, 'POST', '', paste, GRANT);
        statements.length = 0;

        const { status } = await call(granted, 'PUT', `/${IMPORT_ID}/items`, body);

        expect(status).toBe(400);
        expect(itemWrites()).toEqual([]);
    });
});

describe('the channel is fixed at the create', () => {
    it('the same paste sent again is the same import, and writes no item', async () => {
        await call(granted, 'POST', '', paste, GRANT);
        statements.length = 0;

        const { status } = await call(granted, 'POST', '', paste, GRANT);

        expect(status).toBe(201);
        expect(statements.filter(({ op, table }) => op !== 'select' && table === recipeImportItems)).toEqual([]);
    });

    it.each([
        ['paste', 'received', bulk],
        ['paste', 'matched', bulk],
        ['paste', 'saved', bulk],
        ['bulk', 'received', paste],
        ['bulk', 'matched', paste],
        ['bulk', 'saved', paste],
    ])(
        '⛔ a %s import whose item is %s is 409 for the other channel, and writes nothing',
        async (first, stage, again) => {
            await call(granted, 'POST', '', first === 'paste' ? paste : bulk, GRANT);
            held = held.map((row) => ({ ...row, stage }));
            statements.length = 0;

            const refused = await errorOf(await call(granted, 'POST', '', again, GRANT));

            expect(refused).toMatchObject({ status: 409, code: 'IMPORT_ID_IN_USE' });
            expect(itemWrites()).toEqual([]);
        },
    );
});
