import { makeCooking } from '@commise/features-recipes/testing/session';
import { NotFoundError } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { FC, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useResumeCards, type ResumeViewer } from '../useResumeCards.js';

const SESSIONS = [{ recipeId: 'r1', entry: makeCooking(), timers: [] }];

describe('useResumeCards', () => {
    it('starts another cook’s card from nothing, not from the form the last cook’s settled in', async () => {
        const client = createFakeRecipeServiceClient();
        const reads = vi.spyOn(client, 'getRecipeById').mockRejectedValue(new NotFoundError('gone'));
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const wrapper: FC<{ readonly children: ReactNode }> = ({ children }) => (
            <QueryClientProvider client={queryClient}>
                <RecipeServiceProvider client={client}>{children}</RecipeServiceProvider>
            </QueryClientProvider>
        );
        const { result, rerender } = renderHook(
            (viewer: ResumeViewer) => useResumeCards(SESSIONS, viewer, Date.parse('2027-01-01T12:00:00Z')),
            { initialProps: { id: 'usr_1', known: true }, wrapper },
        );

        await waitFor(() => {
            expect(result.current.cards[0]?.card.kind).toBe('unavailable');
        });

        // The sign-out empties the cache, and the next cook's read does not answer yet.
        reads.mockImplementation(() => new Promise(() => {}));
        act(() => {
            queryClient.clear();
        });
        rerender({ id: 'usr_2', known: true });

        expect(result.current.cards[0]?.card.kind).toBe('loading');
    });
});
