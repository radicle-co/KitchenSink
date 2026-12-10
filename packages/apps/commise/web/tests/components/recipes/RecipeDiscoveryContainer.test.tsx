/**
 * Component tests for RecipeDiscoveryContainer (T076 web public-discovery wiring, U7 overhaul). Covers the
 * states the container projects onto the shared building blocks — loading, populated, empty/no-match, error
 * (with retry) — plus the U7 behaviours: the search FETCH is debounced while the input echoes immediately,
 * and with no active query/filter the surface shows the curated browse rails (not a bare stream), whose
 * "see all" reveals the full sorted list.
 *
 * A URL filter (`tags=quick`) is the lever used to put the container into RESULT-LIST mode for the tests
 * that exercise the flat list — with neither a query nor a filter the container is in BROWSE mode by design.
 *
 * The final block covers the U7 recent-search memory through the REAL `localStorage` adapter: only a search
 * that actually ran is recorded, a persisted history survives a fresh mount, choosing one runs it, and
 * clear-all empties both the panel and storage.
 *
 * Wiring seam: `renderWithRecipeClient` mounts the container through the REAL `useInfiniteSearchRecipes` /
 * `useCloneRecipe` hooks over a network-guarded fake `RecipeServiceClient`, stubbed per test with
 * `vi.spyOn(client, 'searchRecipes' | 'cloneRecipe')`. The Next router mocks and the `replaceState` spy
 * stay as before.
 */
import { EMPTY_RECIPE_FILTERS, discoverySearchParams, recentSearchesKeyFor } from '@commise/features-recipes';
import { LocaleProvider } from '@commise/i18n/react';
import { SnackbarHost } from '@commise/ui/snackbar';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { recipeQueries, type RecipeSearchResponse } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider, recipeServiceKeys } from '@kitchensink/recipe-service-client/hooks';
import { RecipeSearchSortBy } from '@kitchensink/recipe-core';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import type { RecipeNutritionResponse } from '@kitchensink/recipe-service-client';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecipeDiscoveryContainer } from '@/components/recipes/RecipeDiscoveryContainer';

import { renderWithSnackbar } from './__fixtures__/renderCollectionDetail';
import { makeSearchFacets, makeSearchResponse, makeSearchResult } from './__fixtures__/discoveryFixtures';
import { makePublicRecipe, makeRecipeDetail } from './__fixtures__/recipeFixtures';

const { pushMock, nav } = vi.hoisted(() => ({
    pushMock: vi.fn(),
    // The container reads the search criteria from the URL. `nav.params` is the current query; a test sets
    // it to simulate a shared/reloaded filtered link, and criteria writes go through
    // `window.history.replaceState` (spied per-test), which updates `useSearchParams()` reactively.
    nav: { params: new URLSearchParams(), pathname: '/en-US/discover' },
}));

// The discovery platform reads the signed-in user: recent searches are kept per user (owner ruling 2026-10-17). `undefined`
// is Clerk still loading, `null` signed out.
const { auth } = vi.hoisted(() => ({ auth: { userId: 'user_a' as string | null | undefined } }));

vi.mock('@clerk/nextjs', () => ({ useAuth: () => ({ userId: auth.userId }) }));

vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: pushMock }),
    usePathname: () => nav.pathname,
    useSearchParams: () => nav.params,
}));

/**
 * Set the address the container reads its criteria from. The store reads the live address when it applies an update, and
 * the render-time `useSearchParams()` snapshot is the mock's, so the two must be set together.
 */
function setUrlQuery(query: string): void {
    nav.params = new URLSearchParams(query);
    window.history.replaceState(null, '', query.length > 0 ? `${nav.pathname}?${query}` : nav.pathname);
}

/**
 * A fake client whose calorie lookup never settles, so every card's calorie slot stays on its skeleton. Calories on
 * these cards are the `.nutrition` suite's subject; this file only needs the lookup to stay out of the way.
 *
 * ⛔ A lookup that NEVER settles, on purpose (ADR-0079). The calorie lookup must never hold anything up, so every test
 * here passing with the lookup still in flight is the proof that it does not. Commit `9bb75ec0a` answered the lookup at
 * once instead, because a suspending calorie slot kept a rail's "see all" from leaving the rails; that hid the coupling
 * rather than removing it. The slot no longer suspends, so the never-settling lookup is back.
 *
 * ⛔ Not a REJECTED lookup: the fixture ids are not UUIDs, so the real client's contract check would refuse the batch,
 * and a failure is not what these tests are about.
 */
function discoveryClient(): ReturnType<typeof createFakeRecipeServiceClient> {
    const client = createFakeRecipeServiceClient();
    vi.spyOn(client, 'getRecipeNutrition').mockReturnValue(new Promise<RecipeNutritionResponse>(() => undefined));

    return client;
}

/**
 * The frame's count line (one element, both the visible count and the polite live region) reading `text`.
 */
