/**
 * Integration: a renamed collection shows its new name in the Collections list (the device check
 * `collections` makes by hand, moved here by 901-C2).
 *
 * Composes the REAL `useCollectionsInfinite` read, the REAL `useUpdateCollection` mutation, TanStack Query and the real
 * `RecipeServiceClient` (request building and zod parsing), with only `fetch` doubled (`twoOrigins`). The route is a
 * tiny server: it remembers the name, so a list read answers with whatever the last PATCH stored. What it proves that a
 * cache-only unit test cannot: the list the screen reads is under a key the rename invalidates, so it is read AGAIN
 * from the server. A list on a key outside the `collections` prefix would keep the old name, and this test reads it.
 */
import { makeCollection } from '@kitchensink/recipe-core/testing';
import {
    RecipeServiceProvider,
    useCollectionsInfinite,
    useUpdateCollection,
} from '@kitchensink/recipe-service-client/hooks';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { json, twoOrigins, type RecordedRequest } from './twoOrigins.js';

const COLLECTION_ID = '00000000-0000-4000-8000-0000000000c1';

/** Whether a PATCH body names the collection's new name. */
const isRenameBody = (body: unknown): body is { readonly name: string } =>
    typeof body === 'object' && body !== null && 'name' in body && typeof body.name === 'string';

/** A recipe route that stores the collection's name: a PATCH sets it, a list read answers with it. */
function storedNameRoute() {
    let name = 'Dinners';

    return (request: RecordedRequest): Response => {
        if (request.method === 'PATCH' && isRenameBody(request.body)) {
            name = request.body.name;

            return json(makeCollection({ id: COLLECTION_ID, name }));
        }

        return json({
            data: [{ ...makeCollection({ id: COLLECTION_ID, name }), recipeCount: 0, coverPhotoUrls: [] }],
            total: 1,
            page: 1,
            pageSize: 20,
            hasMore: false,
        });
    };
}

afterEach(cleanup);

describe('renaming a collection (integration)', () => {
    it('reads the Collections list again, and the list shows the new name', async () => {
        const origins = twoOrigins({ recipe: storedNameRoute() });
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const wrapper = ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={queryClient}>
                <RecipeServiceProvider client={origins.recipes}>{children}</RecipeServiceProvider>
            </QueryClientProvider>
        );
        const { result } = renderHook(() => ({ list: useCollectionsInfinite(), rename: useUpdateCollection() }), {
            wrapper,
        });
        const listReads = () => origins.sentTo('recipe').filter((each) => each.method === 'GET');

        await waitFor(() => {
            expect(result.current.list.data?.pages[0]?.data[0]?.name).toBe('Dinners');
        });

        await act(async () => {
            await result.current.rename.mutateAsync({ id: COLLECTION_ID, request: { name: 'Weeknights' } });
        });

        await waitFor(() => {
            expect(result.current.list.data?.pages[0]?.data[0]?.name).toBe('Weeknights');
        });
        expect(listReads()).toHaveLength(2);
    });
});
