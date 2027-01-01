/**
 * The source and offer of a view's items, through the running service with its database MOCKED
 * (`docs/CODING_STANDARDS.md` section 7.1a): the module's own wiring of the switch, the source lists and the holders of a
 * page. What the queries answer on a real database is the LOCAL e2e tier's (`publicPageHolders.e2e.test.ts`).
 */
import 'reflect-metadata';

import { Logger } from '@nestjs/common';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { importViewSchema } from '@kitchensink/schema-recipe';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import { recipeSourceLists } from '../../../src/database/schema/recipeSourceLists.js';
import { recipeSourceRecords } from '../../../src/database/schema/recipeSourceRecords.js';
import { recipes } from '../../../src/database/schema/index.js';
import {
    IMPORT_ID,
    makeHeader,
    makeListedItem,
    makePrincipal,
} from '../../../src/import/__fixtures__/importFixtures.js';
import type { ListedImportItem } from '../../../src/import/dal/recipeImportItems.dal.js';
import {
    PUBLIC_VERSIONS_OPEN,
    RECIPE_IMPORT_ITEMS_DAL,
    RECIPE_IMPORTS_DAL,
} from '../../../src/import/import.tokens.js';
import { ImportViewBuilder } from '../../../src/import/importView.builder.js';
import { PRIVATE_SLOTS } from '../../../src/import/privateSlots.port.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';

const HELD_ID = '00000000-0000-4000-8000-000000000001';
const ADDRESS = 'https://example.com/soup';

let tables = new Map<unknown, unknown[]>();
let reads = 0;
let page: ListedImportItem[] = [];
const hasAvailable = vi.fn(() => Promise.resolve(true));
/** The conditions each read was given. */
let conditions: SQL[] = [];

/** A select that can be awaited, or narrowed and then awaited. */
interface Query extends Promise<unknown[]> {
    where: (condition: SQL) => Query;
    unionAll: () => Query;
    groupBy: () => Query;
}

/** A client that answers a select with the rows staged for its table, and counts each table it is asked for. */
const database = {
    select: () => ({
        from: (table: unknown) => {
            reads += 1;
            const query: Query = Object.assign(Promise.resolve(tables.get(table) ?? []), {
                where: (condition: SQL) => {
                    conditions.push(condition);

                    return query;
                },
                unionAll: () => query,
                groupBy: () => query,
            });

            return query;
        },
    }),
};

const doubles = [
    { provide: DrizzleProvider, useValue: database },
    {
        provide: RECIPE_IMPORTS_DAL,
        useValue: {
            countsByStage: () =>
                Promise.resolve({ total: 1, received: 1, parsing: 0, matched: 0, saved: 0, refused: 0 }),
            verdictFingerprint: () => Promise.resolve({ count: 0, latest: null }),
            countUnsavedPrivate: () => Promise.resolve(0),
        },
    },
    { provide: RECIPE_IMPORT_ITEMS_DAL, useValue: { findPage: () => Promise.resolve(page) } },
    {
        provide: ImportAllowanceDal,
        useValue: { stateOf: () => Promise.resolve({ limit: 1000, used: 0, resetsAt: null }) },
    },
    { provide: PRIVATE_SLOTS, useValue: { hasAvailable } },
];

let open: BootedServiceApp;
let closed: BootedServiceApp;

beforeAll(async () => {
    // No market: the module's own factory closes the switch. `publicOfferSwitch` proves that it opens it.
    vi.stubEnv('PUBLIC_VERSION_MARKETS', '');
    closed = await bootMockedRecipeApp({ doubles });
    open = await bootMockedRecipeApp({ doubles: [...doubles, { provide: PUBLIC_VERSIONS_OPEN, useValue: true }] });
});

afterAll(async () => {
    await open.close();
    await closed.close();
    vi.unstubAllEnvs();
});

beforeEach(() => {
    tables = new Map();
    reads = 0;
    page = [];
    conditions = [];
});