function resultsHeader(text: string): HTMLElement {
    const headers = screen.getAllByRole('status').filter((node) => node.textContent === text);
    expect(headers, `one visible header reads "${text}"`).toHaveLength(1);

    return headers[0] as HTMLElement;
}

/** The design-system pending bar, drawn over results that newer ones are about to replace; `null` once settled. */
function pendingBar(): Element | null {
    return document.querySelector('.animate-pending-bar-reveal');
}

/** Opens the filters (jsdom has no measured width, so Discover draws the Filters button and its sheet, not the panel). */
async function openFilters(user: ReturnType<typeof userEvent.setup>): Promise<void> {
    await user.click(await screen.findByRole('button', { name: /^Filters/u }));
}

/** Put the container into RESULT-LIST mode (a filter is active, so it is not browsing). */
function withResults(): void {
    setUrlQuery('tags=quick');
}

afterEach(() => {
    // Unmount FIRST. A search typed in a test leaves its debounce timer pending, and the library's own cleanup runs after
    // this hook: by then the spies are restored, so under load the timer fired a real search on a torn-down client.
    cleanup();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    setUrlQuery('');
});

/**
 * Slice 3 (`buildSpec.md` §3.1): Discover is a tab of its own, so the source switcher that was its way back to My
 * recipes is gone (the tab bar and the sidebar are the way). The title row carries NO avatar (owner ruling 2026-11-11, N3):
 * the container no longer accepts one, and nothing in the page is a Profile control. Rewritten from the test that handed
 * the title an avatar and asserted it was drawn.
 */
describe('RecipeDiscoveryContainer — the large title', () => {
    it('draws no source switcher and no avatar in the title row', () => {
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(screen.queryByRole('navigation', { name: 'Recipe source' })).toBeNull();
        expect(screen.queryByRole('button', { name: /profile/iu })).toBeNull();
        expect(screen.queryByRole('link', { name: /profile/iu })).toBeNull();
    });
});

describe('RecipeDiscoveryContainer — result list', () => {
    it('keeps the heading, the search field and the sort on screen while the search loads', () => {
        // §11.0: the pending read suspends the RESULTS only. The frame sits outside the boundary, so a viewer can keep
        // typing, filtering and sorting before the search has answered.
        withResults();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockReturnValue(new Promise(() => {}));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(screen.getByRole('heading', { name: 'Discover' })).toBeInTheDocument();
        expect(screen.getByRole('searchbox', { name: 'Search recipes' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Sort: Relevance' })).toBeInTheDocument();
    });

    it('renders the loading state while the search query is pending', () => {
        withResults();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockReturnValue(new Promise(() => {}));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(screen.getByRole('status', { name: 'Loading recipes' })).toBeInTheDocument();
    });

    it('renders the populated results with a count when the search loads', async () => {
        withResults();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) }),
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }) }),
            ]),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(await screen.findByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
        // REWRITTEN (scope only): the header is read from the visible results, since the frame now announces it too.
        expect(resultsHeader('2 recipes')).toBeInTheDocument();
    });

    it('renders the no-match state when a filtered search succeeds with no hits', async () => {
        withResults();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(await screen.findByRole('heading', { name: 'No recipes match these filters' })).toBeInTheDocument();
    });

    it('renders the error state and retries on demand', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockRejectedValue(new Error('boom'));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(searchSpy).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(2));
    });

    it('re-runs the search with the chosen sort (S3)', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'Sort: Relevance' }));
        await user.click(await screen.findByRole('menuitemradio', { name: 'Quickest' }));

        await vi.waitFor(() =>
            expect(searchSpy).toHaveBeenCalledWith({
                scope: 'community',
                tags: ['quick'],
                sortBy: 'quickest',
                page: 1,
            }),
        );
    });

    it('navigates to the recipe detail route when a result is selected', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_42', title: 'Weeknight Pasta' }) }),
            ]),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('link', { name: 'Weeknight Pasta' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/rec_42');
    });

    it('saves a copy of the selected recipe and offers Edit on the snackbar that follows', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_7', title: 'Sunday Roast' }) }),
            ]),
        );
        const cloneSpy = vi.spyOn(client, 'cloneRecipe').mockResolvedValue(makeRecipeDetail({ id: 'rec_clone' }));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'Save a copy of Sunday Roast' }));

        expect(cloneSpy).toHaveBeenCalledWith('rec_7');
        expect(await screen.findByText('Saved a copy to My recipes.')).toBeInTheDocument();
        // Saving a copy opens nothing by itself: the snackbar's Edit is the way into the copy.
        expect(pushMock).not.toHaveBeenCalled();
        await user.click(screen.getByRole('button', { name: 'Edit' }));
        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/rec_clone/edit');
    });

    it('busies only the card whose copy is being saved', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) }),
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }) }),
            ]),
        );
        vi.spyOn(client, 'cloneRecipe').mockReturnValue(new Promise(() => {}));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.click(screen.getByRole('button', { name: 'Save a copy of Sunday Roast' }));

        const busy = await screen.findByRole('button', { name: 'Saving a copy of Sunday Roast' });
        // Busy stays focusable (native `disabled` drops focus — WCAG 2.2 SC 2.4.3).
        expect(busy).not.toBeDisabled();
        expect(screen.getByRole('button', { name: 'Save a copy of Weeknight Pasta' })).toBeEnabled();
    });
});

