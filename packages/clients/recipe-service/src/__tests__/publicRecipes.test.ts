import { describe, expect, it, vi } from 'vitest';

import { RecipeServiceClientError } from '../errors.js';
import { getPublicRecipeAddress, isPublicRecipeRetired } from '../publicRecipes.js';

const PUBLIC_ID = '0f0f0f0f-0000-4000-8000-00000000000b';

function answering(status: number, body: unknown) {
    return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

const { signal: SIGNAL } = new AbortController();

const options = (fetchDouble: typeof fetch) => ({
    baseUrl: 'https://recipe.test/',
    fetch: fetchDouble,
    signal: SIGNAL,
});

describe('isPublicRecipeRetired', () => {
    it('asks the route without a credential and gives its answer', async () => {
        const fetchDouble = answering(200, { retired: true });

        await expect(isPublicRecipeRetired(options(fetchDouble), 'en-US', 'a/b')).resolves.toBe(true);
        expect(fetchDouble.mock.calls).toEqual([
            ['https://recipe.test/api/v1/public/en-US/recipes/a%2Fb/retired', { signal: SIGNAL }],
        ]);
    });

    it.each([
        [404, { code: 'NOT_AVAILABLE' }],
        [429, { code: 'TOO_MANY_REQUESTS', message: 'slow down' }],
        [500, 'broken'],
    ])('throws for a %d, with its status', async (status, body) => {
        const asked = isPublicRecipeRetired(options(answering(status, body)), 'en-US', PUBLIC_ID);

        await expect(asked).rejects.toBeInstanceOf(RecipeServiceClientError);
        await expect(asked).rejects.toMatchObject({ status });
    });

    it('throws for a body of another shape', async () => {
        await expect(
            isPublicRecipeRetired(options(answering(200, { retired: 'yes' })), 'en-US', PUBLIC_ID),
        ).rejects.toThrow();
    });
});

describe('getPublicRecipeAddress', () => {
    it('asks the route without a credential and gives the public id', async () => {
        const fetchDouble = answering(200, { publicId: PUBLIC_ID });

        await expect(getPublicRecipeAddress(options(fetchDouble), 'en-US', 'row-id')).resolves.toBe(PUBLIC_ID);
        expect(fetchDouble.mock.calls).toEqual([
            ['https://recipe.test/api/v1/public/en-US/recipes/row-id/address', { signal: SIGNAL }],
        ]);
    });

    it('gives nothing for the not-available answer', async () => {
        await expect(
            getPublicRecipeAddress(options(answering(404, { code: 'NOT_AVAILABLE' })), 'en-US', PUBLIC_ID),
        ).resolves.toBeUndefined();
    });

    it('throws for a 404 whose body is not JSON, with its status', async () => {
        const fetchDouble = vi.fn<typeof fetch>(() => Promise.resolve(new Response('<html>', { status: 404 })));

        await expect(getPublicRecipeAddress(options(fetchDouble), 'en-US', PUBLIC_ID)).rejects.toMatchObject({
            status: 404,
        });
    });

    it.each([
        [404, { message: 'no such route' }],
        [429, { code: 'TOO_MANY_REQUESTS', message: 'slow down' }],
        [503, 'down'],
    ])('throws for another %d, with its status', async (status, body) => {
        const asked = getPublicRecipeAddress(options(answering(status, body)), 'en-US', PUBLIC_ID);

        await expect(asked).rejects.toMatchObject({ status });
    });
});
