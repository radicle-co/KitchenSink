import { describe, expect, it, vi } from 'vitest';

import { RecipeServiceClient } from '../client.js';
import { FetchUnavailableError, NotFoundError, ServiceUnreachableError } from '../errors.js';

const PUBLIC_ID = '0f0f0f0f-0000-4000-8000-00000000000b';

function answering(status: number, body: string, headers: Record<string, string> = {}) {
    return vi.fn<typeof fetch>(() =>
        Promise.resolve(new Response(body, { status, headers: { 'content-type': 'application/json', ...headers } })),
    );
}

const clientOf = (fetchDouble: typeof fetch, extra: { token?: () => Promise<string>; timeoutMs?: number } = {}) =>
    new RecipeServiceClient({ baseUrl: 'https://recipe.test/', fetch: fetchDouble, ...extra });

const asked = (fetchDouble: ReturnType<typeof answering>): Request => {
    const [request] = fetchDouble.mock.calls[0] ?? [];

    if (!(request instanceof Request)) {
        throw new Error('no request was made');
    }

    return request;
};

describe('isPublicRecipeRetired', () => {
    it('asks the route and gives its answer', async () => {
        const fetchDouble = answering(200, '{"retired":true}');

        await expect(clientOf(fetchDouble).isPublicRecipeRetired('en-US', 'a/b')).resolves.toBe(true);
        expect(asked(fetchDouble).url).toBe('https://recipe.test/api/v1/public/en-US/recipes/a%2Fb/retired');
        expect(fetchDouble).toHaveBeenCalledOnce();
    });

    it('sends no credential, also when the client has a token', async () => {
        const token = vi.fn(() => Promise.resolve('secret'));
        const fetchDouble = answering(200, '{"retired":false}');

        await clientOf(fetchDouble, { token }).isPublicRecipeRetired('en-US', PUBLIC_ID);

        expect(asked(fetchDouble).headers.get('authorization')).toBeNull();
        expect(token).not.toHaveBeenCalled();
    });

    it('throws for a 200 of another shape', async () => {
        await expect(
            clientOf(answering(200, '{"retired":"yes"}')).isPublicRecipeRetired('en-US', PUBLIC_ID),
        ).rejects.toThrow();
    });

    it('throws for a 503 with its status', async () => {
        await expect(clientOf(answering(503, 'down')).isPublicRecipeRetired('en-US', PUBLIC_ID)).rejects.toMatchObject({
            status: 503,
        });
    });
});

describe('getPublicRecipeAddress', () => {
    const ask = (fetchDouble: typeof fetch, timeoutMs?: number): Promise<string | undefined> =>
        clientOf(fetchDouble, timeoutMs === undefined ? {} : { timeoutMs }).getPublicRecipeAddress('en-US', PUBLIC_ID);

    it('gives the public id, and sends no credential', async () => {
        const token = vi.fn(() => Promise.resolve('secret'));
        const fetchDouble = answering(200, JSON.stringify({ publicId: PUBLIC_ID }));

        await expect(clientOf(fetchDouble, { token }).getPublicRecipeAddress('en-US', 'row-id')).resolves.toBe(
            PUBLIC_ID,
        );
        expect(asked(fetchDouble).url).toBe('https://recipe.test/api/v1/public/en-US/recipes/row-id/address');
        expect(asked(fetchDouble).headers.get('authorization')).toBeNull();
        expect(token).not.toHaveBeenCalled();
    });

    it.each([
        ['the not-available answer', '{"code":"NOT_AVAILABLE"}'],
        ['the body with more in it', '{"code":"NOT_AVAILABLE","extra":1}'],
    ])('gives nothing for %s', async (_case, body) => {
        await expect(ask(answering(404, body))).resolves.toBeUndefined();
    });

    it.each([
        ['other JSON', '{"message":"Cannot GET"}', NotFoundError],
        ['a page that is not JSON', '<html>', ServiceUnreachableError],
    ])('throws for a 404 with %s', async (_case, body, error) => {
        await expect(ask(answering(404, body))).rejects.toBeInstanceOf(error);
    });

    it('throws for a 429 with the wait the service asks for', async () => {
        await expect(ask(answering(429, '{}', { 'retry-after': '60' }))).rejects.toMatchObject({
            status: 429,
            retryAfterSeconds: 60,
        });
    });

    it('throws for a 503 with its status', async () => {
        await expect(ask(answering(503, 'down'))).rejects.toMatchObject({ status: 503 });
    });

    it('throws when the service does not answer in time', async () => {
        const never = vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined));

        await expect(ask(never, 5)).rejects.toBeInstanceOf(FetchUnavailableError);
    });

    it('throws for a 200 of another shape', async () => {
        await expect(ask(answering(200, '{"publicId":7}'))).rejects.toThrow();
    });
});