describe('RecipeDiscoveryContainer — URL criteria', () => {
    it('projects the filters from the URL onto the search params and the pressed chips', async () => {
        setUrlQuery('dietaryFlags=vegan');
        const client = discoveryClient();
        const searchSpy = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValue(
                makeSearchResponse([], { facets: makeSearchFacets({ dietaryFlags: [{ value: 'vegan', count: 2 }] }) }),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await openFilters(userEvent.setup());
        const chip = await screen.findByRole('button', { name: 'Vegan 2' });
        expect(chip.getAttribute('aria-pressed')).toBe('true');
        expect(searchSpy).toHaveBeenCalledWith({
            scope: 'community',
            dietaryFlags: ['vegan'],
            sortBy: 'relevance',
            page: 1,
        });
    });

    it('writes a toggled facet to the URL', async () => {
        const user = userEvent.setup();
        const replaceState = vi.spyOn(window.history, 'replaceState');
        const client = discoveryClient();
        // The catalogue holds a recipe: over an EMPTY catalogue the frame draws no Filters (buildSpec §4.6).
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse(
                [makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) })],
                {
                    facets: makeSearchFacets({ dietaryFlags: [{ value: 'vegan', count: 2 }] }),
                },
            ),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await openFilters(user);
        await user.click(await screen.findByRole('button', { name: 'Vegan 2' }));

        expect(replaceState).toHaveBeenLastCalledWith(null, '', '/en-US/discover?dietaryFlags=vegan');
    });
});

describe('RecipeDiscoveryContainer — debounced search (U7)', () => {
    it('echoes each keystroke immediately but never fetches an intermediate query', async () => {
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        const box = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search recipes' });
        await user.type(box, 'pasta');

        // Immediate echo — the field shows the full typed value without waiting on the debounce.
        expect(box.value).toBe('pasta');
        // The debounce settles ONCE on the final value: no intermediate query ('p'…'past') is ever fetched.
        expect(searchSpy).not.toHaveBeenCalledWith(expect.objectContaining({ query: 'past' }));

        // After the window elapses, the settled query fetches exactly once.
        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ query: 'pasta' })));
    });

    it('writes the typed search term to the URL (shareable)', async () => {
        const user = userEvent.setup();
        const replaceState = vi.spyOn(window.history, 'replaceState');
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.type(screen.getByRole('searchbox', { name: 'Search recipes' }), 'p');

        expect(replaceState).toHaveBeenLastCalledWith(null, '', '/en-US/discover?query=p');
    });
});

describe('RecipeDiscoveryContainer — a failed refresh of the browse rails on screen', () => {
    it('⛔ keeps the rails, shows ONE notice for them, and a Try again that works clears it and moves focus', async () => {
        const user = userEvent.setup();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const client = discoveryClient();
        const searchRecipes = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValue(
                makeSearchResponse([
                    makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) }),
                ]),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client, { queryClient });
        await screen.findByRole('heading', { name: 'Trending' });
        expect(await screen.findAllByRole('link', { name: 'Curated Dish' })).not.toHaveLength(0);

        // Every rail's refresh fails once — one outage of the endpoint they share.
        searchRecipes.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'));
        searchRecipes.mockRejectedValueOnce(new Error('down')).mockRejectedValueOnce(new Error('down'));
        await act(async () => {
            await queryClient.refetchQueries({ queryKey: recipeServiceKeys.recipeSearches });
        });

        expect(await screen.findAllByText('We couldn’t refresh these recipes.')).not.toHaveLength(0);
        expect(screen.getAllByRole('link', { name: 'Curated Dish' })).not.toHaveLength(0);
        expect(screen.queryByText('Couldn’t load this row.')).not.toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.queryAllByText('We couldn’t refresh these recipes.')).toHaveLength(0));
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Trending' })));
    });
});

describe('RecipeDiscoveryContainer — ONE rail’s failed refresh', () => {
    it('reports the notice when only the LAST rail’s refresh fails, not just the first', async () => {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const client = discoveryClient();
        let quickFails = false;
        vi.spyOn(client, 'searchRecipes').mockImplementation(async (params) => {
            if (quickFails && params?.sortBy === RecipeSearchSortBy.QUICKEST) {
                throw new Error('down');
            }

            return makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) }),
            ]);
        });

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client, { queryClient });
        await screen.findByRole('heading', { name: 'Quick' });
        expect(await screen.findAllByRole('link', { name: 'Curated Dish' })).not.toHaveLength(0);

        quickFails = true;
        await act(async () => {
            await queryClient.refetchQueries({ queryKey: recipeServiceKeys.recipeSearches });
        });

        expect(await screen.findAllByText('We couldn’t refresh these recipes.')).not.toHaveLength(0);
    });
});

