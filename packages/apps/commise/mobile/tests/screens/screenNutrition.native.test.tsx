/**
 * ⛔ THE HOST WIRING TEST (mobile): every screen that paints recipe cards starts ONE deferred calorie batch
 * and mounts a `RecipeNutritionSlot` per card — in every state (ADR-0079 §6).
 *
 * The shared leaves are proved to RENDER a supplied node by `cardSurfaces.nutrition.native.test.tsx`. What
 * only a container can get wrong lives here, and it is mostly about WHICH ids reach the batch:
 *
 *   - `RecipeListScreen` batches the loaded PAGE, never the client-filtered rows — filtering runs on every
 *     keystroke, and filtered ids would mint a new query key (and a new promise, and a new request) per
 *     character typed while the figures already on screen blinked back to skeletons.
 *   - `RecipeDiscoveryScreen` passes ONE PAGE PER FETCHED PAGE, never a flattened list — a flattened list
 *     changes on every "load more", which re-batches page one for nothing — gives each browse rail its own
 *     batch, and asks nothing about the results hidden behind the rails.
 *   - `CollectionDetailScreen` batches EVERY member, not the revealed window, for the same reason (the
 *     window grows on tap) — proved below against the real hook, because its lookup is now the shared
 *     `useCollectionDetail`'s.
 *   - `RecipeWidgetSlot` (Home) batches the four recent recipes.
 *
 * `useRecipeNutritionBatches` is mocked here: it owns the query-state-to-reading mapping and the one-request
 * -per-page guarantee, and those are pinned against a real `QueryClient` in its own test
 * (`features/recipes/src/hooks/__tests__/useRecipeNutritionBatches.test.tsx`). Mocking it lets each state be
 * driven from a batch READING this file hands in (REWRITTEN for ADR-0079: it used to hand in a promise).
 *
 * ⚠️ SUSPENSE TEST CONVENTION: resolve a Suspense with `await act(...)`, NEVER `findBy`/`waitFor` — the
 * latter wedges in a Vitest worker.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SnackbarHost } from '@commise/ui/snackbar';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';

import {
    RECIPE_BROWSE_RAILS,
    type RecipeNutritionBatchReading,
    browseRailSearchParams,
    discoverySearchParams,
    recipeHomeWidgetDescriptor,
} from '@commise/features-recipes';
import { useRecipeNutritionBatches } from '@commise/features-recipes/hooks';
import { RecipeSearchSortBy } from '@kitchensink/recipe-core';
import { recipeQueries, type RecipeServiceClient } from '@kitchensink/recipe-service-client';
import type { RecipeNutritionResponse } from '@kitchensink/schema-recipe';
import { RecipeServiceProvider } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';

import { RecipeWidgetSlot } from '../../src/components/home/RecipeWidgetSlot.js';
import { useUserProfile } from '../../src/hooks/useUserProfile.js';
import { CollectionDetailScreen } from '../../src/screens/CollectionDetailScreen.js';
import { RecipeDiscoveryScreen } from '../../src/screens/RecipeDiscoveryScreen.js';
import { RecipeListScreen } from '../../src/screens/RecipeListScreen.js';
import { inNavigation } from '../__fixtures__/inNavigation.js';
import {
    makeCollectionWithRecipes,
    makeRecipe,
    makeRecipePage,
    makeRecipeSearchResult,
    makeSearchResponse,
} from '../__fixtures__/recipes.js';
import { render } from '@commise/ui/testing/tamagui';

// Home and discovery draw the calorie figure on the full card only (the compact card has no meta line), which they show
// from a 960 container (owner ruling D8); jsdom has no window to measure, so the window is read as wide here. This is
// the window the REAL container-class hook reads — discovery is now the shared screen, which imports that hook from
// inside the feature package, where a mock of the package root's export no longer reaches it.
vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return { ...actual, useWindowDimensions: () => ({ ...actual.useWindowDimensions(), width: 1200 }) };
});

// The discovery platform reads the signed-in user (recent searches are kept per user); this suite is about nutrition.
vi.mock('@clerk/expo', () => ({ useAuth: () => ({ userId: 'user_a' }) }));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: { getItem: async () => null, setItem: async () => undefined },
}));

// The grid/list choice is an account setting (ADR-0059) with its own tests (`tests/hooks/useRecipeViewSetting.native.test.tsx`);
// this file is not about it, so the cook has made no choice and the save has not failed.
vi.mock('../../src/hooks/useRecipeViewSetting.js', () => ({
    useRecipeViewSetting: () => ({ viewChoice: undefined, chooseView: () => undefined, saveFailed: false }),
}));

const { getCollectionByIdMock, listRecipesMock, searchRecipesMock } = vi.hoisted(() => ({
    getCollectionByIdMock: vi.fn(),
    listRecipesMock: vi.fn(),
    searchRecipesMock: vi.fn(),
}));

/**
 * The service every screen reads through: a network-guarded fake whose three reads these tests drive. The Home widget
 * reads its recent recipes through `listRecipes`, the collection screen its collection through `getCollectionById`, and
 * discovery its searches through `searchRecipes`, all via the query cache; analytics emission stays inert.
 */
