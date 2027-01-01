/**
 * ERASELIST 2A, LOCAL e2e (real Postgres, real app): the owner's list says why a recipe cannot stay public, by the database's
 * own `recipe_not_keepable_reason` (migration 0114), and no other route says it. That the erasure does what the function says
 * is the worker's LOCAL e2e (`heldErasure.e2e.test.ts`).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { ModulesContainer } from '@nestjs/core';
import pg from 'pg';

import { PRIVATE_ONLY_SOURCE_KEYS_JSON } from '@kitchensink/recipe-core';
import { paginatedResponseSchema, recipeDetailSchema, recipeSchema } from '@kitchensink/schema-recipe';

import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../../src/__fixtures__/index.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';
import { asPrincipal } from '../../support/asPrincipal.js';
import { deleteBindingsMatching } from '../../support/bindingCleanup.js';
import { bearerFor, startFoodFake, type FoodFake } from '../../support/foodFake.js';
import { insertRow } from '../../support/insertRow.js';
import { insertSourceRecord } from '../../support/insertSourceRecord.js';
import { ensureFoodLookup, insertIngredientLine } from '../../support/lineChain.js';
import { recipeDb } from '../../support/roleDb.js';

const roleDb = recipeDb();
const OWNER = '01JNOTKEEPABLEOWNER000001';
const TOKEN = 'zznotkeepable';
const FOOD_ID_PREFIX = '01JNKEEP';
/** A seeded catalog ingredient (Flour) from the baseline global setup. */
const FLOUR_ID = '00000000-0000-4000-8000-0000000000aa';
const AUTHORED = { kind: 'authored', wording: { version: 'statementAuthored.v1', locale: 'en' } } as const;
type ListedRecipe = ReturnType<typeof recipeSchema.parse>;

/** The body of a pasted private recipe the cook has said nothing about: its word is `statementMissing`. */
const PASTED = {
    publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
    title: `${TOKEN} soup`,
    servings: 2,
    prepTimeMinutes: 5,
    cookTimeMinutes: 20,
    totalTimeMinutes: 25,
    cuisine: 'Italian',
    visibility: 'private',
    contentPasted: true,
    ingredients: [{ ingredientId: FLOUR_ID, quantity: { kind: 'exact', value: 2 }, unit: 'cup' }],
    steps: [{ instruction: 'Simmer.' }],
};

/** The recipe and the collection a route is called with. */
interface Target {
    readonly id: string;
    readonly version: number;
    readonly collectionId: string;
}

/**
 * One served route: a call as the owner, or the reason it is not called. `answersTheRecipe` requires the answer to hold the
 * probe's title, so the absence of the field is proved on an answer that does carry the recipe.
 */
type RouteCheck =
    | {
          readonly path: (target: Target) => string;
          readonly body?: (target: Target) => unknown;
          readonly answersTheRecipe: boolean;
          /** The status of a refusal that is right for the owner's own probe; absent when the call must succeed. */
          readonly refusal?: number;
      }
    | { readonly holdsNoRecipe: string };

const none = (holdsNoRecipe: string): RouteCheck => ({ holdsNoRecipe });
const recipePath = (suffix: string) => (target: Target) => `/api/v1/recipes/${target.id}${suffix}`;