describe('RecipeDiscoveryContainer — browse rails (U7)', () => {
    it('shows the curated rails (not a bare stream) when nothing is active', async () => {
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) }),
            ]),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(await screen.findByRole('heading', { name: 'Trending' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'New' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Quick' })).toBeInTheDocument();
    });

    it('runs no query-less flat stream: still issues the relevance search for facets', () => {
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        // The main (facet-providing) search still runs with the default relevance sort and no query param.
        expect(searchSpy).toHaveBeenCalledWith({ scope: 'community', sortBy: 'relevance', page: 1 });
    });

    it('offers no sort while browsing, and offers it on the keystroke that starts a search', async () => {
        // Moved from the retired leaf's "hides the sort control while browsing": the container decides it now. The frame
        // follows what the viewer asked for NOW, so the sort appears as they type — before that search has answered.
        const user = userEvent.setup();
        const client = discoveryClient();
        // The browse reads hold a recipe: an EMPTY catalogue draws its own state instead of the rails.
        vi.spyOn(client, 'searchRecipes').mockImplementation((params) =>
            params?.query === undefined
                ? Promise.resolve(
                      makeSearchResponse([
                          makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) }),
                      ]),
                  )
                : new Promise(() => {}),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('heading', { name: 'Trending' });
        expect(screen.queryByRole('button', { name: /^Sort:/u })).not.toBeInTheDocument();

        await user.type(screen.getByRole('searchbox', { name: 'Search recipes' }), 'l');

        expect(screen.getByRole('button', { name: 'Sort: Relevance' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Trending' })).toBeInTheDocument();
    });

    it('offers cuisine shortcuts from the facets and writes the chosen cuisine to the URL', async () => {
        const user = userEvent.setup();
        const replaceState = vi.spyOn(window.history, 'replaceState');
        const client = discoveryClient();
        // Cuisine facets come from recipes, so the catalogue holds one (an EMPTY one draws no rails and no shortcuts).
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse(
                [makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) })],
                {
                    facets: makeSearchFacets({
                        cuisine: [
                            { value: 'Thai', count: 3 },
                            { value: 'Italian', count: 4 },
                            { value: 'Greek', count: 5 },
                        ],
                    }),
                },
            ),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'Thai' }));

        expect(replaceState).toHaveBeenLastCalledWith(null, '', '/en-US/discover?cuisine=Thai');
    });

    it('a rail’s "see all" reveals the full list sorted by that rail', async () => {
        const user = userEvent.setup();
        const client = discoveryClient();
        // The catalogue holds a recipe: an EMPTY catalogue draws no rails, so there would be no "see all" to press.
        const searchSpy = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValue(
                makeSearchResponse([
                    makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) }),
                ]),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'See all Trending' }));

        // The full result list now runs with the rail's sort (most-cloned) and no rail page cap. REWRITTEN to wait for
        // the rails to go: leaving browse rides with the deferred criteria, so the rails stay until that list settles.
        await vi.waitFor(() =>
            expect(searchSpy).toHaveBeenCalledWith({ scope: 'community', sortBy: 'most-cloned', page: 1 }),
        );
        await waitFor(() => expect(screen.queryByRole('heading', { name: 'Trending' })).not.toBeInTheDocument());
    });

    it('⛔ keeps a rail that failed to load to ITSELF — the other rails render, and its Try again loads it', async () => {
        // Each rail reads behind its own boundary, so one failed rail neither blanks the block nor the other rails.
        const user = userEvent.setup();
        const client = discoveryClient();
        let quickFails = true;
        vi.spyOn(client, 'searchRecipes').mockImplementation(async (params) => {
            if (params?.pageSize !== undefined && params.sortBy === RecipeSearchSortBy.QUICKEST && quickFails) {
                throw new Error('down');
            }

            return makeSearchResponse([
                makeSearchResult({
                    recipe: makePublicRecipe({
                        id: `rec_${params?.sortBy ?? 'main'}`,
                        title: `${params?.sortBy ?? 'main'} dish`,
                    }),
                }),
            ]);
        });

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(await screen.findByText('Couldn’t load this row.')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'most-cloned dish' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'recent dish' })).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Quick' })).toBeInTheDocument();

        quickFails = false;
        await act(async () => {
            await user.click(screen.getByRole('button', { name: 'Try again' }));
        });

        expect(await screen.findByRole('link', { name: 'quickest dish' })).toBeInTheDocument();
        expect(screen.queryByText('Couldn’t load this row.')).not.toBeInTheDocument();
        // The pressed Try again unmounted as the rail reloaded, so focus went to that rail's own heading (SC 2.4.3).
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Quick' }));
    });

    it('returns from a rail’s full list to the rails through Back to browse', async () => {
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(
            makeSearchResponse([
                makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Curated Dish' }) }),
            ]),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await user.click(await screen.findByRole('button', { name: 'See all Trending' }));
        // The default wait: leaving the rails needs the search only, never the calorie lookup (ADR-0079).
        await waitFor(() => expect(screen.queryByRole('heading', { name: 'Trending' })).not.toBeInTheDocument());

        // Awaited `act`: returning to the rails remounts them behind their own read boundaries.
        await act(async () => {
            await user.click(screen.getByRole('button', { name: 'Back to browse' }));
        });

        expect(await screen.findByRole('heading', { name: 'Trending' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Back to browse' })).not.toBeInTheDocument();
    });

    it('opens on the EMPTY-CATALOGUE copy (not the no-match copy, not three empty rails) when nothing is public', async () => {
        // REWRITTEN for the empty catalogue (buildSpec §4.6): this used to reach `emptyTitle` only after a rail's
        // "see all", while the browse default drew three rails that each said "Nothing here yet.". The browse default
        // now says it at once, and an empty catalogue draws no rails, so there is no "see all" to press.
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        expect(await screen.findByRole('heading', { name: 'No public recipes yet.' })).toBeInTheDocument();
        expect(screen.queryByText('No recipes match these filters')).not.toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Trending' })).not.toBeInTheDocument();
        expect(screen.queryByText('Nothing here yet.')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Filters/u })).not.toBeInTheDocument();
    });

    it('offers a working retry when the load fails on the BROWSE default, not just in a result list', async () => {
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockRejectedValue(new Error('boom'));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        // Browsing is /discover's default, so a failure here used to settle into curated rails with the
        // failure — and its only recovery affordance — rendered nowhere at all.
        const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 5000 });
        const before = searchSpy.mock.calls.length;

        await user.click(retry);

        await vi.waitFor(() => expect(searchSpy.mock.calls.length).toBeGreaterThan(before));
    });
});