const serviceClient = Object.assign(createFakeRecipeServiceClient(), {
    emitAnalyticsEvents: async () => undefined,
    getCollectionById: getCollectionByIdMock,
    listRecipes: listRecipesMock,
    searchRecipes: searchRecipesMock,
});

vi.mock('../../src/hooks/useUserProfile.js', () => ({ useUserProfile: vi.fn() }));

/**
 * Only `useRecipeNutritionBatches` is replaced; the rest of the hooks barrel (the discovery screen composes
 * `useBrowseRailsRefresh`, `useDebouncedValue`, `useDeferredDiscoveryCriteria`, `useIngredientFilterSearch`,
 * `useRecentSearches`) stays REAL, so a screen cannot pass this file by losing one of them.
 */
vi.mock('@commise/features-recipes/hooks', async (importOriginal) => ({
    ...(await importOriginal<typeof import('@commise/features-recipes/hooks')>()),
    useRecipeNutritionBatches: vi.fn(),
}));

const useUserProfileMock = vi.mocked(useUserProfile);
const useNutritionMock = vi.mocked(useRecipeNutritionBatches);

const RECIPE_ID = '00000000-0000-4000-8000-00000000000a';
const OTHER_ID = '00000000-0000-4000-8000-00000000000b';

const KNOWN_RESPONSE: RecipeNutritionResponse = {
    nutrition: {
        [RECIPE_ID]: {
            state: 'known',
            caloriesPerServing: 420,
            proteinG: 12,
            carbsG: 70,
            fatG: 2,
            isComplete: true,
            freshness: 'fresh',
        },
    },
};

/** Record the pages each screen batches, and hand every recipe the SAME batch reading. */
function nutritionLookup(reading: RecipeNutritionBatchReading | null): void {
    useNutritionMock.mockImplementation(() => () => reading);
}

const settled = (response: RecipeNutritionResponse): RecipeNutritionBatchReading => ({ status: 'settled', response });

/** A request that never answers: the end-to-end blocks below drive the REAL hook from the client up. */
const neverSettles = (): Promise<RecipeNutritionResponse> => new Promise<RecipeNutritionResponse>(() => undefined);

afterEach(cleanup);

/**
 * Load the Home widget's code-split chunk ONCE, before any render.
 *
 * `RecipeWidgetSlot` reaches its widget through `React.lazy` + the descriptor's `import()`. Under Vitest that
 * dynamic import resolves through Vite's module runner, which can take longer than the `act(...)` window —
 * and when the widget's first render then suspends on a still-pending nutrition batch, nothing in the test
 * ever schedules the retry that would commit it, so the whole widget stays behind its `fallback={null}` and
 * the assertion fails for a reason that has nothing to do with nutrition. (Verified: pre-loading the module
 * makes the SAME pending batch render its skeleton.) Metro serves the module from one bundle, so this is a
 * harness artifact, not the device behaviour — the cold-start path is Maestro's to prove.
 */
beforeAll(async () => {
    await recipeHomeWidgetDescriptor.load();
});

/** A settled response that says nothing about this recipe — the "not for you" absence. */
const OMITTING_RESPONSE: RecipeNutritionResponse = { nutrition: {} };

const noop = (): void => undefined;