const evidenceAt = (address: string, payment: 'paid' | null = null) => ({
    pasteDigest: 'a'.repeat(64),
    page: { address, payment, publisherOptOut: null, aiOptOut: null },
});

const DAY_MS = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);

const pasted = (ordinal: number, overrides: Partial<ListedImportItem> = {}): ListedImportItem =>
    makeListedItem({ ordinal, channel: 'paste', evidence: evidenceAt(ADDRESS), ...overrides });

const view = async (app: BootedServiceApp) =>
    importViewSchema.parse(
        JSON.parse(
            JSON.stringify(
                await app.app
                    .get(ImportViewBuilder)
                    .build(makePrincipal(), makeHeader({ visibility: 'private' }), { limit: 200 }),
            ),
        ),
    );

describe('the source and offer of a pasted item', () => {
    it('is a free choice for a free page, and credit paid once its site is on the paid list', async () => {
        page = [pasted(0)];

        const free = await view(open);
        tables.set(recipeSourceLists, [{ list: 'paidSite', value: 'example.com' }]);
        const listed = await view(open);

        expect(free.items[0]).toMatchObject({
            source: { classification: 'thirdParty', domain: 'example.com' },
            offer: { kind: 'choice', credit: 'free' },
        });
        expect(listed.items[0]?.offer).toStrictEqual({ kind: 'choice', credit: 'paid' });
        expect(listed.version).not.toBe(free.version);
    });

    it('says another cook holds the page, and the view’s version moves with it', async () => {
        page = [pasted(0)];

        const before = await view(open);
        tables.set(recipes, [{ pageKey: ADDRESS, recipeId: HELD_ID, open: true }]);
        const after = await view(open);

        expect(after.items[0]?.offer).toStrictEqual({ kind: 'publicExists', status: 'published', recipeId: HELD_ID });
        expect(after.version).not.toBe(before.version);
    });

    it('gives a holder to the item of its own page only', async () => {
        page = [pasted(0), pasted(1, { evidence: evidenceAt(`${ADDRESS}-1`) })];
        tables.set(recipes, [{ pageKey: `${ADDRESS}-1`, recipeId: HELD_ID, open: true }]);

        const answered = await view(open);

        expect(answered.items.map((item) => item.offer)).toStrictEqual([
            { kind: 'choice', credit: 'free' },
            { kind: 'publicExists', status: 'published', recipeId: HELD_ID },
        ]);
    });

    it('dates each undated paid page from its own first record', async () => {
        page = [0, 1].map((ordinal) =>
            pasted(ordinal, { evidence: evidenceAt(`${ADDRESS}-${String(ordinal)}`, 'paid') }),
        );
        tables.set(recipeSourceRecords, [
            { pageKey: `${ADDRESS}-0`, day: daysAgo(60) },
            { pageKey: `${ADDRESS}-1`, day: daysAgo(220) },
        ]);

        const answered = await view(open);

        expect(answered.items.map((item) => item.offer)).toStrictEqual([
            { kind: 'privateOnly', reason: 'paidRecent' },
            { kind: 'choice', credit: 'paid' },
        ]);
    });

    it('says the switch is off, tells no source and reads nothing, but asks for the slot', async () => {
        page = [pasted(0)];
        hasAvailable.mockClear();

        const answered = await view(closed);

        expect(answered.items[0]?.offer).toStrictEqual({ kind: 'privateOnly', reason: 'switchOff' });
        expect(answered.items[0]?.source).toBeUndefined();
        expect(reads).toBe(0);
        expect(hasAvailable).toHaveBeenCalledTimes(1);
    });

    it('adds only `offer` to an item with the switch off, and only `source` and `offer` with it on', async () => {
        const before = ['issue', 'ordinal', 'recipeId', 'review', 'stage', 'statement', 'title', 'visibility'];
        page = [pasted(0)];

        const [off, on] = [await view(closed), await view(open)];

        expect(new Set(Object.keys(off.items[0] ?? {}))).toEqual(new Set([...before, 'offer']));
        expect(new Set(Object.keys(on.items[0] ?? {}))).toEqual(new Set([...before, 'offer', 'source']));
    });

    it('asks as often for a full page as for two items', async () => {
        const undated = (ordinal: number) =>
            pasted(ordinal, { evidence: evidenceAt(`${ADDRESS}-${String(ordinal)}`, 'paid') });
        page = [undated(0), undated(1)];
        await view(open);
        const forTwo = reads;
        reads = 0;
        page = Array.from({ length: 200 }, (_unused, ordinal) => undated(ordinal));

        const full = await view(open);

        expect(full.items).toHaveLength(200);
        expect(forTwo).toBeGreaterThan(0);
        expect(reads).toBe(forTwo);
    });

    it.each([
        ['two months old refuses, and tells no day', 60, { kind: 'privateOnly', reason: 'paidRecent' }],
        ['seven months old allows', 220, { kind: 'choice', credit: 'paid' }],
    ])('of an undated paid page whose first record is %s', async (_name, days, offer) => {
        page = [pasted(0, { evidence: evidenceAt(ADDRESS, 'paid') })];
        tables.set(recipeSourceRecords, [{ pageKey: ADDRESS, day: daysAgo(days) }]);

        const answered = await view(open);

        expect(answered.items[0]?.offer).toStrictEqual(offer);
    });

    it('is publicOnly with no free slot, and noSteps without a step', async () => {
        const item = pasted(0);
        hasAvailable.mockResolvedValueOnce(false);
        page = [item];
        const full = await view(open);
        page = [pasted(0, { saveFacts: { ...item.saveFacts, stepCount: 0 } })];
        const stepless = await view(open);

        expect(full.items[0]?.offer).toStrictEqual({ kind: 'publicOnly', credit: 'free' });
        expect(stepless.items[0]?.offer).toStrictEqual({ kind: 'privateOnly', reason: 'noSteps' });
    });

    it('asks about the holders as the cook who shows these items', async () => {
        page = [pasted(7)];

        await view(open);

        const asked = conditions.flatMap((condition) => new PgDialect().sqlToQuery(condition).params);
        expect(asked).toEqual(expect.arrayContaining([makePrincipal().userId, IMPORT_ID, 7, ADDRESS]));
    });

    it.each(['open', 'closed'] as const)('is absent for a saved paste, the switch %s', async (state) => {
        page = [pasted(0, { stage: 'saved', evidence: null })];

        const answered = await view(state === 'open' ? open : closed);

        expect(answered.items[0]?.offer).toBeUndefined();
        expect(answered.items[0]?.source).toBeUndefined();
        expect(reads).toBe(0);
    });

    it('logs where evidence does not read, never what it holds, and answers the items beside it', async () => {
        const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
        page = [pasted(0, { evidence: evidenceAt('not a url') }), pasted(1)];

        const answered = await view(open);

        expect(warn.mock.calls).toStrictEqual([
            [
                {
                    message: 'import item evidence does not read',
                    importId: IMPORT_ID,
                    ordinal: 0,
                    paths: ['page.address'],
                },
            ],
        ]);
        expect(answered.items.map((item) => item.offer?.kind)).toStrictEqual([undefined, 'choice']);
        warn.mockRestore();
    });

    it('is absent for a bulk file, which reads nothing', async () => {
        page = Array.from({ length: 200 }, (_unused, ordinal) => makeListedItem({ ordinal }));

        const answered = await view(open);

        expect(answered.items.filter((item) => 'offer' in item || 'source' in item)).toEqual([]);
        expect(reads).toBe(0);
    });

    it('is absent for a recipe the cook wrote and for evidence that does not read', async () => {
        page = [
            pasted(0, { statementKind: 'authored' }),
            pasted(1, { evidence: { pasteDigest: 'short' } }),
            pasted(2, { statementKind: 'fromPerson', evidence: null }),
        ];

        const answered = await view(open);

        expect(answered.items.map((item) => item.offer)).toStrictEqual([
            undefined,
            undefined,
            { kind: 'privateOnly', reason: 'noSourceAddress' },
        ]);
    });
});
