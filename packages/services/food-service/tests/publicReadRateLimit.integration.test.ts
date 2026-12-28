/**
 * The per-address cap on the data sources list, over a real HTTP listener. Booted by `support/mockedFoodsApi.ts` with
 * the read doubled. The callers are `X-Forwarded-For` chains as our proxies write them: whatever the client sent, then
 * the address the network saw, then the network node the load balancer saw.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@kitchensink/clerk-verify', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@kitchensink/clerk-verify')>();

    return { ...actual, verifyClerkToken: vi.fn() };
});

import { verifyClerkToken } from '@kitchensink/clerk-verify';

import { PUBLIC_READ_PER_ADDRESS_LIMIT } from '../src/common/throttle/throttle.config.js';
import { foodErrorSchema } from '../src/foods/foods.schema.js';
import { bootMockedFoodsApi, principalFor, type MockedFoodsApi } from './support/mockedFoodsApi.js';

const PATH = '/api/v1/foods/sources';
const NETWORK_NODE = '203.0.113.2';

describe.each([2, 1])('the per-address cap on the public read, behind %i proxies', (hops) => {
    let api: MockedFoodsApi;

    /** Ask as one caller: `forged` is what the client wrote itself, left of what our proxies append. */
    function read(address: string, options: { token?: string; forged?: string } = {}) {
        const chain = [options.forged, address, hops === 2 ? NETWORK_NODE : undefined].filter(
            (entry) => entry !== undefined,
        );

        return api.call('GET', PATH, { token: options.token, headers: { 'x-forwarded-for': chain.join(', ') } });
    }

    beforeEach(async () => {
        vi.stubEnv('FOOD_TRUSTED_PROXY_HOPS', String(hops));
        vi.mocked(verifyClerkToken).mockImplementation(
            (token: string) =>
                new Promise((resolve) => {
                    resolve(principalFor(token));
                }),
        );
        api = await bootMockedFoodsApi({ foodDao: {}, citedSources: { listCitedDatasets: () => Promise.resolve([]) } });
    });

    afterEach(async () => {
        await api.close();
        vi.unstubAllEnvs();
    });

    /** Use up one caller's window. */
    async function exhaust(address: string): Promise<void> {
        for (let request = 1; request <= PUBLIC_READ_PER_ADDRESS_LIMIT; request += 1) {
            expect((await read(address)).status, `request ${request}`).toBe(200);
        }
    }

    it('refuses one address past the limit, whatever it writes in the header, and admits another', async () => {
        await exhaust('198.51.100.7');

        const refused = await read('198.51.100.7');

        expect(refused.status).toBe(429);
        expect(foodErrorSchema.parse(refused.body)).toMatchObject({ code: 'REQUESTER_LIMIT_REACHED' });
        expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
        expect((await read('198.51.100.7', { forged: '192.0.2.1' })).status).toBe(429);
        // A signed-in cook at that address shares the count: the request is the same.
        expect((await read('198.51.100.7', { token: 'author' })).status).toBe(429);
        expect((await read('198.51.100.8')).status).toBe(200);
    });

    it('counts one IPv6 network as one address', async () => {
        await exhaust('2001:db8:1:2::1');

        expect((await read('2001:db8:1:2:ffff::9')).status).toBe(429);
        expect((await read('2001:db8:1:3::1')).status).toBe(200);
    });
});