beforeEach(() => {
    vi.clearAllMocks();
    // React logs a caught render error, if any; a passing run stays readable.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    // The recipe list and the Home slot both read through the client's `listRecipes`, via the query cache.
    listRecipesMock.mockResolvedValue(makeRecipePage([makeRecipe({ id: RECIPE_ID, title: 'Weeknight Pasta' })]));

    // Discovery searches through the client's `searchRecipes`, via the query cache.
    searchRecipesMock.mockResolvedValue(
        makeSearchResponse([makeRecipeSearchResult({ id: RECIPE_ID, title: 'Weeknight Pasta' })]),
    );

    getCollectionByIdMock.mockResolvedValue(
        makeCollectionWithRecipes([makeRecipe({ id: RECIPE_ID, title: 'Weeknight Pasta' })]),
    );
    useUserProfileMock.mockReturnValue({
        data: { user: { id: 'usr_1' }, account: { paidFeatures: 'granted' } },
        isLoading: false,
    } as unknown as ReturnType<typeof useUserProfile>);
});

afterEach(() => {
    vi.restoreAllMocks();
});

/** A query cache around `element` — fresh unless the test seeded one; every wired screen reads through it. */
function withQueryClient(
    element: ReactElement,
    client: QueryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
): ReactElement {
    return (
        <QueryClientProvider client={client}>
            <RecipeServiceProvider client={serviceClient}>
                <SnackbarHost>{element}</SnackbarHost>
            </RecipeServiceProvider>
        </QueryClientProvider>
    );
}

/** Search query keys do not depend on the client instance, so any stand-in builds them. */
const searchKeys = recipeQueries({} as RecipeServiceClient);

/** A settled infinite search whose pages each carry the given recipes. */
function settledSearch(...pages: readonly (readonly string[])[]) {
    return {
        pages: pages.map((ids) =>
            makeSearchResponse(ids.map((id) => makeRecipeSearchResult({ id, title: `Dish ${id.slice(-1)}` }))),
        ),
        pageParams: pages.map((_page, index) => index + 1),
    };
}

/**
 * Render a screen and let its read settle. REWRITTEN for the Recipes screen's non-suspending read (plan
 * `recipesScrollPlan.md`): a suspense read resolved inside the one `act` around the render, while a read the screen
 * switches on lands one notification tick later (TanStack batches its notifications through a zero-delay timer). The
 * second `act` waits that tick out. It is the file's own convention (`await act`, never `findBy`/`waitFor`), kept for
 * every screen here, the suspending ones included, where it changes nothing.
 */
async function renderAndSettle(ui: ReactElement): Promise<void> {
    await act(async () => {
        render(ui);
    });
    await act(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    });
}

/** The four wired mobile surfaces, each rendered the way its navigator renders it. */
const SCREENS: readonly (readonly [string, () => ReactElement])[] = [
    [
        'RecipeListScreen',
        () => withQueryClient(inNavigation(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />)),
    ],
    // A preset filter puts discovery in RESULT-LIST mode (with no query or filter it browses).
    [
        'RecipeDiscoveryScreen',
        () =>
            withQueryClient(
                <RecipeDiscoveryScreen
                    onEditRecipe={() => undefined}
                    onSelectRecipe={noop}
                    initialFilters={{ tags: ['grill'] }}
                />,
            ),
    ],
];

describe.each(SCREENS)('%s — the deferred calorie figure', (_name, renderScreen) => {
    it('shows the calorie SKELETON while the batch is in flight', async () => {
        nutritionLookup({ status: 'pending' });

        await renderAndSettle(renderScreen());

        expect(screen.getAllByLabelText('Loading calories').length).toBeGreaterThan(0);
    });

    it('shows the CHIP once the batch resolves', async () => {
        nutritionLookup(settled(KNOWN_RESPONSE));

        await renderAndSettle(renderScreen());

        expect(screen.getByRole('img', { name: '420 cal' })).toBeTruthy();
        expect(screen.queryByLabelText('Loading calories')).toBeNull();
    });

    it('shows NOTHING when the batch OMITS this recipe — and no lingering skeleton', async () => {
        nutritionLookup(settled(OMITTING_RESPONSE));

        await renderAndSettle(renderScreen());

        expect(screen.queryByLabelText('Loading calories')).toBeNull();
        expect(screen.queryByText(/cal$/u)).toBeNull();
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });

    it('shows NOTHING, and no spinner, when the batch REJECTS', async () => {
        nutritionLookup({ status: 'failed' });

        await renderAndSettle(renderScreen());

        expect(screen.queryByLabelText('Loading calories'), 'a failed batch must not leave a spinner').toBeNull();
        expect(screen.queryByText(/cal$/u)).toBeNull();
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });

    it('renders no nutrition line when no batch covers the recipe (the host branches on `null`)', async () => {
        nutritionLookup(null);

        await renderAndSettle(renderScreen());

        expect(screen.queryByLabelText('Loading calories')).toBeNull();
        expect(screen.queryByText(/cal$/u)).toBeNull();
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });
});

