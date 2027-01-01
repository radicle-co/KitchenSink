/**
 * The signed-out lookups of a recipe's address over a REAL socket, through the client's REAL transport (`ky` over the
 * platform `fetch`, no injected double): the request as it arrives, and each answer as the client reads it.
 */
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';

import { RecipeServiceClient, ServiceUnreachableError } from '../index.js';

const PUBLIC_ID = '0f0f0f0f-0000-4000-8000-00000000000b';

let server: Server | undefined;

/** A server that answers every request the same way. @sideEffect Listens on an ephemeral port. */
async function startServer(status: number, body: string, headers: Record<string, string> = {}) {
    const received: { url: string; headers: IncomingHttpHeaders }[] = [];

    server = createServer((req, res) => {
        received.push({ url: req.url ?? '', headers: req.headers });
        res.writeHead(status, { 'content-type': 'application/json', ...headers });
        res.end(body);
    });

    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));

    const client = new RecipeServiceClient({
        baseUrl: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
        token: 'secret',
    });

    return { client, received };
}

describe('the public address lookups over a real socket', () => {
    afterEach(() => {
        server?.closeAllConnections();
        server?.close();
        server = undefined;
    });

    it('asks without a credential and reads both answers', async () => {
        const retired = await startServer(200, '{"retired":true}');

        await expect(retired.client.isPublicRecipeRetired('en-GB', PUBLIC_ID)).resolves.toBe(true);
        expect(retired.received.map(({ url }) => url)).toEqual([`/api/v1/public/en-GB/recipes/${PUBLIC_ID}/retired`]);
        expect(retired.received[0]?.headers['authorization']).toBeUndefined();

        server?.close();
        const address = await startServer(200, JSON.stringify({ publicId: PUBLIC_ID }));

        await expect(address.client.getPublicRecipeAddress('en-GB', PUBLIC_ID)).resolves.toBe(PUBLIC_ID);
    });

    it('gives nothing for the not-available answer', async () => {
        const { client } = await startServer(404, '{"code":"NOT_AVAILABLE"}');

        await expect(client.getPublicRecipeAddress('en-US', PUBLIC_ID)).resolves.toBeUndefined();
    });

    it('reads a 404 page that is not JSON as no service', async () => {
        const { client } = await startServer(404, 'no rule', { 'content-type': 'text/plain' });

        await expect(client.getPublicRecipeAddress('en-US', PUBLIC_ID)).rejects.toBeInstanceOf(ServiceUnreachableError);
    });

    it('carries the wait of a 429', async () => {
        const { client } = await startServer(429, '{}', { 'retry-after': '60' });

        await expect(client.isPublicRecipeRetired('en-US', PUBLIC_ID)).rejects.toMatchObject({
            status: 429,
            retryAfterSeconds: 60,
        });
    });
});
