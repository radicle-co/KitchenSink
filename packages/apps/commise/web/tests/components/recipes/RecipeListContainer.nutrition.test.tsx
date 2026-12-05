// @vitest-environment jsdom
/**
 * The recipe-list container's half of the deferred calorie lookup: it turns "these recipes are on screen"
 * into ONE nutrition batch and hands every card a slot over that one promise.
 *
 * Three failures this pins, all of which render plausibly and none of which a per-card test can see:
 *
 *  1. **N requests instead of one.** Deriving a promise per card passes every visual assertion and issues one
 *     POST per card — twenty round trips for a twenty-card page, against an endpoint whose whole point is
 *     that it is a batch.
 *  2. **Re-batching on a keystroke.** The container filters the loaded page CLIENT-side (search box + facet
 *     chips). Wiring the lookup to the FILTERED rows re-batches on every keystroke and every chip press —
 *     the visible symptom being every chip on screen flicking back to a skeleton as you type.
 *  3. **A blank figure where a skeleton belongs.** A card whose id the container never asked about renders
 *     nothing at all, which is indistinguishable from an honest "no figure" — so the request must cover the
 *     page the query actually loaded.
 *
 * ⚠️ SUSPENSE CONVENTION (`src/components/home/__tests__/RecipeWidgetSlot.test.tsx:11-22`): resolve a
 * Suspense with `await act(...)`, never `findBy`/`waitFor` — polling wedges the retry in a Vitest worker.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { recipeQueries } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import type { RecipeNutritionResponse } from '@kitchensink/schema-recipe';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderWithRecipeClient } from '@commise/test-utils';

import { RecipeListContainer } from '@/components/recipes/RecipeListContainer';

import { makeRecipe as makeBaseRecipe, makeRecipesPage } from './__fixtures__/recipeFixtures';

/** A published public recipe: its card is named by its title alone, so these tests find it by that name. */
const makeRecipe = (overrides: Parameters<typeof makeBaseRecipe>[0] = {}) =>
    makeBaseRecipe({ status: 'published', visibility: 'public', ...overrides });

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

// The grid/list choice is an account setting (ADR-0059), covered over a real cache in `src/components/recipes/__tests__`.
vi.mock('@/hooks/useRecipeViewSetting', () => ({
    useRecipeViewSetting: () => ({ viewChoice: undefined, chooseView: () => undefined, saveFailed: false }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: pushMock }) }));

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

// Real UUIDs: the batch request is validated against the published zod before it leaves the client, so a
// `rec_1`-style id would be rejected at the boundary rather than reaching the assertion.
const PASTA = '00000000-0000-4000-8000-00000000000a';
const ROAST = '00000000-0000-4000-8000-00000000000b';

const PAGE = makeRecipesPage([
    makeRecipe({ id: PASTA, title: 'Weeknight Pasta' }),
    makeRecipe({ id: ROAST, title: 'Sunday Roast' }),
]);

/** A `known` reading, with the macros the wire requires (a card reads only the calories). */
const known = (caloriesPerServing: number) =>
    ({
        state: 'known',
        caloriesPerServing,
        proteinG: 12,
        carbsG: 40,
        fatG: 18,
        isComplete: true,
        freshness: 'fresh',
    }) as const;

const NUTRITION: RecipeNutritionResponse = {
    nutrition: {
        [PASTA]: known(420),
        [ROAST]: { state: 'unaccounted', reason: 'no_resolved_ingredients' },
    },
};

/** A client whose list resolves the fixture page and whose nutrition batch is a spy under test. */
function clientWithNutrition(nutrition: () => Promise<RecipeNutritionResponse>) {
    const client = createFakeRecipeServiceClient();
    vi.spyOn(client, 'listRecipes').mockResolvedValue(PAGE);
    const batch = vi.spyOn(client, 'getRecipeNutrition').mockImplementation(nutrition);

    return { client, batch };
}

/**
 * Render and settle, deterministically. FOUR things happen in sequence — the list/collection query resolves,
 * React commits it, the container derives the ids and starts the batch, and each card's Suspense retries —
 * and each step queues its successor. One macrotask drain covers them on an idle machine and NOT under a
 * loaded parallel run, which is how this shows up as an order-dependent failure rather than a real one. So
 * drain a small fixed number of times: still no DOM POLLING (the Suspense convention above), just enough
 * turns for a chain whose length is known.
 */