describe('which ids each screen batches', () => {
    beforeEach(() => {
        nutritionLookup(settled(KNOWN_RESPONSE));
    });

    it('⛔ RecipeListScreen batches the LOADED PAGE, not the rows left after client-side filtering', async () => {
        listRecipesMock.mockResolvedValue(
            makeRecipePage([
                makeRecipe({ id: RECIPE_ID, title: 'Weeknight Pasta' }),
                makeRecipe({ id: OTHER_ID, title: 'Chana Masala' }),
            ]),
        );

        await renderAndSettle(
            withQueryClient(inNavigation(<RecipeListScreen onSelectRecipe={noop} onCreateRecipe={noop} />)),
        );
        expect(useNutritionMock).toHaveBeenCalledWith([[RECIPE_ID, OTHER_ID]]);

        // ⛔ NOW NARROW IT. Without a search term, the filtered rows and the loaded page are the same array,
        // so the assertion above cannot tell a correct container from one that batches the filtered rows.
        // Typing hides one row — and the batch must NOT change: a per-keystroke id set means a new query key,
        // a new promise, a new request, and every figure on screen dropping back to a skeleton mid-typing.
        useNutritionMock.mockClear();
        await act(async () => {
            fireEvent.change(screen.getByLabelText('Search your recipes', { selector: 'input' }), {
                target: { value: 'Chana' },
            });
        });

        expect(screen.queryByRole('link', { name: 'Weeknight Pasta' }), 'the row really was filtered out').toBeNull();

        for (const call of useNutritionMock.mock.calls) {
            expect(call[0]).toEqual([[RECIPE_ID, OTHER_ID]]);
        }

        expect(useNutritionMock.mock.calls.length).toBeGreaterThan(0);
    });

    it('⛔ RecipeDiscoveryScreen batches ONE PAGE PER FETCHED PAGE, never a flattened list', async () => {
        const seeded = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        seeded.setQueryData(
            searchKeys.searchInfinite(
                discoverySearchParams({
                    filters: { tags: ['grill'] },
                    query: '',
                    sortBy: RecipeSearchSortBy.RELEVANCE,
                }),
            ).queryKey,
            settledSearch([RECIPE_ID], [OTHER_ID]),
        );

        await act(async () => {
            render(
                withQueryClient(
                    <RecipeDiscoveryScreen
                        onEditRecipe={() => undefined}
                        onSelectRecipe={noop}
                        initialFilters={{ tags: ['grill'] }}
                    />,
                    seeded,
                ),
            );
        });

        // Two pages, kept apart: page one's promise must survive a "load more" untouched.
        expect(useNutritionMock).toHaveBeenCalledWith([[RECIPE_ID], [OTHER_ID]]);
    });

    it('⛔ RecipeDiscoveryScreen wires its BROWSE RAILS too — ONE batch per rail, none for the hidden results', async () => {
        // No query and no filters ⇒ the screen is BROWSING, and the rails (not the result list) are what a viewer sees
        // first. Each rail reads behind its own boundary and runs its own batch; forgetting its renderer would leave
        // Discover's opening view the one card grid with no figure. The main search still runs behind the rails (it
        // feeds the cuisine shortcuts), but its cards are hidden, so it must ask about none of them. The searches are
        // SEEDED as settled: settling three sibling suspense reads inside `act` is a harness loop, not the behaviour here.
        const seeded = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
        seeded.setQueryData(
            searchKeys.searchInfinite(
                discoverySearchParams({ filters: {}, query: '', sortBy: RecipeSearchSortBy.RELEVANCE }),
            ).queryKey,
            settledSearch([OTHER_ID]),
        );

        for (const rail of RECIPE_BROWSE_RAILS) {
            seeded.setQueryData(
                searchKeys.searchInfinite(browseRailSearchParams(rail)).queryKey,
                settledSearch([RECIPE_ID]),
            );
        }

        await act(async () => {
            render(
                withQueryClient(<RecipeDiscoveryScreen onEditRecipe={() => undefined} onSelectRecipe={noop} />, seeded),
            );
        });

        expect(screen.getAllByRole('img', { name: '420 cal' })).toHaveLength(3);
        expect(useNutritionMock).toHaveBeenCalledWith([[RECIPE_ID]]);
        expect(
            useNutritionMock.mock.calls.filter(([pages]) => pages.some((page) => page.includes(OTHER_ID))),
            'the results hidden behind the rails are not batched',
        ).toHaveLength(0);
    });
});

