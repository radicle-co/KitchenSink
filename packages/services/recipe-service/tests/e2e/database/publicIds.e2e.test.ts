/**
 * Public ids (migration 0118) against a real PostgreSQL: every recipe that exists gets one, the database gives one
 * to every insert in the same transaction, and a save that holds a recipe lets the migration finish.
 */
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';

import { DATABASE_ROLES, readMigrationManifest } from '@kitchensink/db-schema-guard';
import {
    poolForDroppableDatabase,
    provisionRdsLikeDatabase,
    type RdsLikeDatabase,
} from '@kitchensink/service-test-harness';

import { createRecipeDrizzle } from '../../../src/database/client.js';
import { ensureDatabaseExists, runMigrations } from '../../../src/lambdas/migrate/handler.js';
import { RecipeAddressDal } from '../../../src/recipes/dal/recipeAddress.dal.js';
import { insertRow } from '../../support/insertRow.js';
import { migrateThrough } from '../../support/migrateThrough.js';
import { recipeDb } from '../../support/roleDb.js';
import { PUBLIC_CONFIRMATION_AS_SHOWN } from '../../../src/__fixtures__/index.js';
import { bootRecipeApp, type BootedRecipeApp } from '../harness.js';

const DATABASE = 'kitchensink_recipes_public_ids';
const sourceMigrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../src/database/migrations');

/** The last file before the public ids. */
const BEFORE = '0114_recipe_not_keepable_reason.sql';
const OWNER = '01JPUBLICIDS00000000000001';
const VERSION_4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const CHECK_VIOLATION = '23514';

/** A recipe as the release before this migration writes it: it names neither new table. */
const RECIPE = {
    owner_id: OWNER,
    title: 'Soup',
    description: '',
    prep_time_minutes: 1,
    cook_time_minutes: 1,
    total_time_minutes: 2,
    servings: 4,
    visibility: 'private',
    status: 'published',
} as const;

/** A renewal as one transaction; no code does it yet, so the test writes it. */
async function renew(pool: pg.Pool, recipeId: string): Promise<void> {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        await client.query(
            `INSERT INTO recipe_retired_public_ids (public_id)
             SELECT public_id FROM recipe_public_ids WHERE recipe_id = $1`,
            [recipeId],
        );
        await client.query('DELETE FROM recipe_public_ids WHERE recipe_id = $1', [recipeId]);
        await client.query('INSERT INTO recipe_public_ids (recipe_id) VALUES ($1)', [recipeId]);
        await client.query('COMMIT');
    } finally {
        client.release();
    }
}

/** The columns of a recipe whose cook erased their account. */
const ERASED = { owner_id: `erased_${'a'.repeat(32)}`, author_erased: true } as const;

