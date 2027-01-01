/**
 * LOCAL e2e (`docs/CODING_STANDARDS.md` §7.1a): a read by a reader with no account holds no test-picked root
 * (ADR-0040 food half), through the booted food app on a real Postgres as `food_app`. A held root is one the test
 * purge keeps for ever, so only a real cook's answer may set the hold.
 *
 * The cook's read of the same root is the control: it shows that this suite sees a hold when one happens.
 */
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';
import { makePublicReaderTokenVector } from '@kitchensink/recipe-core/testing/public-reader-token';

import * as schema from '../../src/db/schema/index.js';
import { testPickedRoot } from '../../src/db/schema/testPickedRoot.js';
import { resolveFoodRefsResponseSchema } from '../../src/foods/foods.schema.js';
import { makeCatalogFood } from '../__fixtures__/catalogFood.js';
import { generateClerkKeypair, mintToken } from '../support/jwt.js';
import { foodDb } from '../support/roleDb.js';
import { bootFoodApp, callFoodApi } from './harness.js';

const APP_AZP = 'https://app.example.com';
const clerk = generateClerkKeypair();
const vector = makePublicReaderTokenVector();

describe('a public read and the hold on a test-picked root (booted app, real Postgres)', () => {
    let app: BootedServiceApp;
    let pool: pg.Pool;

    beforeAll(async () => {
        await foodDb().truncate();
        process.env['FOOD_PUBLIC_READER_JWKS'] = `{"keys":[${vector.publicJwk}]}`;
        app = await bootFoodApp({ clerkJwtKey: clerk.publicKeyPem, authorizedParties: [APP_AZP] });
        pool = new pg.Pool({ connectionString: foodDb().appUrl, max: 2 });
    });

    afterAll(async () => {
        vi.useRealTimers();
        await app?.close();
        await pool?.end();
        Reflect.deleteProperty(process.env, 'FOOD_PUBLIC_READER_JWKS');
    });

    it('⛔ leaves the root unheld, where a cook who reads it holds it', async () => {
        const db = drizzle(pool, { schema });
        const food = await makeCatalogFood(pool, { name: 'halloumi' });
        const body = { refs: [{ kind: 'root', id: food.id }] };
        const held = async (): Promise<boolean[]> =>
            (await db.select().from(testPickedRoot)).map((row) => row.heldByRealUser);

        await db.insert(testPickedRoot).values({ foodId: food.id, createdBy: '01J9ZK8N7QF3B2X4M6T0V5C4AA' });

        // The known token is good at its own time only; the clock alone is faked, so the database driver runs on.
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(vector.issuedAtSeconds * 1_000));
        const reader = await callFoodApi(app.baseUrl, 'POST', '/api/v1/internal/foods/refs/resolve', {
            token: vector.token,
            body,
        });
        const nutrition = await callFoodApi(app.baseUrl, 'GET', `/api/v1/internal/foods/nutrition?ids=${food.id}`, {
            token: vector.token,
        });
        vi.useRealTimers();

        expect(reader.status).toBe(200);
        expect(resolveFoodRefsResponseSchema.parse(reader.body).entries.map((entry) => entry.outcome)).toStrictEqual([
            'found',
        ]);
        expect(nutrition.status).toBe(200);
        expect(await held()).toStrictEqual([false]);

        const cook = await callFoodApi(app.baseUrl, 'POST', '/api/v1/foods/refs/resolve', {
            token: mintToken(clerk.privateKeyPem, {
                sub: 'user_real',
                externalId: '01J9ZK8N7QF3B2X4M6T0V5C4CC',
                azp: APP_AZP,
            }),
            body,
        });

        expect(cook.status).toBe(200);
        expect(await held()).toStrictEqual([true]);
    });
});