/**
 * The Home widget, with the REAL `useRecipeNutritionBatches` over a spied nutrition read. Its lookup is the shared
 * `useRecentRecipesNutrition` (`@commise/features-recipes/widget`), which imports the declaring hook module rather
 * than the `./hooks` barrel mocked above, so the table of mocked screens no longer reaches it. Web's
 * `RecipeWidgetSlot.nutrition.test.tsx` runs the same cases; the null-lookup case lives with the hook, in
 * `useRecentRecipesNutrition.test.tsx`.
 */
describe('RecipeWidgetSlot (Home) — the deferred calorie figure, end to end', () => {
    // The batch's answer reaches the slot through the query cache's batched notify, a macrotask after the request
    // settles, so the render is followed by a few drained turns (no DOM polling) — the same fixed settle the web suites use.
    const renderHome = async (): Promise<void> => {
        await act(async () => {
            render(withQueryClient(<RecipeWidgetSlot onSeeAllRecipes={noop} onSelectRecipe={noop} />));
        });

        // A fake-timer case drains its own timers; a real-timer drain there would wait forever.
        for (let round = 0; round < 4 && !vi.isFakeTimers(); round += 1) {
            await act(async () => {
                await new Promise((resolve) => setTimeout(resolve, 0));
            });
        }
    };

    it('shows the calorie SKELETON while the batch is in flight', async () => {
        vi.spyOn(serviceClient, 'getRecipeNutrition').mockImplementation(neverSettles);

        await renderHome();

        expect(screen.getAllByLabelText('Loading calories').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });

    it('shows the CHIP once the batch resolves', async () => {
        vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(KNOWN_RESPONSE);

        await renderHome();

        expect(screen.getByRole('img', { name: '420 cal' })).toBeTruthy();
        expect(screen.queryByLabelText('Loading calories')).toBeNull();
    });

    it('shows NOTHING when the batch OMITS this recipe — and no lingering skeleton', async () => {
        vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(OMITTING_RESPONSE);

        await renderHome();

        expect(screen.queryByLabelText('Loading calories')).toBeNull();
        expect(screen.queryByText(/cal$/u)).toBeNull();
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });

    // The read seam sets its own `retry: 1`, which the test client's `retry: false` does not override: a failed batch is
    // retried behind TanStack's backoff before it settles. Fake timers drain it, so the assertion runs after the skeleton
    // legitimately comes down rather than at a moment it is still up.
    it('shows NOTHING, and no spinner, when the batch REJECTS', async () => {
        vi.useFakeTimers();

        try {
            const read = vi.spyOn(serviceClient, 'getRecipeNutrition').mockRejectedValue(new Error('food unavailable'));

            await renderHome();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5_000);
            });

            expect(read, 'attempted, then retried once').toHaveBeenCalledTimes(2);
            expect(screen.queryByLabelText('Loading calories'), 'a failed batch must not leave a spinner').toBeNull();
            expect(screen.queryByText(/cal$/u)).toBeNull();
            expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('issues ONE batch request covering the recipes it renders', async () => {
        const read = vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(KNOWN_RESPONSE);

        await renderHome();

        expect(read).toHaveBeenCalledTimes(1);
        expect(read.mock.calls[0]?.[0]).toStrictEqual([RECIPE_ID]);
    });

    // ⛔ The widget caps its grid at MAX_RECENT_RECIPES, so the request must cap with it (web's slot always did; mobile
    // used to ask about every recipe the page returned): answers for recipes the widget never paints cost an endpoint
    // priced by its id count and show nothing.
    it('batches only the recipes the widget SHOWS when the page carries more', async () => {
        const ids = ['a', 'b', 'c', 'd', 'e', 'f'].map((tail) => `00000000-0000-4000-8000-00000000001${tail}`);
        listRecipesMock.mockResolvedValue(
            makeRecipePage(ids.map((id, index) => makeRecipe({ id, title: `Recipe ${index + 1}` }))),
        );
        const read = vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(OMITTING_RESPONSE);

        await renderHome();

        expect(screen.queryByText('Recipe 5'), 'the 5th card really is not shown').toBeNull();
        expect(read.mock.calls[0]?.[0]).toStrictEqual(ids.slice(0, 4));
    });

    it('asks for nothing at all when the viewer has no recipes', async () => {
        listRecipesMock.mockResolvedValue(makeRecipePage([]));
        const read = vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(OMITTING_RESPONSE);

        await renderHome();

        expect(read, 'an empty batch is a guaranteed 400 — it must never be sent').not.toHaveBeenCalled();
    });
});

/**
 * The collection detail, with the REAL `useRecipeNutritionBatches` over a spied nutrition read. Its lookup is the shared
 * `useCollectionDetail` (`@commise/features-recipes/collections`), which imports the declaring hook module rather than
 * the `./hooks` barrel mocked above, so the table of mocked screens no longer reaches it. Web's
 * `CollectionDetailContainer.nutrition.test.tsx` runs the same cases, and the session's own ids are pinned in
 * `useCollectionDetail.nutrition.test.tsx`.
 */
describe('CollectionDetailScreen — the deferred calorie figure, end to end', () => {
    const renderDetail = async (): Promise<void> => {
        await act(async () => {
            render(
                withQueryClient(
                    <CollectionDetailScreen
                        collectionId="col_1"
                        onSelectRecipe={noop}
                        onCreateRecipe={noop}
                        onDeleted={noop}
                        onCloned={noop}
                        onViewSource={noop}
                        onBack={noop}
                    />,
                ),
            );
        });
    };

    it('shows the calorie SKELETON while the batch is in flight', async () => {
        vi.spyOn(serviceClient, 'getRecipeNutrition').mockImplementation(neverSettles);

        await renderDetail();

        expect(screen.getAllByLabelText('Loading calories').length).toBeGreaterThan(0);
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });

    it('shows the CHIP once the batch resolves', async () => {
        vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(KNOWN_RESPONSE);

        await renderDetail();

        expect(screen.getByRole('img', { name: '420 cal' })).toBeTruthy();
        expect(screen.queryByLabelText('Loading calories')).toBeNull();
    });

    it('shows NOTHING when the batch OMITS this recipe — and no lingering skeleton', async () => {
        vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(OMITTING_RESPONSE);

        await renderDetail();

        expect(screen.queryByLabelText('Loading calories')).toBeNull();
        expect(screen.queryByText(/cal$/u)).toBeNull();
        expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
    });

    // The read seam sets its own `retry: 1`: a failed batch is retried behind TanStack's backoff before it settles, so
    // fake timers drain it and the assertion runs after the skeleton legitimately comes down.
    it('shows NOTHING, and no spinner, when the batch REJECTS', async () => {
        vi.useFakeTimers();

        try {
            const read = vi.spyOn(serviceClient, 'getRecipeNutrition').mockRejectedValue(new Error('food unavailable'));

            await renderDetail();
            await act(async () => {
                await vi.advanceTimersByTimeAsync(5_000);
            });

            expect(read, 'attempted, then retried once').toHaveBeenCalledTimes(2);
            expect(screen.queryByLabelText('Loading calories'), 'a failed batch must not leave a spinner').toBeNull();
            expect(screen.queryByText(/cal$/u)).toBeNull();
            expect(screen.getAllByText('Weeknight Pasta').length).toBeGreaterThan(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('⛔ batches EVERY member in ONE request, not just the revealed window', async () => {
        const members = Array.from({ length: 12 }, (_unused, index) =>
            makeRecipe({
                id: `00000000-0000-4000-8000-0000000000${String(index).padStart(2, '0')}`,
                title: `Member ${index}`,
            }),
        );
        getCollectionByIdMock.mockResolvedValue(makeCollectionWithRecipes(members));
        const read = vi.spyOn(serviceClient, 'getRecipeNutrition').mockResolvedValue(OMITTING_RESPONSE);

        await renderDetail();

        // The member list reveals a window at a time; batching only the window would re-batch on every "show more"
        // and blink the figures already on screen.
        expect(read).toHaveBeenCalledTimes(1);
        expect(read.mock.calls[0]?.[0]).toStrictEqual(members.map((member) => member.id));
    });
});