describe('public ids', () => {
    let provisioned: RdsLikeDatabase;
    let master: pg.Pool;
    let maintenancePool: pg.Pool;
    let migrator: pg.Pool;
    let service: pg.Pool;

    async function insertRecipe(columns: Record<string, unknown> = {}): Promise<string> {
        const row = await insertRow<{ id: string }>(service, 'recipes', { ...RECIPE, ...columns });

        return row.id;
    }

    async function publicIdsOf(recipeId: string): Promise<string[]> {
        const { rows } = await service.query<{ public_id: string }>(
            'SELECT public_id FROM recipe_public_ids WHERE recipe_id = $1',
            [recipeId],
        );

        return rows.map((row) => row.public_id);
    }

    async function wholeRows(ids: string[]): Promise<unknown[]> {
        const { rows } = await service.query<{ row: unknown }>(
            'SELECT to_jsonb(r) AS row FROM recipes r WHERE id = ANY($1::uuid[]) ORDER BY id',
            [ids],
        );

        return rows.map((found) => found.row);
    }

    /** Lock requests not yet granted. Read from `pg_locks`, which shows another role's waits. */
    async function waitingForALock(): Promise<number> {
        const { rows } = await master.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM pg_locks
              WHERE NOT granted
                AND (database IS NULL OR database = (SELECT oid FROM pg_database WHERE datname = $1))`,
            [DATABASE],
        );

        return rows.at(0)?.n ?? 0;
    }

    beforeAll(async () => {
        provisioned = await provisionRdsLikeDatabase({
            roles: DATABASE_ROLES.recipe,
            database: DATABASE,
            createDatabase: false,
        });
        master = new pg.Pool({ connectionString: provisioned.masterUrl, max: 1 });
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        maintenancePool = new pg.Pool({ connectionString: provisioned.migratorMaintenanceUrl, max: 1 });
        await ensureDatabaseExists({ maintenancePool, databaseName: DATABASE });
        migrator = poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.migrator, DATABASE));
        service = poolForDroppableDatabase(provisioned.urlFor(DATABASE_ROLES.recipe.app, DATABASE));
        await migrateThrough({ pool: migrator, database: DATABASE, last: BEFORE, expectedTables: ['recipes'] });
    });

    afterAll(async () => {
        await service.end();
        await migrator.end();
        await maintenancePool.end();
        await master.query(`DROP DATABASE IF EXISTS "${DATABASE}" WITH (FORCE)`);
        await master.end();
    });

    describe('the migration over recipes that exist, while a save holds one of them', () => {
        const existing: string[] = [];
        let heldRecipe: string;
        let rowsBefore: unknown[];
        let outcomes: PromiseSettledResult<unknown>[];

        beforeAll(async () => {
            for (const columns of [
                {},
                { status: 'draft' },
                { visibility: 'public' },
                { deleted_at: new Date().toISOString() },
            ]) {
                existing.push(await insertRecipe(columns));
            }

            heldRecipe = await insertRecipe();
            rowsBefore = await wholeRows(existing);

            const save = await service.connect();

            try {
                await save.query('BEGIN');
                await save.query('SELECT id FROM recipes WHERE id = $1 FOR UPDATE', [heldRecipe]);
                const migration = Promise.allSettled([
                    runMigrations({
                        pool: migrator,
                        migrationsDir: sourceMigrationsDir,
                        expectManifestSha: readMigrationManifest(sourceMigrationsDir).sha,
                        database: DATABASE,
                    }),
                ]);
                await vi.waitFor(async () => expect(await waitingForALock()).toBeGreaterThan(0), {
                    timeout: 20_000,
                    interval: 20,
                });
                const [saved] = await Promise.allSettled([
                    save
                        .query('UPDATE recipes SET title = title WHERE id = $1', [heldRecipe])
                        .then(() => save.query('COMMIT')),
                ]);
                const [migrated] = await migration;
                outcomes = [saved, migrated];
            } finally {
                await save.query('ROLLBACK');
                save.release();
            }
        });

        it('lets both the save and the migration finish', () => {
            expect(outcomes.map((outcome) => outcome.status)).toEqual(['fulfilled', 'fulfilled']);
        });

        it('gives each recipe its own version 4 id that is no row id, and changes no recipe', async () => {
            const ids = (await Promise.all(existing.map((id) => publicIdsOf(id)))).flat();

            expect(ids).toHaveLength(existing.length);
            expect(new Set(ids).size).toBe(existing.length);
            expect(ids.filter((id) => !VERSION_4.test(id))).toEqual([]);
            expect(ids.filter((id) => [...existing, heldRecipe].includes(id))).toEqual([]);
            await expect(wholeRows(existing)).resolves.toEqual(rowsBefore);
        });

        it('leaves no recipe without a public id', async () => {
            const { rows } = await service.query<{ n: number }>(
                `SELECT count(*)::int AS n FROM recipes r
                  WHERE NOT EXISTS (SELECT 1 FROM recipe_public_ids p WHERE p.recipe_id = r.id)`,
            );

            expect(rows).toEqual([{ n: 0 }]);
        });
    });

    describe('the tables', () => {
        it('hold the id and the recipe, and for an ended id nothing but the id', async () => {
            const { rows } = await service.query<{ column: string }>(
                `SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable AS column
                   FROM information_schema.columns
                  WHERE table_name IN ('recipe_public_ids', 'recipe_retired_public_ids')
                  ORDER BY table_name, ordinal_position`,
            );

            expect(rows.map((row) => row.column)).toEqual([
                'recipe_public_ids.public_id uuid NO',
                'recipe_public_ids.recipe_id uuid NO',
                'recipe_retired_public_ids.public_id uuid NO',
            ]);
        });

        it('key both ways, cascade with the recipe, and tie an ended id to nothing', async () => {
            const { rows } = await service.query<{ rule: string }>(
                `SELECT conrelid::regclass || ': ' || pg_get_constraintdef(oid) AS rule
                   FROM pg_constraint
                  WHERE conrelid IN ('recipe_public_ids'::regclass, 'recipe_retired_public_ids'::regclass)
                    AND contype IN ('p', 'u', 'f')
                  ORDER BY 1`,
            );

            expect(rows.map((row) => row.rule)).toEqual([
                'recipe_public_ids: FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE',
                'recipe_public_ids: PRIMARY KEY (public_id)',
                'recipe_public_ids: UNIQUE (recipe_id)',
                'recipe_retired_public_ids: PRIMARY KEY (public_id)',
            ]);
        });
    });

    describe('a new recipe', () => {
        it('gets an id from an insert that names neither table', async () => {
            const id = await insertRecipe();

            await expect(publicIdsOf(id)).resolves.toEqual([expect.stringMatching(VERSION_4)]);
        });

        it('is not there when its id cannot be made', async () => {
            const count = async (): Promise<number> => {
                const { rows } = await service.query<{ n: number }>('SELECT count(*)::int AS n FROM recipes');

                return rows.at(0)?.n ?? -1;
            };
            const before = await count();
            await migrator.query('ALTER TABLE recipe_public_ids ADD CONSTRAINT refuse CHECK (false) NOT VALID');

            try {
                await expect(insertRecipe()).rejects.toMatchObject({ code: CHECK_VIOLATION, constraint: 'refuse' });
            } finally {
                await migrator.query('ALTER TABLE recipe_public_ids DROP CONSTRAINT refuse');
            }

            await expect(count()).resolves.toBe(before);
        });
    });

    describe('the life of an id', () => {
        it('stays when the recipe is deleted in the app, and goes when its row goes', async () => {
            const id = await insertRecipe();
            const given = await publicIdsOf(id);

            await service.query('UPDATE recipes SET deleted_at = now() WHERE id = $1', [id]);
            await expect(publicIdsOf(id)).resolves.toEqual(given);

            await service.query('DELETE FROM recipes WHERE id = $1', [id]);
            await expect(publicIdsOf(id)).resolves.toEqual([]);
        });

        it('can be renewed in one transaction, which leaves one current id and the old one ended', async () => {
            const id = await insertRecipe();
            const [old] = await publicIdsOf(id);

            await renew(service, id);

            const current = await publicIdsOf(id);
            expect(current).toHaveLength(1);
            expect(current).not.toContain(old);
        });
    });

    describe('the id in a signed-in address', () => {
        let live: string;
        let livePublicId: string;
        let endedId: string;
        let erased: string;
        let erasedPublicId: string;
        let addresses: RecipeAddressDal;

        beforeAll(async () => {
            addresses = new RecipeAddressDal(createRecipeDrizzle(service));
            live = await insertRecipe();
            [endedId = ''] = await publicIdsOf(live);
            await renew(service, live);
            [livePublicId = ''] = await publicIdsOf(live);
            erased = await insertRecipe(ERASED);
            [erasedPublicId = ''] = await publicIdsOf(erased);
        });

        it.each<[string, () => string, () => string | undefined]>([
            ['a current public id', () => livePublicId, () => live],
            ['an ended public id', () => endedId, () => undefined],
            ['an unknown id', () => randomUUID(), () => undefined],
            ['a row id', () => live, () => live],
            ['the row id of a recipe whose cook erased their account', () => erased, () => undefined],
            ['the public id of that same recipe', () => erasedPublicId, () => erased],
        ])('reads %s', async (_name, address, rowId) => {
            await expect(addresses.findRowId(address())).resolves.toBe(rowId());
        });
    });
});

const ANA = '01JPUBLICIDSANA00000000001';
const BEN = '01JPUBLICIDSBEN00000000001';

interface Detail {
    readonly id: string;
    readonly impact?: { readonly saveCount: number; readonly viewCount: number };
}

describe('the in-app read by a public id', () => {
    const roleDb = recipeDb();
    let pool: pg.Pool;
    let app: BootedRecipeApp;

    beforeAll(async () => {
        pool = new pg.Pool({ connectionString: roleDb.appUrl, max: 2 });
        app = await bootRecipeApp({ databaseUrl: roleDb.appUrl, devAuthUserId: BEN });
    });

    afterAll(async () => {
        await app.close();
        await pool.query('DELETE FROM recipes WHERE owner_id = ANY($1)', [[ANA, BEN, ERASED.owner_id]]);
        await pool.end();
    });

    const read = (address: string): Promise<Response> => fetch(`${app.baseUrl}/api/v1/recipes/${address}`);

    async function recipe(columns: Record<string, unknown>): Promise<{ id: string; publicId: string }> {
        const { id } = await insertRow<{ id: string }>(pool, 'recipes', { ...RECIPE, owner_id: ANA, ...columns });
        const { rows } = await pool.query<{ public_id: string }>(
            'SELECT public_id FROM recipe_public_ids WHERE recipe_id = $1',
            [id],
        );

        return { id, publicId: rows.at(0)?.public_id ?? '' };
    }

    async function views(recipeId: string): Promise<number> {
        const { rows } = await pool.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM analytics_events WHERE event_type = 'recipe_viewed' AND recipe_id = $1",
            [recipeId],
        );

        return rows.at(0)?.n ?? 0;
    }

    it('gives a recipe saved through the app an id, and answers with the fields it had before', async () => {
        const created = await fetch(`${app.baseUrl}/api/v1/recipes`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                publicConfirmation: PUBLIC_CONFIRMATION_AS_SHOWN,
                title: 'Soup',
                description: '',
                servings: 4,
                cuisine: 'Italian',
                tags: [],
                dietaryFlags: [],
                prepTimeMinutes: 1,
                cookTimeMinutes: 1,
                totalTimeMinutes: 2,
                ingredients: [
                    {
                        ingredientId: '00000000-0000-4000-8000-0000000000aa',
                        quantity: { kind: 'exact', value: 2 },
                        unit: 'cup',
                    },
                ],
                steps: [{ instruction: 'Boil.' }],
            }),
        });

        expect(created.status).toBe(201);
        const body = (await created.json()) as Detail;
        expect(body).not.toHaveProperty('publicId');
        const { rows } = await pool.query('SELECT 1 FROM recipe_public_ids WHERE recipe_id = $1', [body.id]);
        expect(rows).toHaveLength(1);
    });

    it('answers as for the row id, with one set of counts, and records the view under the row id', async () => {
        const open = await recipe({ visibility: 'public' });

        const byPublicId = await read(open.publicId);
        expect(byPublicId.status).toBe(200);
        const first = (await byPublicId.json()) as Detail;
        await expect.poll(() => views(open.id)).toBe(1);

        const byRowId = (await (await read(open.id)).json()) as Detail;
        await expect.poll(() => views(open.id)).toBe(2);
        const again = (await (await read(open.publicId)).json()) as Detail;

        expect(first.id).toBe(open.id);
        expect({ ...byRowId, impact: first.impact }).toEqual(first);
        expect(byRowId.impact?.viewCount).toBe(1);
        expect(again.impact?.viewCount).toBe(2);
        await expect(views(open.publicId)).resolves.toBe(0);
    });

    it("gives one 'not found' for a private recipe, an ended id and an unknown id, and never a row id", async () => {
        const closed = await recipe({});
        const renewed = await recipe({ visibility: 'public' });
        await renew(pool, renewed.id);
        const erased = await recipe({ ...ERASED, visibility: 'public' });
        const asked = [closed.publicId, renewed.publicId, randomUUID(), erased.id];

        const answers = await Promise.all(
            asked.map(async (address) => {
                const response = await read(address);
                const text = await response.text();

                return { status: response.status, text: text.replaceAll(address, '<asked>'), raw: text };
            }),
        );

        expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404]);
        expect(new Set(answers.map((answer) => answer.text)).size).toBe(1);
        expect(answers.map((answer) => answer.raw).join()).not.toContain(closed.id);
        expect(answers.map((answer) => answer.raw).join()).not.toContain(renewed.id);
    });
});
