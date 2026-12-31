/**
 * Integration — the service-principal account routes under a per-user limit of one request, over the real module with
 * mocked data access. The signed-in route in the same app is the control: it is refused on its second call.
 */
import 'reflect-metadata';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { BootedServiceApp } from '@kitchensink/service-test-harness';

import { ErasureService } from '../../../src/account/erasure.service.js';
import { FoodLookupsDal } from '../../../src/ingredients/dal/foodLookups.dal.js';
import { generateClerkKeypair, mintToken } from '../../../tests/support/jwt.js';
import { bootMockedRecipeApp } from '../../../tests/support/mockedRecipeApp.js';
import { generateServiceKeypair, signServiceErasureToken } from '../../../tests/support/serviceToken.js';

// Before the imports: the limit is read when its module loads.
const savedLimit = vi.hoisted(() => {
    const saved = process.env['RATE_LIMIT_READ'];

    process.env['RATE_LIMIT_READ'] = '1';

    return saved;
});

const AZP = 'https://recipes-service-routes.example.com';
const OWNER = '01JSVCROUTESLIMIT0000000A1';
const clerk = generateClerkKeypair();

let booted: BootedServiceApp;
let serviceToken: string;

beforeAll(async () => {
    const service = await generateServiceKeypair();

    vi.stubEnv('RECIPE_SERVICE_PRINCIPAL_JWT_KEY', service.publicKeyPem);
    vi.stubEnv('CLERK_JWT_KEY', clerk.publicKeyPem);
    vi.stubEnv('CLERK_AUTHORIZED_PARTIES', AZP);
    vi.stubEnv('RECIPE_DEV_AUTH_USER_ID', '');
    booted = await bootMockedRecipeApp({
        doubles: [
            {
                provide: ErasureService,
                useValue: {
                    requestServiceErasure: () => Promise.resolve({ status: 'completed', triggerSource: 'service' }),
                },
            },
            { provide: FoodLookupsDal, useValue: { referencedFoodIdsAmong: () => Promise.resolve([]) } },
        ],
    });
    serviceToken = await signServiceErasureToken(service.privateKeyPem, { ownerId: OWNER });
});

afterAll(async () => {
    await booted?.close();
    vi.unstubAllEnvs();

    if (savedLimit === undefined) {
        delete process.env['RATE_LIMIT_READ'];
    } else {
        process.env['RATE_LIMIT_READ'] = savedLimit;
    }
});

const post = (path: string, body: object, authorization?: string): Promise<Response> =>
    fetch(`${booted.baseUrl}/api/v1/internal/account/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(authorization === undefined ? {} : { authorization }) },
        body: JSON.stringify(body),
    });

describe('recipe-service — service routes and the per-user limit', () => {
    it.each([
        ['erasure', {}, 202],
        ['food-references', { foodIds: ['food_a'] }, 200],
    ])('answers three calls without a token with 401, then the signed call, on %s', async (path, body, status) => {
        for (let call = 0; call < 3; call += 1) {
            expect((await post(path, body)).status).toBe(401);
        }

        expect((await post(path, body, `Bearer ${serviceToken}`)).status).toBe(status);
    });

    it('control: the second call of a signed-in route is refused', async () => {
        const token = mintToken(clerk.privateKeyPem, { sub: 'user_routes', azp: AZP, externalId: OWNER });
        const list = (): Promise<Response> =>
            fetch(`${booted.baseUrl}/api/v1/collections`, { headers: { authorization: `Bearer ${token}` } });

        expect((await list()).status).not.toBe(429);
        expect((await list()).status).toBe(429);
    });
});