/**
 * ADR-0079: the calorie lookup never holds anything up. Each test here answers the lookup with a promise that never
 * settles, which is the worst a real lookup can do before its 12 s deadline. Under ADR-0021 every rail's calorie slot
 * suspended on that promise, its committed skeleton's retry lane ran ahead of the pinged "see all" transition, and the
 * rails stayed. The rail's skeleton is awaited BEFORE the tap so that retry lane is in place, which is the state the
 * defect needed.
 */
describe('RecipeDiscoveryContainer — calories never hold back a rail’s "see all" (ADR-0079)', () => {
    it('leaves the rails for the full list while every calorie lookup is still in flight', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'getRecipeNutrition').mockReturnValue(new Promise<RecipeNutritionResponse>(() => undefined));
        vi.spyOn(client, 'searchRecipes').mockImplementation((params) =>
            Promise.resolve(
                makeSearchResponse([
                    makeSearchResult({
                        recipe: makePublicRecipe({
                            id: `rec_${params?.sortBy ?? 'main'}_${params?.pageSize ?? 'all'}`,
                            title:
                                params?.pageSize === undefined
                                    ? `${params?.sortBy} full list dish`
                                    : `${params.sortBy} rail dish`,
                        }),
                    }),
                ]),
            ),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        // A rail card is on screen with its calorie skeleton up: the lookup is in flight.
        expect(await screen.findByRole('link', { name: 'most-cloned rail dish' })).toBeInTheDocument();
        expect((await screen.findAllByText('Loading calories')).length).toBeGreaterThan(0);

        await user.click(screen.getByRole('button', { name: 'See all Trending' }));

        // The default wait: leaving the rails needs the search only, never the calories.
        expect(await screen.findByRole('link', { name: 'most-cloned full list dish' })).toBeInTheDocument();
        expect(screen.queryByRole('heading', { name: 'Trending' })).not.toBeInTheDocument();
    });
});

/**
 * Recent searches, end-to-end through the REAL `localStorage` adapter (jsdom provides it) — the integration
 * these tests exist for is "does the container record the right thing, in the right place, and offer it
 * back", not the pure list rules (covered in `recentSearches.test.ts`) or the panel's visibility rules
 * (covered in `RecipeDiscoveryFrame.test.tsx`).
 */