const SETTLE_ROUNDS = 4;

const settle = async (): Promise<void> => {
    for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
    }
};

const renderList = async (client: ReturnType<typeof clientWithNutrition>['client']) => {
    renderWithRecipeClient(<RecipeListContainer locale="en" />, client);
    await settle();
};

describe('RecipeListContainer — the deferred calorie lookup', () => {
    it('issues ONE batch request for the whole page, not one per card', async () => {
        const { client, batch } = clientWithNutrition(async () => NUTRITION);

        await renderList(client);

        expect(batch, 'a page of N cards is ONE read').toHaveBeenCalledTimes(1);
        expect(batch.mock.calls[0]?.[0], 'the request covers every recipe the page loaded').toStrictEqual([
            PASTA,
            ROAST,
        ]);
    });

    it('shows a calorie SKELETON on every card while the batch is in flight', async () => {
        const { client } = clientWithNutrition(() => new Promise<RecipeNutritionResponse>(() => undefined));

        await renderList(client);

        expect(screen.getAllByRole('link', { name: 'Weeknight Pasta' })).toHaveLength(1);
        expect(screen.getAllByText('Loading calories')).toHaveLength(2);
    });

    it('shows the figure on the card that has one, and NOTHING on the card that does not', async () => {
        const { client } = clientWithNutrition(async () => NUTRITION);

        await renderList(client);

        expect(screen.getByRole('img', { name: '420 cal' })).toBeInTheDocument();
        // `unaccounted` is a terminal answer with no figure — the card's absent-value rule, never a spinner.
        expect(screen.queryAllByText('Loading calories')).toHaveLength(0);
        expect(screen.queryAllByRole('img', { name: /cal/u })).toHaveLength(1);
    });

    // ⛔ THE INVARIANT, end to end. Note the FAKE TIMERS: the read seam sets `retry: 1` (its own option, which
    // a test `QueryClient`'s `retry: false` default does NOT override), so a failed batch is retried behind
    // TanStack's ~1s backoff before it settles. Draining that with a real wait would be a one-second test; not
    // draining it at all would assert the skeleton is gone at a moment when it legitimately is not, and then
    // "pass" for the wrong reason the day the retry is removed.
    it('renders every card WITHOUT a figure or a spinner once a REJECTED batch has exhausted its retry', async () => {
        vi.useFakeTimers();

        try {
            const { client, batch } = clientWithNutrition(async () => {
                throw new Error('food service unavailable');
            });

            renderWithRecipeClient(<RecipeListContainer locale="en" />, client);
            // TWO turns, in order. The list is a SUSPENSE read, so its rows — and with them the batch — commit only when
            // `act` flushes; a single advance would spend its whole window before the first attempt existed, and the
            // retry scheduled behind it would never run.
            await act(async () => {
                await vi.advanceTimersByTimeAsync(0);
            });
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5_000);
            });

            expect(batch, 'the batch was attempted, then retried once').toHaveBeenCalledTimes(2);
            expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
            expect(screen.queryByText('Loading calories'), 'a failed batch must not leave a spinner').toBeNull();
            expect(screen.queryByRole('img', { name: /cal/u })).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    // ⛔ The keystroke case. Filtering is a VIEW concern over an already-loaded page; the read is the page.
    it('does NOT re-batch when the viewer narrows the list by typing', async () => {
        const user = userEvent.setup();
        const { client, batch } = clientWithNutrition(async () => NUTRITION);

        await renderList(client);
        expect(batch).toHaveBeenCalledTimes(1);

        await act(async () => {
            await user.type(screen.getByRole('searchbox', { name: 'Search your recipes' }), 'pasta');
        });

        expect(screen.queryByRole('button', { name: 'Sunday Roast' }), 'the filter did apply').toBeNull();
        expect(batch, 'filtering the loaded page is not a new read').toHaveBeenCalledTimes(1);
        // And the surviving card keeps its settled figure rather than blinking back to a skeleton.
        expect(screen.getByRole('img', { name: '420 cal' })).toBeInTheDocument();
        expect(screen.queryByText('Loading calories')).toBeNull();
    });

    it('asks for nothing at all when the viewer has no recipes', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(makeRecipesPage([]));
        const batch = vi.spyOn(client, 'getRecipeNutrition');

        renderWithRecipeClient(<RecipeListContainer locale="en" />, client);
        await settle();

        expect(screen.getByText('Your recipe box is empty')).toBeInTheDocument();
        expect(batch, 'an empty batch is a guaranteed 400 — it must never be sent').not.toHaveBeenCalled();
    });
});

