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
 *  - The page's facts are written with the recipe they belong to, never with the same recipe sent again, and are refused
 *    on a bulk item. The statement's wording goes with the statement and is dropped with the recipe.
 *
 * What the real database does with the transaction is the LOCAL e2e tier's: `tests/e2e/import/importPaste.e2e.test.ts`.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
/** What `beforeAll` opened, so a failed boot still closes the rest. */
const closers: (() => Promise<unknown>)[] = [];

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
    return {
        stage: 'received',
        review: 'pending',
        visibility: null,
        refusal: null,
        heldReason: null,
        evidence: null,
        statementKind: null,
        citation: null,
        sourceKind: null,
        statementWordingVersion: null,
        statementWordingLocale: null,
        ...values,
    };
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
    vi.stubEnv('RECIPE_DEV_AUTH_USER_ID', undefined);
    vi.stubEnv('IMPORT_PASTE_MODE', undefined);
    vi.stubEnv('CLERK_JWT_KEY', keypair.publicKeyPem);
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', AZP);

    closed = await bootMockedRecipeApp({ doubles });
    closers.push(() => closed.close());
    granted = await bootMockedRecipeApp({ doubles: [...doubles, { provide: IMPORT_PASTE_MODE, useValue: 'granted' }] });
    closers.push(() => granted.close());
});

afterAll(async () => {
    for (const close of closers) {
        await close();
    }

    vi.unstubAllEnvs();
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
            message: 'Pasting a recipe is not open to this account.',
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

const evidence = { pasteDigest: 'a'.repeat(64), page: { address: 'https://example.com/pie', payment: 'paid' } };
const otherEvidence = { pasteDigest: 'b'.repeat(64) };
const wording = { version: 'statementAuthored.v1', locale: 'en' };
const stated = { kind: 'authored', wording };
const written = { statementWordingVersion: wording.version, statementWordingLocale: wording.locale };
const noWording = { statementWordingVersion: null, statementWordingLocale: null };
const otherRecipe = { ...recipe, title: 'Waffles' };

const itemUpdates = () => statements.filter((s) => s.op === 'update' && s.table === recipeImportItems);
const pasted = (extra: Record<string, unknown>) => ({ ...paste, items: [{ ...item, ...extra }] });
const sendItems = (items: unknown[]) => call(granted, 'PUT', `/${IMPORT_ID}/items`, { items });

/** A paste whose item is held with `extra`, and no statement left on record. */
async function heldPaste(extra: Record<string, unknown>): Promise<void> {
    await call(granted, 'POST', '', pasted(extra), GRANT);
    statements.length = 0;
}

describe("the page's facts belong to the recipe that the server takes", () => {
    it('writes them, and the wording, with the item', async () => {
        await call(granted, 'POST', '', pasted({ evidence, statement: stated }), GRANT);

        expect(insertedItems()[0]?.values).toMatchObject({ evidence, statementKind: 'authored', ...written });
    });

    it('writes "none" for a paste that states none', async () => {
        await call(granted, 'POST', '', paste, GRANT);

        expect(insertedItems()[0]?.values).toMatchObject({ evidence: null });
    });

    it.each([
        ['the facts of the new recipe', { evidence: otherEvidence }, otherEvidence],
        ['none', {}, null],
    ])('a replaced recipe takes %s', async (_name, extra, expected) => {
        await heldPaste({ evidence });

        const { status } = await sendItems([{ ...item, recipe: otherRecipe, ...extra }]);

        expect(status).toBe(200);
        expect(itemUpdates()).toHaveLength(1);
        expect(itemUpdates()[0]?.values).toMatchObject({ evidence: expected });
    });

    it('a reopened item takes the facts of the new recipe', async () => {
        await heldPaste({ evidence });
        held = held.map((row) => ({
            ...row,
            stage: 'matched',
            decisionRev: 1,
            heldAtRev: 1,
            heldReason: 'unreadable',
        }));

        await sendItems([{ ...item, recipe: otherRecipe, evidence: otherEvidence }]);

        expect(itemUpdates()[0]?.values).toMatchObject({ evidence: otherEvidence, stage: 'received' });
    });

    it('⛔ the same recipe sent again with other facts writes nothing', async () => {
        await heldPaste({ evidence });

        const { status } = await sendItems([{ ...item, evidence: otherEvidence }]);

        expect(status).toBe(200);
        expect(itemUpdates()).toEqual([]);
    });

    it('⛔ the same recipe sent again with a statement writes the statement and no facts', async () => {
        await heldPaste({ evidence });

        await sendItems([{ ...item, evidence: otherEvidence, statement: stated }]);

        expect(itemUpdates()).toHaveLength(1);
        expect(itemUpdates()[0]?.values).toMatchObject({ statementKind: 'authored' });
        expect(itemUpdates()[0]?.values).not.toHaveProperty('evidence');
    });
});

describe('the facts are refused on a bulk item', () => {
    it('⛔ a bulk create with them is 400 on the item, and writes no item', async () => {
        const refused = await errorOf(await call(granted, 'POST', '', { ...bulk, items: [{ ...item, evidence }] }));

        expect(refused).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
        expect(JSON.stringify(refused)).toContain('items.0.evidence');
        expect(itemWrites()).toEqual([]);
    });

    it.each([
        ['kept', [{ ...item, evidence }]],
        ['replaced', [{ ...item, recipe: otherRecipe, evidence }]],
        ['new', [{ ...item, ordinal: 1, evidence }]],
    ])('⛔ a later request whose item is %s is 400 and writes nothing', async (_name, items) => {
        await call(granted, 'POST', '', { ...bulk, expectedTotal: 2 }, GRANT);
        statements.length = 0;

        const { status } = await sendItems(items);

        expect(status).toBe(400);
        expect(itemWrites()).toEqual([]);
    });
});

describe('the wording goes with the statement', () => {
    it('a new statement without one drops the old wording', async () => {
        await heldPaste({ statement: stated });

        await call(granted, 'POST', `/${IMPORT_ID}/choices`, {
            items: [{ ordinal: 0, statement: { kind: 'authored' } }],
        });

        expect(itemUpdates()[0]?.values).toMatchObject({ statementKind: 'authored', ...noWording });
    });

    it('⛔ the same statement and wording again writes nothing', async () => {
        await heldPaste({ statement: stated });

        await call(granted, 'POST', `/${IMPORT_ID}/choices`, { items: [{ ordinal: 0, statement: stated }] });

        expect(itemUpdates()).toEqual([]);
    });

    it('⛔ another recipe with no statement keeps the statement and drops the wording', async () => {
        await heldPaste({ statement: stated });

        await sendItems([{ ...item, recipe: otherRecipe }]);

        expect(itemUpdates()[0]?.values).toMatchObject(noWording);
        expect(itemUpdates()[0]?.values).not.toHaveProperty('statementKind');
    });

    it('another recipe with a statement takes its wording', async () => {
        await heldPaste({});

        await sendItems([{ ...item, recipe: otherRecipe, statement: stated }]);

        expect(itemUpdates()[0]?.values).toMatchObject(written);
    });
});