describe('RecipeDiscoveryContainer — recent searches (U7)', () => {
    /** The signed-in user's key; owner ruling 2026-10-17 keeps the history per user. */
    const RECENT_KEY = recentSearchesKeyFor('user_a');

    afterEach(() => {
        window.localStorage.clear();
        auth.userId = 'user_a';
    });

    /** The search field, as the user reaches it. */
    function searchBox(): HTMLInputElement {
        return screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search recipes' });
    }

    it('records a search that actually ran, and offers it once the field goes blank again', async () => {
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.type(searchBox(), 'pasta');
        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ query: 'pasta' })));

        // Clearing the field (focus stays in it) returns the surface to its idle state — where the history is
        // the useful thing to show.
        await user.clear(searchBox());

        expect(await screen.findByRole('button', { name: 'Search for “pasta”' })).toBeInTheDocument();
        await vi.waitFor(() => expect(window.localStorage.getItem(RECENT_KEY)).toBe(JSON.stringify(['pasta'])));
    });

    it('records NOTHING for a whitespace-only query', async () => {
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.type(searchBox(), '   ');
        await vi.waitFor(() => expect(window.localStorage.getItem(RECENT_KEY)).not.toBeNull());

        expect(window.localStorage.getItem(RECENT_KEY)).toBe(JSON.stringify([]));
        expect(screen.queryByRole('button', { name: /^Search for/ })).not.toBeInTheDocument();
    });

    it('offers a history persisted by an earlier session (the reload case)', async () => {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(['risotto', 'lamb tagine']));
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(searchBox());

        expect(await screen.findByRole('button', { name: 'Search for “risotto”' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Search for “lamb tagine”' })).toBeInTheDocument();
    });

    it('runs the chosen recent search (field + fetch + shareable URL)', async () => {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(['risotto']));
        const user = userEvent.setup();
        const replaceState = vi.spyOn(window.history, 'replaceState');
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(searchBox());
        await user.click(await screen.findByRole('button', { name: 'Search for “risotto”' }));

        expect(searchBox().value).toBe('risotto');
        expect(replaceState).toHaveBeenLastCalledWith(null, '', '/en-US/discover?query=risotto');
        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ query: 'risotto' })));
    });

    it('clears the whole history, panel and storage alike', async () => {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(['risotto', 'pasta']));
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(searchBox());
        await user.click(await screen.findByRole('button', { name: 'Clear recent searches' }));

        expect(screen.queryByRole('button', { name: /^Search for/ })).not.toBeInTheDocument();
        await vi.waitFor(() => expect(window.localStorage.getItem(RECENT_KEY)).toBe(JSON.stringify([])));
    });

    it('⛔ never offers another user`s history on the same browser, and stores a new search under the signed-in user only', async () => {
        window.localStorage.setItem(recentSearchesKeyFor('user_b'), JSON.stringify(['b-stew']));
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.type(searchBox(), 'pasta');
        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ query: 'pasta' })));
        await user.clear(searchBox());

        expect(await screen.findByRole('button', { name: 'Search for “pasta”' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Search for “b-stew”' })).not.toBeInTheDocument();
        await vi.waitFor(() => expect(window.localStorage.getItem(RECENT_KEY)).toBe(JSON.stringify(['pasta'])));
        expect(window.localStorage.getItem(recentSearchesKeyFor('user_b'))).toBe(JSON.stringify(['b-stew']));
    });

    it('⛔ never reads the unscoped history the browser held before the ruling', async () => {
        window.localStorage.setItem('commise.recipes.recentSearches.v1', JSON.stringify(['earlier']));
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await user.click(searchBox());

        await vi.waitFor(() => expect(window.localStorage.getItem(RECENT_KEY)).not.toBeNull());
        expect(screen.queryByRole('button', { name: 'Search for “earlier”' })).not.toBeInTheDocument();
    });

    it('⛔ shows and writes nothing while nobody is signed in', async () => {
        auth.userId = null;
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(['risotto']));
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeSearchResponse([]));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await user.click(searchBox());
        await user.type(searchBox(), 'pasta');
        await user.clear(searchBox());

        expect(screen.queryByRole('button', { name: 'Search for “risotto”' })).not.toBeInTheDocument();
        expect(window.localStorage.getItem(RECENT_KEY)).toBe(JSON.stringify(['risotto']));
    });

    it('says the SERVER total from the first page, and Load more appends rows without changing that sentence', async () => {
        // The count line is the whole result set's size ("2 recipes"), not the number of cards loaded so far, so a page
        // appended by Load more is silent: nothing about the sentence changed, and a live region must not re-announce it.
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes')
            .mockResolvedValueOnce(
                makeSearchResponse(
                    [makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) })],
                    {
                        hasMore: true,
                        total: 2,
                    },
                ),
            )
            .mockResolvedValueOnce(
                makeSearchResponse(
                    [makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }) })],
                    {
                        page: 2,
                        hasMore: false,
                        total: 2,
                    },
                ),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await waitFor(() => expect(announces('2 recipes')).toBe(true));
        expect(screen.queryByRole('link', { name: 'Sunday Roast' })).not.toBeInTheDocument();

        await user.click(await screen.findByRole('button', { name: 'Load more' }));

        expect(await screen.findByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
        expect(announces('2 recipes')).toBe(true);
    });

    it('⛔ keeps the loaded results when the next page fails, and says so beside Try again', async () => {
        withResults();
        const user = userEvent.setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes')
            .mockResolvedValueOnce(
                makeSearchResponse(
                    [makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) })],
                    {
                        hasMore: true,
                        total: 2,
                    },
                ),
            )
            .mockRejectedValueOnce(new Error('recipe service unavailable'));

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'Load more' }));

        // The announced alert: the quiet Try again button also describes itself with this text, hidden, so it is not a lone match.
        expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load more recipes.');
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    });
});