/** Every route but the owner's list, in the order they are called: the writes come after the reads they would change. */
const ROUTES: Readonly<Record<string, RouteCheck>> = {
    'GET /api/v1/recipes/:id': { path: recipePath(''), answersTheRecipe: true },
    'GET /api/v1/search/recipes': {
        path: () => `/api/v1/search/recipes?query=${TOKEN}`,
        answersTheRecipe: true,
    },
    'GET /api/v1/collections/:id': {
        path: (target) => `/api/v1/collections/${target.collectionId}`,
        answersTheRecipe: true,
    },
    'GET /api/v1/account/export': { path: () => '/api/v1/account/export', answersTheRecipe: true },
    'GET /api/v1/recipes/:recipeId/versions': { path: recipePath('/versions'), answersTheRecipe: true },
    'GET /api/v1/recipes/:recipeId/versions/:versionNumber': {
        path: recipePath('/versions/1'),
        answersTheRecipe: true,
    },
    'POST /api/v1/recipes': { path: () => '/api/v1/recipes', body: () => PASTED, answersTheRecipe: true },
    'POST /api/v1/recipes/:id/clone': { path: recipePath('/clone'), body: () => ({}), answersTheRecipe: true },
    'PATCH /api/v1/recipes/:id/visibility': {
        path: recipePath('/visibility'),
        body: () => ({ visibility: 'private' }),
        answersTheRecipe: true,
    },
    'PATCH /api/v1/recipes/:id': {
        path: recipePath(''),
        body: (target) => ({ expectedVersion: target.version, servings: 3 }),
        answersTheRecipe: true,
    },
    'POST /api/v1/recipes/:id/ingredients/:position/rebind': {
        path: recipePath('/ingredients/0/rebind'),
        body: (target) => ({
            expectedVersion: target.version,
            target: { kind: 'name', name: `${TOKEN} flour` },
        }),
        answersTheRecipe: false,
    },
    'POST /api/v1/recipes/:recipeId/versions/:versionNumber/restore': {
        path: recipePath('/versions/1/restore'),
        body: () => ({}),
        answersTheRecipe: false,
    },
    'PUT /api/v1/recipes/:id/rating': {
        path: recipePath('/rating'),
        body: () => ({ stars: 5 }),
        answersTheRecipe: false,
        // A cook cannot rate their own recipe.
        refusal: 403,
    },
    'GET /api/v1/collections': { path: () => '/api/v1/collections', answersTheRecipe: false },
    'PATCH /api/v1/collections/:id': {
        path: (target) => `/api/v1/collections/${target.collectionId}`,
        body: () => ({ name: 'Mine' }),
        answersTheRecipe: false,
    },
    'POST /api/v1/collections/:id/recipes': {
        path: (target) => `/api/v1/collections/${target.collectionId}/recipes`,
        body: (target) => ({ recipeId: target.id }),
        answersTheRecipe: false,
    },
    'POST /api/v1/collections/:id/clone': {
        path: (target) => `/api/v1/collections/${target.collectionId}/clone`,
        body: () => ({}),
        answersTheRecipe: false,
    },
    'POST /api/v1/collections/:id/pull-from-source/preview': {
        path: (target) => `/api/v1/collections/${target.collectionId}/pull-from-source/preview`,
        body: () => ({}),
        answersTheRecipe: false,
        // The probe's collection is not a copy, so there is nothing to pull from.
        refusal: 400,
    },
    'POST /api/v1/collections/:id/pull-from-source': {
        path: (target) => `/api/v1/collections/${target.collectionId}/pull-from-source`,
        body: () => ({}),
        answersTheRecipe: false,
        // The probe's collection is not a copy, so there is nothing to pull from.
        refusal: 400,
    },
    'GET /api/v1/recipes/:id/source-correction': none('staff only; answers a preview of the source answer'),
    'POST /api/v1/recipes/:id/source-correction': none('staff only; answers whether it was applied'),
    'POST /api/v1/recipes/:id/source-correction/hold-clear': none('staff only; answers whether it was applied'),
    'POST /api/v1/recipes/nutrition-batch': none('answers nutrition figures by recipe id'),
    'GET /api/v1/recipes/private-slots': none('answers two counts'),
    'DELETE /api/v1/recipes/:id': none('answers no body'),
    'DELETE /api/v1/recipes/:id/rating': none('answers no body'),
    'POST /api/v1/collections': none('answers a new, empty collection'),
    'DELETE /api/v1/collections/:id': none('answers no body'),
    'DELETE /api/v1/collections/:id/recipes/:recipeId': none('answers no body'),
    'POST /api/v1/recipes/:recipeId/photos/upload-url': none('answers an upload address'),
    'POST /api/v1/recipes/:recipeId/photos/confirm': none('answers a photo'),
    'GET /api/v1/recipes/:recipeId/photos': none('answers photos'),
    'PATCH /api/v1/recipes/:recipeId/photos/reorder': none('answers photos'),
    'DELETE /api/v1/recipes/:recipeId/photos/:photoId': none('answers no body'),
    'POST /api/v1/account/erasure': none('answers a job; calling it would erase the probe'),
    'POST /api/v1/account/test-reset': none('answers a job; calling it would delete the probe'),
    'GET /api/v1/account/test-reset/:jobId': none('answers a job'),
    'POST /api/v1/internal/account/erasure': none('service to service; answers a job'),
    'POST /api/v1/internal/account/food-references': none('service to service; answers counts'),
    'GET /api/v1/public/:locale/recipes/:id/retired': none('answers whether an id ended'),
    'GET /api/v1/public/:locale/recipes/:id/address': none('answers a public id and nothing else'),
    'GET /health': none('answers the service state'),
    'GET /health/ready': none('answers the service state'),
    'GET /api/v1/ingredients/search': none('answers ingredients'),
    'GET /api/v1/ingredients/by-name/proposals': none('answers ingredients'),
    'POST /api/v1/ingredients': none('answers an ingredient'),
    'POST /api/v1/ingredients/by-name': none('answers ingredients'),
    'POST /api/v1/ingredients/by-food': none('answers an ingredient'),
    'POST /api/v1/ingredients/by-food-variant': none('answers an ingredient'),
    'POST /api/v1/ingredients/food-nutrition': none('answers nutrition figures'),
    'GET /api/v1/ingredients/food-references/:foodId': none('answers a count'),
    'GET /api/v1/ingredients/:id/status': none('answers a lookup state'),
    'POST /api/v1/recipe-parse-jobs': none('answers pasted lines and their readings'),
    'GET /api/v1/recipe-parse-jobs/:id': none('answers pasted lines and their readings'),
    'POST /api/v1/recipe-parse-jobs/:id/retry': none('answers pasted lines and their readings'),
    'PATCH /api/v1/recipe-parse-jobs/:id/lines/:lineIndex': none('answers pasted lines and their readings'),
    'POST /api/v1/recipe-parse-jobs/:id/withdraw-lines': none('answers pasted lines and their readings'),
    'POST /api/v1/recipe-parse-jobs/:id/matches': none('answers ingredient proposals'),
    'POST /api/v1/import': none('answers an import'),
    'GET /api/v1/import': none('answers imports'),
    'GET /api/v1/import/to-check-count': none('answers a count'),
    'PUT /api/v1/import/:importId/items': none('answers an import'),
    'GET /api/v1/import/:importId': none('answers an import'),
    'DELETE /api/v1/import/:importId': none('answers no body'),
    'POST /api/v1/import/:importId/advance': none('answers import progress'),
    'GET /api/v1/import/:importId/steps/:ordinal': none('answers an import item'),
    'POST /api/v1/import/:importId/cursor': none('answers import progress'),
    'PUT /api/v1/import/:importId/items/:ordinal/pick': none('answers an import item'),
    'POST /api/v1/import/:importId/items/:ordinal': none('answers an import item'),
    'POST /api/v1/import/:importId/choices': none('answers import progress'),
    'POST /api/v1/import/:importId/leave': none('answers an import'),
    'GET /api/v1/import/:importId/flagged': none('answers import items'),
    'GET /api/v1/import/:importId/to-check': none('answers import items'),
    'POST /ingest/v1/events': none('answers no recipe: it takes analytics events'),
};

