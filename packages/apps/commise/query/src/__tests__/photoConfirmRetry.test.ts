/**
 * The last step of a photo upload is sent once when the service answers 500: the service removed the uploaded file
 * by then, so sending the same name again could only fail. The app's real query client and the real recipe client
 * run here, over a stubbed `fetch`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RecipeServiceClient } from '@kitchensink/recipe-service-client';

import { createAppQueryClient } from '../queryClient.js';

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('confirming a photo upload through the app query client', () => {
    it('sends the last step exactly once when it is answered 500', async () => {
        const fetchStub = vi.fn<typeof fetch>(() =>
            Promise.resolve(Response.json({ message: 'fault' }, { status: 500 })),
        );
        const client = new RecipeServiceClient({
            baseUrl: 'https://recipes.example.test',
            token: 'tok',
            fetch: fetchStub,
        });
        const queryClient = createAppQueryClient('browser');
        const sent = queryClient
            .getMutationCache()
            .build(queryClient, {
                mutationFn: () => client.confirmPhotoUpload('recipe', { key: 'key', contentType: 'image/png' }),
            })
            .execute(undefined);
        const refused = expect(sent).rejects.toThrow();

        await vi.runAllTimersAsync();
        await refused;

        // The client also asks `/health` after a fault; only the last step itself is counted.
        const confirms = fetchStub.mock.calls.filter(
            ([sentTo]) => sentTo instanceof Request && sentTo.url.endsWith('/photos/confirm'),
        );
        expect(confirms).toHaveLength(1);
    });
});