/**
 * ADR-0079: the calorie lookup never holds anything up. A new sort is a new library key read under `useDeferredValue`,
 * and the cards on screen carry calorie slots. Under ADR-0021 those slots suspended on the batch, and a committed
 * skeleton's retry lane could run ahead of the pinged sort. Here the lookup never settles, and the skeletons are on
 * screen before the sort is chosen.
 */
describe('RecipeListContainer — calories never hold back a new sort (ADR-0079)', () => {
    it('re-orders the cards for a new sort while the calorie lookup is still in flight', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const byTitle = makeRecipesPage([
            makeRecipe({ id: ROAST, title: 'Sunday Roast' }),
            makeRecipe({ id: PASTA, title: 'Weeknight Pasta' }),
        ]);
        vi.spyOn(client, 'listRecipes').mockImplementation(async (params) =>
            params?.sortBy === 'title' ? byTitle : PAGE,
        );
        vi.spyOn(client, 'getRecipeNutrition').mockReturnValue(new Promise<RecipeNutritionResponse>(() => undefined));

        await renderList(client);
        expect(screen.getAllByText('Loading calories')).toHaveLength(2);
        const titlesInOrder = (): string[] =>
            screen
                .getAllByRole('link')
                .map((link) => link.getAttribute('aria-label') ?? link.textContent ?? '')
                .filter((name) => name === 'Weeknight Pasta' || name === 'Sunday Roast');
        expect(titlesInOrder()).toEqual(['Weeknight Pasta', 'Sunday Roast']);

        await user.click(screen.getByRole('button', { name: 'Sort: Recently edited' }));
        await user.click(await screen.findByRole('menuitemradio', { name: 'A–Z' }));

        // The default wait: the new order needs the list read only, never the calories.
        await waitFor(() => expect(titlesInOrder()).toEqual(['Sunday Roast', 'Weeknight Pasta']));
    });
});

/**
 * The SERVER half. `/recipes` prefetches the list, so its rows render during the Next server pass — and a nutrition
 * read started there runs with a token source that has no session, and suspends a card boundary the server cannot
 * finish. React then client-renders every such boundary on hydration and reports each one as a recoverable error:
 * one phantom error per card, per page view, drowning the signal a real SSR crash would send.
 */
describe('RecipeListContainer — the deferred calorie lookup across the server render', () => {
    /** The request's cache after a SUCCESSFUL `/recipes` prefetch. */
    function prefetchedQueryClient(client: ReturnType<typeof clientWithNutrition>['client']): QueryClient {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

        // The whole-library read (slice 4, A11) caches chunks, not pages.
        queryClient.setQueryData(recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey, {
            pages: [{ data: PAGE.data, total: PAGE.total, hasMore: false, nextFirstPage: 2 }],
            pageParams: [1],
        });

        return queryClient;
    }

    function page(client: ReturnType<typeof clientWithNutrition>['client'], queryClient: QueryClient): ReactNode {
        return (
            <LocaleProvider locale="en">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <RecipeListContainer locale="en" />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
    }

    it('⛔ a server render of the prefetched rows starts NO nutrition read', () => {
        const { client, batch } = clientWithNutrition(async () => NUTRITION);

        const html = renderToString(page(client, prefetchedQueryClient(client)));

        expect(html, 'the prefetched rows ship in the HTML').toContain('Weeknight Pasta');
        // Each card still reserves the chip's box, so the figure arriving after hydration shifts nothing.
        expect(html).toContain('Loading calories');
        expect(batch).not.toHaveBeenCalled();
    });

    it('hydrates with no recoverable error, and starts the ONE batch only once hydrated', async () => {
        const { client, batch } = clientWithNutrition(async () => NUTRITION);
        const container = document.createElement('div');
        container.innerHTML = renderToString(page(client, prefetchedQueryClient(client)));
        document.body.append(container);
        const onRecoverableError = vi.fn();

        await act(async () => {
            hydrateRoot(container, page(client, prefetchedQueryClient(client)), { onRecoverableError });
        });
        await settle();

        expect(onRecoverableError).not.toHaveBeenCalled();
        expect(batch).toHaveBeenCalledTimes(1);
        container.remove();
    });
});