const LIST_ROUTE = 'GET /api/v1/recipes';

/** `VERB /path` for every route the running app serves, without the deprecated `v1/` aliases. */
function servedRoutes(booted: BootedRecipeApp): string[] {
    const controllers = [...booted.app.get(ModulesContainer).values()].flatMap((module) => [
        ...module.controllers.values(),
    ]);

    return controllers.flatMap(({ metatype }) => {
        if (typeof metatype !== 'function') {
            return [];
        }

        const bases = [Reflect.getMetadata(PATH_METADATA, metatype)].flat().map(String);
        const prototype: unknown = metatype.prototype;

        if (typeof prototype !== 'object' || prototype === null) {
            return [];
        }

        return Object.getOwnPropertyNames(prototype).flatMap((name) => {
            const handler: unknown = Object.getOwnPropertyDescriptor(prototype, name)?.value;

            if (typeof handler !== 'function' || name === 'constructor') {
                return [];
            }

            const method: unknown = Reflect.getMetadata(METHOD_METADATA, handler);

            if (typeof method !== 'number') {
                return [];
            }

            const suffix = String(Reflect.getMetadata(PATH_METADATA, handler));

            return bases
                .filter((base) => !base.startsWith('v1/'))
                .map((base) => {
                    const path = `/${base}/${suffix}`.replace(/\/+/gu, '/').replace(/\/$/u, '');

                    return `${RequestMethod[method]} ${path}`;
                });
        });
    });
}

