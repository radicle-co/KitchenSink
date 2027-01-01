/**
 * A pasted recipe's import against a REAL database (LOCAL e2e), with the paste switch open.
 *
 * What a mocked store cannot show, and this does:
 *
 *  - The paste's header and item are one transaction: a create refused for full storage leaves no import behind, and
 *    the same id is then free for a bulk import.
 *  - Two creates of one id at once give one import and one item: the loser reads the winner's row, and the other channel
 *    is `409`, never a `500`.
 *  - One paste, sent, matched and saved, spends exactly one unit.
 *  - The page's facts are held as the request kept them at each limit, go with the recipe at the save and with the import,
 *    count toward the unpaid bytes, and change no answer.
 *
 * That the database refuses a change of an item's channel is `importItemChannel.e2e.test.ts`.
 *
 * ⚠️ The parse job and the match live in another service's queue, so the save case writes the snapshot an earlier advance
 * would have left, as `importSave.e2e.test.ts` does.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';

import { ADVISORY_LOCK_CLASSES } from '@kitchensink/db-schema-guard';
import { RecipeErrorCode } from '@kitchensink/recipe-core';
import { importViewSchema } from '@kitchensink/schema-recipe';

import { ImportAllowanceDal } from '../../../src/common/dal/importAllowance.dal.js';
import { createRecipeDrizzle } from '../../../src/database/client.js';
import { RecipeImportItemsDal } from '../../../src/import/dal/recipeImportItems.dal.js';
import { RecipeImportsDal } from '../../../src/import/dal/recipeImports.dal.js';
import { makePrincipal } from '../../../src/import/__fixtures__/importFixtures.js';
import { ImportService } from '../../../src/import/import.service.js';
import { asPrincipal } from '../../support/asPrincipal.js';
import { deleteBindingsMatching } from '../../support/bindingCleanup.js';
import { bearerFor, startFoodFake, type FoodFake } from '../../support/foodFake.js';
import { recipeDb } from '../../support/roleDb.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const roleDb = recipeDb();

const SCOPE = 'e2e-import-paste';
const COOK = '01JIMPORTPASTEE2E000000COOK';
const FLOUR = `${SCOPE}-flour`;
/** A request that reaches its lock late on a loaded machine is still waited for. */
const WAIT_MS = 20_000;

let booted: BootedRecipeApp;
let pool: pg.Pool;
let food: FoodFake;
/** What `beforeAll` opened, so a failed boot still closes the rest. */
const closers: (() => Promise<unknown>)[] = [];

const recipe = {
    title: `${SCOPE} pancakes`,
    cuisine: 'American',
    servings: 4,
    prepTimeMinutes: 5,
    cookTimeMinutes: 10,
    totalTimeMinutes: 15,
    ingredientLines: ['2 cups flour'],
    steps: [{ instruction: 'Mix and cook.' }],
};

const createBody = (id: string) => ({
    id,
    expectedTotal: 1,
    matchMode: 'bindBest',
    visibility: 'private',
    items: [{ ordinal: 0, recipe, statement: { kind: 'authored' } }],
});

