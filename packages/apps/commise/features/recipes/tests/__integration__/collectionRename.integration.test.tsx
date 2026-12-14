/**
 * Integration: a renamed collection shows its new name in the Collections list (the device check
 * `collections` makes by hand, moved here by 901-C2).
 *
 * Composes the REAL `useCollectionsInfinite` read, the REAL `useUpdateCollection` mutation, TanStack Query and the real
 * `RecipeServiceClient` (request building and zod parsing), with only `fetch` doubled. The double is a tiny server: it
 * remembers the name, so a list read answers with whatever the last PATCH stored. What it proves that a cache-only unit
 * test cannot: the list the screen reads is under a key the rename invalidates, so it is read AGAIN from the server.
 * A list on a key outside the `collections` prefix would keep the old name, and this test reads it.
 */
import { makeCollection } from '@kitchensink/recipe-core/testing';
import { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import {
    RecipeServiceProvider,
    useCollectionsInfinite,
    useUpdateCollection,
} from '@kitchensink/recipe-service-client/hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

const COLLECTION_ID = '00000000-0000-4000-8000-0000000000c1';

const json = (body: unknown): Response =>
    new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

/** A client over a fetch double that stores the collection's name, and the number of list reads it served. */
function serve() {
    const state = { name: 'Dinners', listReads: 0 };
    const fetchDouble = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const url = input instanceof Request ? input.url : String(input);
        const method = input instanceof Request ? input.method : (init?.method ?? 'GET');
        const path = new URL(url).pathname;

        if (path === '/health') {
            return json({});
        }

        if (method === 'PATCH') {
            const body = JSON.parse(await (input instanceof Request ? input.text() : String(init?.body))) as {
                name: string;
            };
            state.name = body.name;

            return json(makeCollection({ id: COLLECTION_ID, name: state.name }));
        }

        state.listReads += 1;

        return json({
            data: [{ ...makeCollection({ id: COLLECTION_ID, name: state.name }), recipeCount: 0, coverPhotoUrls: [] }],
            total: 1,
            page: 1,
            pageSize: 20,
            hasMore: false,
        });
    };

    return {
        state,
        client: new RecipeServiceClient({ baseUrl: 'https://recipes.test', token: 'tok', fetch: fetchDouble }),
    };
}

afterEach(cleanup);

describe('renaming a collection (integration)', () => {
    it('reads the Collections list again, and the list shows the new name', async () => {
        const { state, client } = serve();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const wrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={queryClient}>
                <RecipeServiceProvider client={client}>{children}</RecipeServiceProvider>
            </QueryClientProvider>
        );
        const { result } = renderHook(() => ({ list: useCollectionsInfinite(), rename: useUpdateCollection() }), {
            wrapper,
        });

        await waitFor(() => expect(result.current.list.data?.pages[0]?.data[0]?.name).toBe('Dinners'));

        await act(async () => {
            await result.current.rename.mutateAsync({ id: COLLECTION_ID, request: { name: 'Weeknights' } });
        });

        await waitFor(() => expect(result.current.list.data?.pages[0]?.data[0]?.name).toBe('Weeknights'));
        expect(state.listReads).toBe(2);
    });
});