describe('notKeepableReason: the owner is told on their own list, and nowhere else', () => {
    let booted: BootedRecipeApp;
    let food: FoodFake;
    let pool: pg.Pool;

    beforeAll(async () => {
        food = await startFoodFake();
        process.env['FOOD_SERVICE_URL'] = food.origin;
        booted = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: OWNER });
        pool = new pg.Pool({ connectionString: roleDb.appUrl });
    });

    afterEach(async () => {
        await pool.query('DELETE FROM collections WHERE owner_id = $1', [OWNER]);
        await pool.query('DELETE FROM recipes WHERE owner_id = $1 AND cloned_from_id IS NOT NULL', [OWNER]);
        await pool.query('DELETE FROM recipes WHERE owner_id = $1', [OWNER]);
        await deleteBindingsMatching(pool, `${FOOD_ID_PREFIX}%`);
    });

    afterAll(async () => {
        await pool.end();
        await booted.close();
        await food.close();
    });

    async function send(method: string, path: string, body?: unknown): Promise<{ status: number; text: string }> {
        const response = await asPrincipal(OWNER, () =>
            fetch(`${booted.baseUrl}${path}`, {
                method,
                headers: { authorization: bearerFor(OWNER), 'content-type': 'application/json' },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            }),
        );

        return { status: response.status, text: await response.text() };
    }

    async function listed(): Promise<Map<string, ListedRecipe>> {
        const { status, text } = await send('GET', '/api/v1/recipes?pageSize=100');

        expect(status, text).toBe(200);

        const page = paginatedResponseSchema(recipeSchema).parse(JSON.parse(text));

        return new Map(page.data.map((recipe) => [recipe.id, recipe]));
    }

    async function createPasted(): Promise<{ id: string; version: number }> {
        const { status, text } = await send('POST', '/api/v1/recipes', PASTED);

        expect(status, text).toBe(201);

        const created = recipeDetailSchema.parse(JSON.parse(text));

        return { id: created.id, version: created.currentVersion };
    }

    async function seed(columns: Record<string, unknown> = {}): Promise<string> {
        const row = await insertRow<{ id: string }>(pool, 'recipes', {
            owner_id: OWNER,
            title: `${TOKEN} row`,
            description: '',
            servings: 2,
            prep_time_minutes: 1,
            cook_time_minutes: 1,
            total_time_minutes: 2,
            visibility: 'private',
            status: 'published',
            ...columns,
        });

        return row.id;
    }

    // No `tooClose` row: only a Commise-written version can carry the wording hold.
    // The worker's LOCAL e2e (`heldErasure.e2e.test.ts`) proves that word against the database.
    it('lists each recipe with the word the database gives for it, and none where it gives none (AE11)', async () => {
        const privateFood = await seed();
        await insertIngredientLine(pool, {
            recipeId: privateFood,
            foodLookupId: await ensureFoodLookup(pool, {
                arm: 'private',
                foodId: `${FOOD_ID_PREFIX}000000000000000001`,
                ownerId: OWNER,
            }),
            quantity: 1,
            unit: 'cup',
        });

        const record = await insertSourceRecord(pool);
        const derived = { source_record_id: record.id, public_credit: 'free' };
        const version = { ...derived, origin: 'commiseWritten', source_page_key: record.page_key };

        const expected: Readonly<Record<string, string | undefined>> = {
            // A copy of a public version, and a public version its cook made private, cannot stay public; a public one does.
            [await seed({ ...derived, origin: 'unstated' })]: 'source',
            [await seed(version)]: 'source',
            [privateFood]: 'privateFood',
            [await seed({ statement_kind: 'fromPerson' })]: 'fromPerson',
            [await seed({ source_correction_hold: true })]: 'source',
            [await seed({ content_pasted_at: new Date() })]: 'statementMissing',
            [await seed()]: undefined,
            [await seed({ visibility: 'public', content_pasted_at: new Date() })]: undefined,
        };
        const publicRecord = await insertSourceRecord(pool);
        const publicVersion = await seed({
            ...version,
            visibility: 'public',
            source_record_id: publicRecord.id,
            source_page_key: publicRecord.page_key,
        });

        const recipes = await listed();
        const { rows } = await pool.query<{ id: string; word: string | null }>(
            'SELECT id, recipe_not_keepable_reason(recipes, $2::jsonb) AS word FROM recipes WHERE owner_id = $1',
            [OWNER, PRIVATE_ONLY_SOURCE_KEYS_JSON],
        );

        expect(Object.fromEntries([...recipes].map(([id, recipe]) => [id, recipe.notKeepableReason]))).toStrictEqual({
            ...expected,
            [publicVersion]: undefined,
        });
        expect(Object.fromEntries(rows.map((row) => [row.id, row.word ?? undefined]))).toStrictEqual({
            ...expected,
            [publicVersion]: undefined,
        });
    });

    it('a pasted recipe can be kept once the cook says it is theirs, and it is then public and not Hidden (AE13)', async () => {
        const { id } = await createPasted();

        expect((await listed()).get(id)?.notKeepableReason).toBe('statementMissing');

        const opened = await send('PATCH', `/api/v1/recipes/${id}/visibility`, {
            visibility: 'public',
            statement: AUTHORED,
        });

        expect(opened.status, opened.text).toBe(200);

        const after = (await listed()).get(id);

        expect(after).toMatchObject({ visibility: 'public' });
        expect(after).not.toHaveProperty('notKeepableReason');
        expect(after).not.toHaveProperty('hiddenReason');
    });

    it('a recorded source wins over a statement owed, so no statement is promised to open it (AE13)', async () => {
        const { id } = await createPasted();
        await pool.query(
            `INSERT INTO recipe_source_evidence (recipe_id, capture, source_kind, citation)
             VALUES ($1, 'editorCitation', 'book', 'A Cookbook, p. 3')`,
            [id],
        );

        expect((await listed()).get(id)?.notKeepableReason).toBe('source');
    });

    it('has a line for every route the app serves', () => {
        const byName = (left: string, right: string): number => left.localeCompare(right);

        expect(servedRoutes(booted).sort(byName)).toStrictEqual([LIST_ROUTE, ...Object.keys(ROUTES)].sort(byName));
    });

    it('no route but the list says the word, called as the owner of a recipe that has one (AE12)', async () => {
        const probe = await createPasted();
        const collection = await insertRow<{ id: string }>(pool, 'collections', {
            owner_id: OWNER,
            name: 'Mine',
            visibility: 'private',
        });
        await pool.query(
            `INSERT INTO recipe_collections (collection_id, recipe_id, added_via) VALUES ($1, $2, 'manual')`,
            [collection.id, probe.id],
        );

        expect((await send('GET', '/api/v1/recipes')).text).toContain('notKeepableReason');

        for (const [route, check] of Object.entries(ROUTES)) {
            if ('holdsNoRecipe' in check) {
                continue;
            }

            // The writes move the version, so each call reads it anew.
            const version = (await listed()).get(probe.id)?.currentVersion ?? probe.version;
            const target = { id: probe.id, version, collectionId: collection.id };
            const method = route.slice(0, route.indexOf(' '));
            const { status, text } = await send(method, check.path(target), check.body?.(target));

            expect(text, route).not.toContain('notKeepableReason');

            // An unexpected refusal would pass the line above without proving anything.
            expect(status < 300 ? 'success' : status, `${route}: ${text}`).toBe(check.refusal ?? 'success');

            if (check.answersTheRecipe) {
                expect(text, route).toContain(TOKEN);
            }
        }
    });

    it('ships the function as STABLE, not parallel safe, with a pinned search_path (migration 0114)', async () => {
        const { rows } = await pool.query<{ provolatile: string; proparallel: string; proconfig: string[] }>(
            `SELECT provolatile, proparallel, proconfig FROM pg_proc WHERE proname = 'recipe_not_keepable_reason'`,
        );

        expect(rows).toStrictEqual([
            { provolatile: 's', proparallel: 'u', proconfig: ['search_path=pg_catalog, public, pg_temp'] },
        ]);
    });
});