describe('RecipeDiscoveryContainer — a failed refresh of the results on screen', () => {
    it('⛔ keeps the results, says the refresh failed, and a Try again that works clears it and moves focus to the heading', async () => {
        withResults();
        const user = userEvent.setup();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const client = discoveryClient();
        const response = makeSearchResponse([
            makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) }),
        ]);
        const searchRecipes = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValueOnce(response)
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(response);

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client, { queryClient });
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await act(async () => {
            await queryClient.refetchQueries({ queryKey: recipeServiceKeys.recipeSearches });
        });

        expect(await screen.findAllByText('We couldn’t refresh these results.')).not.toHaveLength(0);
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.queryAllByText('We couldn’t refresh these results.')).toHaveLength(0));
        expect(searchRecipes).toHaveBeenCalledTimes(3);
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Discover' })));
    });
});

/** A promise the test settles by hand. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (reason: unknown) => void } {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((settle, fail) => {
        resolve = settle;
        reject = fail;
    });

    return { promise, resolve, reject };
}

/** Whether a polite status region is currently saying exactly `text`. */
function announces(text: string): boolean {
    return screen.queryAllByRole('status').some((region) => region.textContent === text);
}

/**
 * A newer search pending behind the results on screen (`recipe-search.md`, "Updating Results State"). The criteria are
 * deferred, so typing past the debounce, changing the sort or a filter keeps the previous results — readable, usable,
 * and still naming the query they belong to — instead of swapping them for the skeleton; the pending bar shows until the
 * new results commit, and only then is the new header announced.
 */
describe('RecipeDiscoveryContainer — a newer search pending behind the results on screen', () => {
    const pasta = makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) });
    const tagine = makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_2', title: 'Lamb Tagine' }) });

    function searchBox(): HTMLInputElement {
        return screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search recipes' });
    }

    it('⛔ keeps the previous results, under the pending bar and naming their own query, with no loading state — then the new ones', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        const lamb = deferred<RecipeSearchResponse>();
        const searchSpy = vi
            .spyOn(client, 'searchRecipes')
            .mockImplementation((params) =>
                params?.query === 'lamb' ? lamb.promise : Promise.resolve(makeSearchResponse([pasta])),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.type(searchBox(), 'lamb');
        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ query: 'lamb' })));

        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(screen.queryByRole('status', { name: 'Loading recipes' })).not.toBeInTheDocument();
        expect(pendingBar()).not.toBeNull();
        expect(resultsHeader('1 recipe')).toBeInTheDocument();
        expect(searchBox()).toHaveValue('lamb');
        expect(announces('1 recipe for “lamb”')).toBe(false);

        await act(async () => {
            lamb.resolve(makeSearchResponse([tagine]));
        });

        expect(await screen.findByRole('link', { name: 'Lamb Tagine' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Weeknight Pasta' })).not.toBeInTheDocument();
        expect(pendingBar()).toBeNull();
        expect(resultsHeader('1 recipe for “lamb”')).toBeInTheDocument();
        expect(announces('1 recipe for “lamb”')).toBe(true);
    });

    it('keeps the previous results on screen while a new sort loads', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        const quickest = deferred<RecipeSearchResponse>();
        const searchSpy = vi
            .spyOn(client, 'searchRecipes')
            .mockImplementation((params) =>
                params?.sortBy === RecipeSearchSortBy.QUICKEST
                    ? quickest.promise
                    : Promise.resolve(makeSearchResponse([pasta])),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.click(screen.getByRole('button', { name: 'Sort: Relevance' }));
        await user.click(await screen.findByRole('menuitemradio', { name: 'Quickest' }));
        await vi.waitFor(() => expect(searchSpy).toHaveBeenCalledWith(expect.objectContaining({ sortBy: 'quickest' })));

        expect(screen.getByRole('button', { name: 'Sort: Quickest' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(pendingBar()).not.toBeNull();
    });

    it('keeps the filter bar’s last settled facets while a newer search is pending', async () => {
        // The facets come from the settled search, so the filter groups do not collapse on every keystroke.
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockImplementation((params) =>
            params?.query === 'lamb'
                ? new Promise(() => {})
                : Promise.resolve(
                      makeSearchResponse([pasta], {
                          facets: makeSearchFacets({ dietaryFlags: [{ value: 'vegan', count: 2 }] }),
                      }),
                  ),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.type(searchBox(), 'lamb');
        await waitFor(() => expect(pendingBar()).not.toBeNull());
        await openFilters(user);

        expect(screen.getByRole('button', { name: 'Vegan 2' })).toBeInTheDocument();
    });

    it('says the newer search failed beside the previous results, which stay, keeping the typed term', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        const searchSpy = vi
            .spyOn(client, 'searchRecipes')
            .mockImplementation((params) =>
                params?.query === 'lamb'
                    ? Promise.reject(new Error('down'))
                    : Promise.resolve(makeSearchResponse([pasta])),
            );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.type(searchBox(), 'lamb');

        expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t search right now.');
        // The previous results stay under the notice: a failed search is not a reason to take away what the viewer had.
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(searchBox()).toHaveValue('lamb');
        // The facets observer beside the frame only READS the settled search: mounting it on the failed key must not
        // send that search again behind the error (only Try again or new criteria do).
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 50));
        });
        expect(searchSpy.mock.calls.filter(([params]) => params?.query === 'lamb')).toHaveLength(1);
    });

    it('clears a failed search once the criteria change again, without a Try again', async () => {
        withResults();
        const user = userEvent.setup();
        const client = discoveryClient();
        vi.spyOn(client, 'searchRecipes').mockImplementation((params) =>
            params?.query === 'lamb'
                ? Promise.reject(new Error('down'))
                : Promise.resolve(makeSearchResponse(params?.query === 'lambs' ? [tagine] : [pasta])),
        );

        renderWithSnackbar(<RecipeDiscoveryContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });
        await user.type(searchBox(), 'lamb');
        await screen.findByRole('alert');

        await user.type(searchBox(), 's');

        expect(await screen.findByRole('link', { name: 'Lamb Tagine' })).toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
});

