/**
 * The public-read routes over real HTTP, on the real `AppModule` (003A T029), so the guard, the verifier, the key's
 * parser, the controller, the service and the authorship gate are the ones production wires. The database is doubled
 * at the DAOs (`docs/CODING_STANDARDS.md` §7.1a): nothing listens at the configured address.
 *
 * The token is the known one that recipe-service's signer test makes, and the key set is the text the key's
 * provisioner test publishes. What the database does with a public read is `tests/e2e/publicRead.e2e.test.ts`'s job.
 */
import 'reflect-metadata';

import type { AddressInfo } from 'node:net';

import { Logger, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { FoodServiceClient } from '@kitchensink/food-service-client';
import { makePublicReaderTokenVector } from '@kitchensink/recipe-core/testing/public-reader-token';

import { FOOD_HTTP_SETUP } from '../src/config/httpSetup.js';
import { makeFoodRefFacts, makePrivateFoodRefFacts } from '../src/foods/__fixtures__/foodRefFacts.js';
import { FoodDao } from '../src/foods/dao/food.dao.js';
import { FoodVariantDao } from '../src/foods/dao/foodVariant.dao.js';
import { TestPickedRootDao } from '../src/foods/dao/testPickedRoot.dao.js';
import { foodNutritionBatchResponseSchema, resolveFoodRefsResponseSchema } from '../src/foods/foods.schema.js';

const vector = makePublicReaderTokenVector();
const CATALOG_ID = '01JCATA10GF00D000000000000';
const PRIVATE_ID = '01JPR1VATEF00D000000000000';

const RESOLVE = '/api/v1/internal/foods/refs/resolve';
const NUTRITION = `/api/v1/internal/foods/nutrition?ids=${PRIVATE_ID}`;
const REFS = {
    refs: [
        { kind: 'root', id: CATALOG_ID },
        { kind: 'root', id: PRIVATE_ID },
    ],
};

interface Answer {
    readonly status: number;
    readonly text: string;
    readonly headers: Headers;
}

interface Running {
    readonly call: (path: string, token?: string, body?: unknown) => Promise<Answer>;
    readonly app: INestApplication;
    readonly baseUrl: string;
}

/** Boot the service as `main.ts` does, with the given key set in its environment. */
async function boot(keySet: string): Promise<Running> {
    vi.stubEnv('STAGE', 'test');
    vi.stubEnv('DATABASE_URL', 'postgres://127.0.0.1:9/kitchensink_food');
    vi.stubEnv('USDA_API_KEY', 'test-key');
    vi.stubEnv('FOOD_PUBLIC_READER_JWKS', keySet);

    // After the environment: the config module validates it when it is imported.
    const { AppModule } = await import('../src/app.module.js');
    const app = await NestFactory.create(
        AppModule,
        FOOD_HTTP_SETUP.nestOptions({ logger: false, abortOnError: false }),
    );
    FOOD_HTTP_SETUP.configure(app);
    await app.listen(0);
    const baseUrl = `http://127.0.0.1:${String((app.getHttpServer().address() as AddressInfo).port)}`;

    return {
        app,
        baseUrl,
        call: async (path, token, body) => {
            const response = await fetch(`${baseUrl}${path}`, {
                method: body === undefined ? 'GET' : 'POST',
                headers: {
                    ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
                    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });

            return { status: response.status, text: await response.text(), headers: response.headers };
        },
    };
}

/** The known token with one claim changed and the signature of the original. */
function tampered(): string {
    const [head, claims, signature] = vector.token.split('.');
    const changed = { ...(JSON.parse(Buffer.from(claims ?? '', 'base64url').toString()) as object), sub: 'svc_recipe' };

    return [head, Buffer.from(JSON.stringify(changed)).toString('base64url'), signature].join('.');
}

const at = (seconds: number): void => {
    vi.setSystemTime(new Date((vector.issuedAtSeconds + seconds) * 1_000));
};

const held = vi.fn(() => Promise.resolve());

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(0);
    held.mockClear();
    vi.spyOn(TestPickedRootDao.prototype, 'markHeldByRealUser').mockImplementation(held);
    vi.spyOn(FoodDao.prototype, 'readRefFacts').mockImplementation(() =>
        Promise.resolve([
            makeFoodRefFacts({ id: CATALOG_ID, name: 'Broccoli, raw' }),
            makePrivateFoodRefFacts({ id: PRIVATE_ID }),
        ]),
    );
    vi.spyOn(FoodVariantDao.prototype, 'readFacts').mockImplementation(() => Promise.resolve([]));
});

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('the public-read routes', () => {
    let api: Running;

    beforeAll(async () => {
        api = await boot(`{"keys":[${vector.publicJwk}]}`);
    });

    afterAll(async () => {
        await api.app.close();
        vi.unstubAllEnvs();
    });

    it('accepts the known token, and refuses it changed or 121 s old', async () => {
        expect((await api.call(RESOLVE, vector.token, REFS)).status).toBe(200);
        expect((await api.call(RESOLVE, tampered(), REFS)).status).toBe(401);

        at(121);
        expect((await api.call(RESOLVE, vector.token, REFS)).status).toBe(401);
    });

    it('resolves a catalog food, answers a private one as absent, holds nothing and forbids any cache', async () => {
        const res = await api.call(RESOLVE, vector.token, REFS);
        const { entries } = resolveFoodRefsResponseSchema.parse(JSON.parse(res.text));

        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(entries.map((entry) => [entry.ref.id, entry.outcome])).toStrictEqual([
            [CATALOG_ID, 'found'],
            [PRIVATE_ID, 'absent'],
        ]);
        expect(held).not.toHaveBeenCalled();
    });

    it('answers the nutrition of a private food as unknown, and forbids any cache', async () => {
        const res = await api.call(NUTRITION, vector.token);

        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(foodNutritionBatchResponseSchema.parse(JSON.parse(res.text))).toMatchObject({
            unknownIds: [PRIVATE_ID],
        });
        expect(held).not.toHaveBeenCalled();
    });

    it('answers the recipe service’s client on both reads: a catalog food with its value, a private one as unknown', async () => {
        vi.spyOn(FoodDao.prototype, 'readNutritionBatch').mockImplementation((ids) =>
            Promise.resolve(
                [
                    {
                        id: CATALOG_ID,
                        status: 'RESOLVED' as const,
                        nutrients: [
                            {
                                nutrient: 'Energy',
                                infoodsTag: 'ENERC_KCAL',
                                unit: 'kcal',
                                basis: 'per_100g',
                                amount: '34',
                                trace: false,
                            },
                        ],
                        portions: [],
                    },
                ].filter((record) => ids.includes(record.id)),
            ),
        );
        vi.spyOn(FoodVariantDao.prototype, 'readNutrition').mockImplementation(() => Promise.resolve([]));
        vi.spyOn(FoodVariantDao.prototype, 'liveVariantRoots').mockImplementation(() => Promise.resolve(new Set()));
        const client = new FoodServiceClient({
            baseUrl: api.baseUrl,
            apiPrefix: '/api/v1/internal/foods',
            token: vector.token,
        });

        const resolved = await client.resolveRefs([{ kind: 'root', id: CATALOG_ID }]);
        const nutrition = await client.getNutrition([CATALOG_ID, PRIVATE_ID]);

        expect(resolved.entries).toMatchObject([{ outcome: 'found', name: 'Broccoli, raw' }]);
        expect(nutrition.unknownIds).toStrictEqual([PRIVATE_ID]);
        expect(nutrition.foods).toMatchObject([{ id: CATALOG_ID, caloriesPer100g: 34 }]);
    });

    it('refuses a nutrition list over the limit', async () => {
        const ids = Array.from({ length: 101 }, (_, index) => `01J${String(index).padStart(23, '0')}`);
        const res = await api.call(`/api/v1/internal/foods/nutrition?ids=${ids.join(',')}`, vector.token);

        expect(res.status).toBe(400);
        expect(JSON.parse(res.text)).toMatchObject({ code: 'BATCH_TOO_LARGE', details: { maxNames: 100 } });
    });

    it('answers one 401 for no token, a broken one and a forged one, before it reads the body', async () => {
        const answers = await Promise.all([
            api.call(RESOLVE, undefined, { refs: 'not-a-list' }),
            api.call(RESOLVE, 'not-a-token', REFS),
            api.call(RESOLVE, tampered(), REFS),
            api.call(NUTRITION),
        ]);

        expect(answers.map((answer) => answer.status)).toStrictEqual([401, 401, 401, 401]);
        expect(new Set(answers.map((answer) => answer.text)).size).toBe(1);
    });

    it.each([
        ['/v1/internal/foods/refs/resolve', REFS],
        [`/v1/internal/foods/nutrition?ids=${PRIVATE_ID}`, undefined],
    ])('has no deprecated alias at %s', async (path, body) => {
        expect((await api.call(path, vector.token, body)).status).toBe(404);
    });
});

describe('a key set that is not usable', () => {
    it('never stops food: health answers, both routes refuse, and one line is logged without the value', async () => {
        const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        // The config module validates the environment when it is imported, so this boot imports it again.
        vi.resetModules();
        const api = await boot('{"keys":[{"d":"private-part"');

        try {
            expect((await api.call('/health')).status).toBe(200);
            expect((await api.call(RESOLVE, vector.token, REFS)).status).toBe(401);
            expect((await api.call(NUTRITION, vector.token)).status).toBe(401);
            expect(logged.mock.calls.filter((call) => String(call.at(0)).includes('public-reader'))).toStrictEqual([
                ['the public-reader key set is not usable'],
            ]);
            expect(JSON.stringify(logged.mock.calls)).not.toContain('private-part');
        } finally {
            await api.app.close();
            vi.unstubAllEnvs();
        }
    });
});