const pasteBody = (id: string) => ({ ...createBody(id), channel: 'paste' });

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; json: unknown }> {
    const response = await asPrincipal(COOK, () =>
        fetch(`${booted.baseUrl}/api/v1/import${path}`, {
            method,
            headers: { authorization: bearerFor(COOK), 'content-type': 'application/json' },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
    );
    const text = await response.text();

    return { status: response.status, json: text === '' ? undefined : (JSON.parse(text) as unknown) };
}

interface ItemRow {
    readonly ordinal: number;
    readonly channel: string;
    readonly stage: string;
}

async function itemsOf(importId: string): Promise<ItemRow[]> {
    const { rows } = await pool.query<ItemRow>(
        `SELECT ordinal, channel, stage FROM recipe_import_items WHERE import_id = $1 ORDER BY ordinal`,
        [importId],
    );

    return rows;
}

async function headerCount(importId: string): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM recipe_imports WHERE id = $1`, [
        importId,
    ]);

    return rows[0]?.n ?? 0;
}

/** How many sessions of this database wait on a lock. */
async function lockWaiters(): Promise<number> {
    const { rows } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
    );

    return rows[0]?.n ?? 0;
}

async function cleanUp(): Promise<void> {
    await pool.query(`DELETE FROM recipes WHERE owner_id = $1`, [COOK]);
    await pool.query(`DELETE FROM recipe_imports WHERE user_id = $1`, [COOK]);
    await pool.query(`DELETE FROM import_allowance_events WHERE user_id = $1`, [COOK]);
    await deleteBindingsMatching(pool, `${SCOPE}%`);
}

beforeAll(async () => {
    vi.stubEnv('IMPORT_PASTE_MODE', 'open');
    food = await startFoodFake();
    closers.push(() => food.close());
    food.foods.set(FLOUR, { name: 'Wheat flour', status: 'RESOLVED' });
    process.env['FOOD_SERVICE_URL'] = food.origin;

    booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: COOK });
    closers.push(() => booted.close());
    pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 4 });
    closers.push(() => pool.end());
    closers.push(cleanUp);
    await cleanUp();
});

afterAll(async () => {
    // Last opened, first closed: the rows go while the pool is still open.
    for (const close of [...closers].reverse()) {
        await close();
    }

    vi.unstubAllEnvs();
});

/** The facts of a page as the row holds them. */
async function heldFacts(importId: string): Promise<unknown> {
    const { rows } = await pool.query<{ evidence: unknown }>(
        `SELECT evidence FROM recipe_import_items WHERE import_id = $1`,
        [importId],
    );

    return rows.at(0)?.evidence;
}

const DIGEST = 'a'.repeat(64);
const ADDRESS_HEAD = 'https://example.com/';

/** Every fact at its limit, each text filled with `unit` up to the most of it that fits. */
function fullFacts(unit: string) {
    const fill = (limit: number) => unit.repeat(Math.floor(limit / unit.length));

    return {
        pasteDigest: DIGEST,
        page: {
            address: `${ADDRESS_HEAD}${'x'.repeat(2_000 - ADDRESS_HEAD.length)}`,
            payment: 'metered',
            publisherOptOut: true,
            aiOptOut: true,
            licence: fill(500),
            publishedOn: '2026-03-01',
            credit: {
                // Four names and the three separators between them make 1,999.
                authors: Array.from({ length: 4 }, () => fill(499)),
                publisher: fill(500),
                copyrightNotice: fill(1_000),
                copyrightHolder: fill(500),
            },
            language: 'x'.repeat(35),
        },
    };
}

/** A paste whose one item carries `evidence`. */
const pasteWith = (id: string, evidence: unknown) => ({
    ...pasteBody(id),
    items: [{ ...pasteBody(id).items[0], evidence }],
});

/** An import's answer without the facts of its own moment. */
const withoutMoment = (view: unknown) => ({
    ...importViewSchema.parse(view),
    version: '',
    createdAt: '',
    updatedAt: '',
});

describe("the page's facts on a pasted item (LOCAL e2e)", () => {
    it.each([
        ['plain letters', 'x'],
        ['emoji', '\u{1F35C}'],
    ])('holds every fact at its limit in %s', async (_name, unit) => {
        const id = crypto.randomUUID();
        const facts = fullFacts(unit);

        expect((await call('POST', '', pasteWith(id, facts))).status).toBe(201);
        expect(await heldFacts(id)).toEqual(facts);
    });

    it('holds an address as the link reader first answers it', async () => {
        const id = crypto.randomUUID();
        const address = `${ADDRESS_HEAD}(x/../y)`;

        await call('POST', '', pasteWith(id, { pasteDigest: DIGEST, page: { address } }));

        expect(await heldFacts(id)).toEqual({ pasteDigest: DIGEST, page: { address: `${ADDRESS_HEAD}y)` } });
    });

    it('⛔ changes no answer', async () => {
        const id = crypto.randomUUID();
        const without = await call('POST', '', pasteBody(id));
        await call('DELETE', `/${id}`);
        const withFacts = await call('POST', '', pasteWith(id, fullFacts('x')));

        expect([without.status, withFacts.status]).toEqual([201, 201]);
        expect(withoutMoment(withFacts.json)).toEqual(withoutMoment(without.json));
    });

    it('⛔ takes the facts of the new recipe only when a held item is reopened', async () => {
        const id = crypto.randomUUID();
        const old = { pasteDigest: DIGEST, page: { language: 'it' } };
        const next = { pasteDigest: 'b'.repeat(64), page: { language: 'de' } };
        const changed = { ordinal: 0, recipe: { ...recipe, title: `${SCOPE} waffles` }, evidence: next };
        const match = (extra: string) =>
            pool.query(
                `UPDATE recipe_import_items SET stage = 'matched', matched_at = now()${extra} WHERE import_id = $1`,
                [id],
            );

        await call('POST', '', pasteWith(id, old));
        await match('');
        expect((await call('PUT', `/${id}/items`, { items: [changed] })).status).toBe(409);
        expect(await heldFacts(id)).toEqual(old);

        await match(`, held_reason = 'unreadable', held_at_rev = decision_rev`);
        expect((await call('PUT', `/${id}/items`, { items: [changed] })).status).toBe(200);
        expect(await heldFacts(id)).toEqual(next);
    });

    it('⛔ counts the facts toward the unpaid bytes: past the cap, nothing is written', async () => {
        await pool.query(`DELETE FROM recipe_imports WHERE user_id = $1`, [COOK]);
        const measured = crypto.randomUUID();
        await call('POST', '', pasteBody(measured));
        const { rows } = await pool.query<{ bytes: number }>(
            `SELECT payload_bytes AS bytes FROM recipe_import_items WHERE import_id = $1`,
            [measured],
        );
        await call('DELETE', `/${measured}`);
        const cap = rows.at(0)?.bytes ?? 0;
        const db = createRecipeDrizzle(pool);
        const service = new ImportService(
            new RecipeImportsDal(db),
            new RecipeImportItemsDal(db, new ImportAllowanceDal(), cap),
            { build: () => Promise.reject(new Error('a refused create builds no view')) },
            'open',
        );
        const id = crypto.randomUUID();
        const create = (evidence?: { pasteDigest: string }) =>
            service.create(makePrincipal({ userId: COOK }), {
                id,
                channel: 'paste',
                expectedTotal: 1,
                matchMode: 'bindBest',
                visibility: 'private',
                items: [{ ordinal: 0, recipe, ...(evidence === undefined ? {} : { evidence }) }],
            });

        await expect(create({ pasteDigest: DIGEST })).rejects.toMatchObject({
            code: RecipeErrorCode.IMPORT_STORAGE_FULL,
        });
        expect(await headerCount(id)).toBe(0);
        // The recipe alone fits the cap exactly: it is written, and only the view is refused.
        await expect(create()).rejects.toThrow('a refused create builds no view');
        expect(await headerCount(id)).toBe(1);
    });
});

describe('a paste import against a real database (LOCAL e2e)', () => {
    it('is created, replayed and read back as one paste item at place 0', async () => {
        const id = crypto.randomUUID();
        const created = await call('POST', '', pasteBody(id));
        const replay = await call('POST', '', pasteBody(id));
        const view = await call('GET', `/${id}`);

        expect([created.status, replay.status, view.status]).toEqual([201, 201, 200]);
        expect(importViewSchema.parse(view.json).items).toHaveLength(1);
        expect(await itemsOf(id)).toEqual([{ ordinal: 0, channel: 'paste', stage: 'received' }]);
        expect((await call('POST', '', createBody(id))).status).toBe(409);
    });

    it('⛔ refused for full storage leaves no import, and the same id is then a bulk import', async () => {
        const id = crypto.randomUUID();
        const db = createRecipeDrizzle(pool);
        const service = new ImportService(
            new RecipeImportsDal(db),
            new RecipeImportItemsDal(db, new ImportAllowanceDal(), 10),
            { build: () => Promise.reject(new Error('a refused create builds no view')) },
            'open',
        );

        await expect(
            service.create(makePrincipal({ userId: COOK }), {
                ...pasteBody(id),
                channel: 'paste',
                matchMode: 'bindBest',
                visibility: 'private',
                items: [{ ordinal: 0, recipe }],
            }),
        ).rejects.toMatchObject({ code: RecipeErrorCode.IMPORT_STORAGE_FULL });
        expect(await headerCount(id)).toBe(0);

        expect((await call('POST', '', createBody(id))).status).toBe(201);
        expect(await itemsOf(id)).toEqual([{ ordinal: 0, channel: 'bulk', stage: 'received' }]);
    });

    it.each([
        ['another paste', 201, pasteBody],
        ['a bulk create', 409, createBody],
    ])('⛔ with a paste in flight, %s of the same id is %s and adds nothing', async (_name, status, second) => {
        const id = crypto.randomUUID();
        const holder = await pool.connect();

        try {
            // The first create waits on the cook's allowance lock with its header written and not committed.
            await holder.query('BEGIN');
            await holder.query('SELECT pg_advisory_xact_lock($1, hashtext($2))', [
                ADVISORY_LOCK_CLASSES.recipeImportAllowance,
                COOK,
            ]);
            const first = call('POST', '', pasteBody(id));
            await vi.waitFor(
                async () => {
                    expect(await lockWaiters()).toBe(1);
                },
                { timeout: WAIT_MS },
            );
            const next = call('POST', '', second(id));
            await vi.waitFor(
                async () => {
                    expect(await lockWaiters()).toBe(2);
                },
                { timeout: WAIT_MS },
            );
            expect(await headerCount(id)).toBe(0);
            await holder.query('COMMIT');

            expect([(await first).status, (await next).status]).toEqual([201, status]);
        } finally {
            await holder.query('ROLLBACK');
            holder.release();
        }

        expect(await headerCount(id)).toBe(1);
        expect(await itemsOf(id)).toEqual([{ ordinal: 0, channel: 'paste', stage: 'received' }]);
    });

    // T218 moves a paste's charge to the save: it edits this case.
    it('⛔ sent, matched and saved, spends exactly ONE unit, and the facts go with the recipe', async () => {
        const id = crypto.randomUUID();

        const units = async (): Promise<number> => {
            const { rows } = await pool.query<{ units: number }>(
                `SELECT coalesce(sum(units), 0)::int AS units FROM import_allowance_events WHERE user_id = $1`,
                [COOK],
            );

            return rows[0]?.units ?? 0;
        };

        await pool.query('DELETE FROM import_allowance_events WHERE user_id = $1', [COOK]);
        expect((await call('POST', '', pasteWith(id, fullFacts('x')))).status).toBe(201);
        expect((await call('POST', `/${id}/advance`, {})).status).toBe(200);
        expect(await units()).toBe(1);

        const db = createRecipeDrizzle(pool);
        await new RecipeImportItemsDal(db, new ImportAllowanceDal()).snapshot(id, 0, [
            {
                lineIndex: 0,
                foodIndex: 0,
                sourceLine: '2 cups flour',
                lineDigest: `${SCOPE}-ld`,
                judgementDigest: `${SCOPE}-jd`,
                phrase: 'flour',
                quantity: '2',
                quantityHigh: null,
                unit: 'cup',
                statedQuantity: null,
                statedQuantityHigh: null,
                statedUnit: null,
                preparation: null,
                name: 'flour',
                displayText: null,
                note: null,
                matchedBy: 'lexical',
                foodId: FLOUR,
                foodVariantId: null,
                rung: 'head',
                margin: 0.4,
                candidates: [{ kind: 'root', id: FLOUR, rung: 'head', isDefault: false }],
                verificationKey: `${SCOPE}-key`,
                review: 'owed',
            },
        ]);
        expect((await call('POST', `/${id}/advance`, {})).status).toBe(200);

        const saved = await pool.query<{ saved: boolean }>(
            `SELECT saved_at IS NOT NULL AS saved FROM recipe_import_items WHERE import_id = $1`,
            [id],
        );

        expect(saved.rows).toEqual([{ saved: true }]);
        expect(await units()).toBe(1);
        expect(await heldFacts(id)).toBeNull();
        expect((await call('DELETE', `/${id}`)).status).toBe(204);
        expect(await itemsOf(id)).toEqual([]);
    });
});