/**
 * `/discover` is server-prefetched with the URL's criteria. The frame sits outside the read boundary, so it ships in the
 * HTML either way; the results ship only when the prefetch succeeded, and a failed one ships the loading state with no
 * read on the server (B19).
 */
describe('RecipeDiscoveryContainer — across the server render', () => {
    const quickCriteria = { filters: { tags: ['quick'] }, query: '', sortBy: RecipeSearchSortBy.RELEVANCE };

    function page(client: ReturnType<typeof createFakeRecipeServiceClient>, queryClient: QueryClient): ReactNode {
        return (
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <SnackbarHost>
                            <RecipeDiscoveryContainer locale="en-US" />
                        </SnackbarHost>
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
    }

    /** The request's cache after a SUCCESSFUL prefetch, built from the same search params the page sends. */
    async function prefetched(client: ReturnType<typeof createFakeRecipeServiceClient>): Promise<QueryClient> {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

        await queryClient.prefetchInfiniteQuery(
            recipeQueries(client).searchInfinite(discoverySearchParams(quickCriteria)),
        );

        return queryClient;
    }

    it('⛔ ships the frame AND the prefetched results in the server HTML, reading nothing more', async () => {
        withResults();
        const client = discoveryClient();
        const search = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValue(
                makeSearchResponse([
                    makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) }),
                ]),
            );
        const queryClient = await prefetched(client);

        const html = renderToString(page(client, queryClient));

        expect(html).toContain('Search recipes');
        expect(html).toContain('Weeknight Pasta');
        expect(html).not.toContain('Loading recipes');
        // The announcement region ships already holding the settled sentence: a page load announces nothing of its own.
        expect(html).toMatch(/<p role="status" class="[^"]*">1 recipe<\/p>/);
        expect(search).toHaveBeenCalledTimes(1);
    });

    it('ships the frame and the loading state, reading nothing, when the prefetch failed', () => {
        withResults();
        const client = discoveryClient();
        const search = vi.spyOn(client, 'searchRecipes');

        const html = renderToString(page(client, new QueryClient({ defaultOptions: { queries: { retry: false } } })));

        expect(html).toContain('Search recipes');
        expect(html).toContain('Loading recipes');
        expect(search).not.toHaveBeenCalled();
    });

    it('hydrates the prefetched results with no recoverable error and no refetch', async () => {
        withResults();
        const client = discoveryClient();
        const search = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValue(
                makeSearchResponse([
                    makeSearchResult({ recipe: makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }) }),
                ]),
            );
        const container = document.createElement('div');
        container.innerHTML = renderToString(page(client, await prefetched(client)));
        document.body.append(container);
        const hydrating = await prefetched(client);
        const onRecoverableError = vi.fn();

        await act(async () => {
            hydrateRoot(container, page(client, hydrating), { onRecoverableError });
        });

        expect(onRecoverableError).not.toHaveBeenCalled();
        // Two prefetches (one per simulated request), and nothing from the hydrated page.
        expect(search).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain('Weeknight Pasta');
        container.remove();
    });

    it('keys the prefetch exactly as the container reads it — an empty filter state is the browse default', () => {
        const client = discoveryClient();

        expect(
            recipeQueries(client).searchInfinite(
                discoverySearchParams({
                    filters: EMPTY_RECIPE_FILTERS,
                    query: '',
                    sortBy: RecipeSearchSortBy.RELEVANCE,
                }),
            ).queryKey,
        ).toEqual(
            recipeQueries(client).searchInfinite({ scope: 'community', sortBy: RecipeSearchSortBy.RELEVANCE }).queryKey,
        );
    });
});
