/**
 * The source and offer of a view's items, through the running service with its database MOCKED
 * (`docs/CODING_STANDARDS.md` section 7.1a): the module's own wiring of the switch, the source lists and the holders of a
 * page. What the queries answer on a real database is the LOCAL e2e tier's (`publicPageHolders.e2e.test.ts`).
 */
import 'reflect-metadata';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { importViewSchema } from '@kitchensink/schema-recipe';
import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import { DrizzleProvider } from '../../../src/database/database.module.js';
import { recipeSourceLists } from '../../../src/database/schema/recipeSourceLists.js';
import { recipes } from '../../../src/database/schema/index.js';
import { makeHeader, makeListedItem, makePrincipal } from '../../../src/import/__fixtures__/importFixtures.js';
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

/** A select that can be awaited, or narrowed and then awaited. */
interface Query extends Promise<unknown[]> {
    where: () => Query;
    unionAll: () => Query;
    groupBy: () => Query;
}

/** A client that answers a select with the rows staged for its table, and counts each table it is asked for. */
const database = {
    select: () => ({
        from: (table: unknown) => {
            reads += 1;
            const query: Query = Object.assign(Promise.resolve(tables.get(table) ?? []), {
                where: () => query,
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
    vi.stubEnv('PUBLIC_VERSION_MARKETS', 'us');
    open = await bootMockedRecipeApp({ doubles });
    closed = await bootMockedRecipeApp({
        doubles: [...doubles, { provide: PUBLIC_VERSIONS_OPEN, useValue: false }],
    });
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
});

const evidenceAt = (address: string) => ({
    pasteDigest: 'a'.repeat(64),
    page: { address, payment: null, publisherOptOut: null, aiOptOut: null },
});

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

        expect(Object.keys(off.items[0]!).sort()).toStrictEqual([...before, 'offer'].sort());
        expect(Object.keys(on.items[0]!).sort()).toStrictEqual([...before, 'offer', 'source'].sort());
    });

    it('asks as often for a full page as for two items', async () => {
        page = [pasted(0), pasted(1)];
        await view(open);
        const forTwo = reads;
        reads = 0;
        page = Array.from({ length: 200 }, (_unused, ordinal) =>
            pasted(ordinal, { evidence: evidenceAt(`${ADDRESS}-${String(ordinal)}`) }),
        );

        const full = await view(open);

        expect(full.items).toHaveLength(200);
        expect(forTwo).toBeGreaterThan(0);
        expect(reads).toBe(forTwo);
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
