/**
 * Component tests for RecipeListContainer (T09x web recipe-list wiring). Covers every state the container
 * composes from the shared recipe-list leaves — the frame around a suspense read whose fallbacks are the loading and
 * load-error leaves and whose settled branch is the results — plus search filtering, facet chips, navigation on
 * select/create, and the server render of the prefetched `/recipes` page.
 *
 * Migrated (CP-6 T3) off `vi.mock('@kitchensink/recipe-service-client/hooks', ...)` onto the type-checked
 * fake-client seam: `renderWithRecipeClient` mounts the container through the REAL `useRecipes` hook over a
 * real, network-guarded `RecipeServiceClient` (`createFakeRecipeServiceClient`), stubbed per test with a
 * type-checked `vi.spyOn(client, 'listRecipes')`.
 *
 * ⚠️ UPDATED for slice 4: the container reads the whole library (`recipeQueries(client).library`), the copy is the
 * overhaul's, the cards are links, and the segments replace the source switcher. The Next router stays mocked — routing is not part of the
 * recipe-service hooks seam this migration targets.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecipeServiceClient, recipeQueries } from '@kitchensink/recipe-service-client';
import { RecipeServiceProvider, recipeServiceKeys } from '@kitchensink/recipe-service-client/hooks';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithRecipeClient } from '@commise/test-utils';

import { RecipeListContainer } from '@/components/recipes/RecipeListContainer';

import { makePublicRecipe, makeRecipesPage } from './__fixtures__/recipeFixtures';

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

// The grid/list choice is an account setting (ADR-0059), covered over a real cache in `src/components/recipes/__tests__`.
vi.mock('@/hooks/useRecipeViewSetting', () => ({
    useRecipeViewSetting: () => ({ viewChoice: undefined, chooseView: () => undefined, saveFailed: false }),
}));
vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: pushMock }),
}));

afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

// §3.4 (first fetch in flight: none; offline or load error: shown). The button is the FRAME's, outside the read boundary:
// ⚠️ NEW, because it used to live inside the boundary, where a paused (offline) read never rendered it at all.
describe('RecipeListContainer — the floating create button, by the library`s state', () => {
    it('offline with nothing cached (the first fetch parks): shown, and opens the editor', async () => {
        onlineManager.setOnline(false);
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('offline'));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await user.click(await screen.findByRole('button', { name: 'New recipe' }));

        expect(pushMock).toHaveBeenCalledExactlyOnceWith('/en-US/recipes/new');
    });

    it('warm and populated: present on the first render, and a refetch does not take it away', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));
        const queryClient = new QueryClient();
        const queryKey = recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey;
        queryClient.setQueryData(queryKey, {
            pages: [{ data: [], total: 2, hasMore: false, nextFirstPage: 2 }],
            pageParams: [1],
        });
        queryClient.getQueryCache().find({ queryKey })?.setState({ fetchStatus: 'fetching' });

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client, { queryClient });

        expect(screen.getByRole('button', { name: 'New recipe' })).toBeInTheDocument();
    });

    it('empty (the first run): never appears, even in the frame before the empty page settles', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(makeRecipesPage([]));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        expect(screen.queryByRole('button', { name: 'New recipe' })).not.toBeInTheDocument();

        await screen.findByRole('button', { name: 'Add a recipe' });
        expect(screen.queryByRole('button', { name: 'New recipe' })).not.toBeInTheDocument();
    });

    it('a focused floating button stays when the library turns empty, and goes once focus leaves it', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));
        const queryClient = new QueryClient();
        const queryKey = recipeQueries(client).library({ sortBy: 'updatedAt' }).queryKey;
        const chunk = (total: number) => ({
            pages: [{ data: [], total, hasMore: false, nextFirstPage: 2 }],
            pageParams: [1],
        });
        queryClient.setQueryData(queryKey, chunk(2));
        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client, { queryClient });
        const button = screen.getByRole('button', { name: 'New recipe' });
        act(() => button.focus());

        await act(async () => {
            queryClient.setQueryData(queryKey, chunk(0));
            // TanStack tells subscribers on a 0 ms timer; let it fire, or the assertion below runs before the screen has heard.
            await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(screen.getByRole('button', { name: 'New recipe' })).toBe(button);

        act(() => button.blur());

        await waitFor(() => expect(screen.queryByRole('button', { name: 'New recipe' })).not.toBeInTheDocument());
    });

    it('a term typed while loading, on a library that settles EMPTY, keeps it (a no-match has no create action)', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        let settle: (page: ReturnType<typeof makeRecipesPage>) => void = () => undefined;
        vi.spyOn(client, 'listRecipes').mockReturnValue(
            new Promise((resolve) => {
                settle = resolve;
            }),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await user.type(screen.getByRole('searchbox', { name: 'Search your recipes' }), 'zzz');
        expect(screen.queryByRole('button', { name: 'New recipe' })).not.toBeInTheDocument();

        await act(async () => {
            settle(makeRecipesPage([]));
        });

        expect(await screen.findByRole('button', { name: 'New recipe' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).not.toBeInTheDocument();
    });
});

describe('RecipeListContainer', () => {
    it('renders the loading state while the query is pending', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(screen.getByRole('status', { name: 'Loading recipes' })).toBeInTheDocument();
    });

    it('mounts NO create control while the query is pending, so none can vanish as it settles', () => {
        // The container-level half of the create-dial fix: this container is what feeds the query's flags
        // into the shared leaf, so a leaf-only assertion could not catch a container that mapped a pending
        // query onto `ready`. The dial used to mount here, over a library that had not yet said it was
        // empty — a first-run cook pressed it, the menu opened, the empty state settled and the whole
        // control detached under their finger.
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(screen.queryByRole('button', { name: 'New recipe' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).not.toBeInTheDocument();
    });

    it('keeps the heading, the segments and the search field on screen while the library loads', () => {
        // §11.0: the pending read suspends the RESULTS only. The frame sits outside the boundary, so a cook can start
        // typing before the library has answered.
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(screen.getByRole('heading', { name: 'Recipes' })).toBeInTheDocument();
        expect(screen.getByRole('navigation', { name: 'Recipes' })).toBeInTheDocument();
        expect(screen.getByRole('searchbox', { name: 'Search your recipes' })).toBeInTheDocument();
        expect(screen.queryByRole('group', { name: 'Quick filters' })).not.toBeInTheDocument();
    });

    it('renders the populated list with a count when recipes load', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([
                makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }),
                makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }),
            ]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(await screen.findByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
        expect(screen.getByText('2 recipes')).toBeInTheDocument();
    });

    it('renders the empty state when the load succeeds with no recipes', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(makeRecipesPage([]));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(await screen.findByText('Your recipe box is empty')).toBeInTheDocument();
        // The loading branch must have FLIPPED, not merely been joined by the empty copy.
        expect(screen.queryByRole('status', { name: 'Loading recipes' })).not.toBeInTheDocument();
    });

    it('settles on the error state — never a permanent skeleton — when the recipe request HANGS', async () => {
        // The reported first-run bug: on a hung connection the query stays `isPending && isFetching`, so
        // `status` never leaves 'loading' and BOTH the empty branch and the error branch (with its retry) are
        // unreachable — the surface shimmers forever. Driven through a REAL client over a fetch double that
        // never answers, so the assertion is on the SURFACE the viewer sees, not on the client in isolation.
        const client = new RecipeServiceClient({
            baseUrl: 'https://recipes.example.test',
            token: 't',
            fetch: (() => new Promise<Response>(() => undefined)) as unknown as typeof fetch,
            timeoutMs: 25,
        });

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
        expect(screen.queryByRole('status', { name: 'Loading recipes' })).not.toBeInTheDocument();
    });

    it('renders the error state and retries on demand', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const listRecipesSpy = vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('boom'));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(listRecipesSpy).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await vi.waitFor(() => expect(listRecipesSpy).toHaveBeenCalledTimes(2));
    });

    it('⛔ keeps the create button on a load error: one tap opens the editor (slice 8)', async () => {
        // Creating a recipe does not depend on the read that failed, and the error body has no create CTA — hiding the
        // button would leave Try again as the only action (wireframe recipe-list, "Load Error State").
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('boom'));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'New recipe' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/new');
    });

    it('⛔ keeps the typed search term across Try again — the term lives above the read boundary', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes')
            .mockRejectedValueOnce(new Error('boom'))
            .mockResolvedValue(
                makeRecipesPage([
                    makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }),
                    makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }),
                ]),
            );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('alert');
        await user.type(screen.getByRole('searchbox', { name: 'Search your recipes' }), 'roast');

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
        expect(screen.getByRole('searchbox', { name: 'Search your recipes' })).toHaveValue('roast');
        expect(screen.queryByRole('link', { name: 'Weeknight Pasta' })).not.toBeInTheDocument();
    });

    it('navigates to the recipe detail route when a recipe is selected', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([makePublicRecipe({ id: 'rec_42', title: 'Weeknight Pasta' })]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('link', { name: 'Weeknight Pasta' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/rec_42');
    });

    it('navigates to the create route from the empty-state create CTA', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(makeRecipesPage([]));

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        // Empty list → the create control is the empty-state CTA (the FAB is suppressed on empty; L1).
        await user.click(await screen.findByRole('button', { name: 'Add a recipe' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/recipes/new');
    });

    it('navigates to the create route in one press of the floating "New recipe" when the list is populated', async () => {
        // REWRITTEN for slice 8 (build spec §3.4): the button no longer discloses a menu; one press opens the editor.
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'New recipe' }));

        expect(pushMock).toHaveBeenCalledExactlyOnceWith('/en-US/recipes/new');
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('filters the loaded recipes by the search term', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([
                makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' }),
                makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast' }),
            ]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.type(screen.getByRole('searchbox', { name: 'Search your recipes' }), 'roast');

        expect(screen.getByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Weeknight Pasta' })).not.toBeInTheDocument();
    });

    it('says NO MATCH — not "no recipes yet" — when the search filters every loaded recipe out, and keeps the dial', async () => {
        // The container is what turns the typed term into the results' `narrowed` answer; a container that stopped
        // passing it would tell a cook with a full library that they have nothing, and offer first-run copy.
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        await user.type(screen.getByRole('searchbox', { name: 'Search your recipes' }), 'zzz');

        expect(screen.getByText('No recipes match')).toBeInTheDocument();
        expect(screen.queryByText('Your recipe box is empty')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'New recipe' })).toBeInTheDocument();
    });

    it('says NO MATCH — not first-run copy — when pressed CHIPS alone filter every row out', async () => {
        // No search term at all: only the chips narrow. Each chip is derived from a recipe that carries it, so one
        // chip can never empty the list — two that no single recipe satisfies together can. A container that told the
        // results only about the search term would call this cook's full library empty.
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([
                makePublicRecipe({
                    id: 'rec_1',
                    title: 'Weeknight Pasta',
                    dietaryFlags: ['Vegetarian'],
                    cuisine: 'British',
                }),
                makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast', dietaryFlags: [], cuisine: 'Italian' }),
            ]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        const chips = screen.getByRole('group', { name: 'Quick filters' });
        await user.click(within(chips).getByRole('button', { name: /^Vegetarian( \d+)?$/ }));
        await user.click(within(chips).getByRole('button', { name: /^Italian( \d+)?$/ }));

        expect(screen.getByText('No recipes match')).toBeInTheDocument();
        expect(screen.queryByText('Your recipe box is empty')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add a recipe' })).not.toBeInTheDocument();
    });

    // Slice 4 (`buildSpec.md` §4.3): the Community source is gone — Discover is its own destination — and the Recipes
    // screen's places are the My recipes · Collections segments, real links with this list the current one.
    it('offers My recipes · Collections as real links, with My recipes current', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        const nav = screen.getByRole('navigation', { name: 'Recipes' });
        expect(within(nav).getByRole('link', { name: 'Collections' })).toHaveAttribute('href', '/en-US/collections');
        expect(within(nav).getByRole('link', { name: 'My recipes' })).toHaveAttribute('href', '/en-US/recipes');
        expect(within(nav).getByRole('link', { name: 'My recipes' })).toHaveAttribute('aria-current', 'page');
    });

    it('derives quick-filter chips from the loaded dietary flags + cuisine and filters by one (L4)', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([
                makePublicRecipe({
                    id: 'rec_1',
                    title: 'Weeknight Pasta',
                    dietaryFlags: ['Vegetarian'],
                    cuisine: 'Italian',
                }),
                makePublicRecipe({ id: 'rec_2', title: 'Sunday Roast', dietaryFlags: [], cuisine: 'British' }),
            ]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        const chips = screen.getByRole('group', { name: 'Quick filters' });
        // Real facet dimensions surface as chips (dietary flags + cuisines), not free-form tags.
        expect(within(chips).getByRole('button', { name: /^Vegetarian( \d+)?$/ })).toBeInTheDocument();
        expect(within(chips).getByRole('button', { name: /^Italian( \d+)?$/ })).toBeInTheDocument();
        expect(within(chips).getByRole('button', { name: /^British( \d+)?$/ })).toBeInTheDocument();

        await user.click(within(chips).getByRole('button', { name: /^Vegetarian( \d+)?$/ }));

        // Only the recipe carrying the active facet remains.
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: 'Sunday Roast' })).not.toBeInTheDocument();

        // "All" clears the filter and restores every row.
        await user.click(within(chips).getByRole('button', { name: /^All( \d+)?$/ }));
        expect(screen.getByRole('link', { name: 'Sunday Roast' })).toBeInTheDocument();
    });

    it('surfaces a "Quick (<30m)" chip that filters to recipes under the 30-minute threshold (L4/#4)', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([
                makePublicRecipe({ id: 'rec_1', title: 'Overnight Oats', totalTimeMinutes: 5 }),
                makePublicRecipe({ id: 'rec_2', title: "Grandma's Pasta", totalTimeMinutes: 45 }),
            ]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: 'Overnight Oats' });

        const chips = screen.getByRole('group', { name: 'Quick filters' });
        const quickChip = within(chips).getByRole('button', { name: /^Under 30 min/ });
        expect(screen.queryByRole('button', { name: 'quick' })).not.toBeInTheDocument();

        await user.click(quickChip);

        expect(screen.getByRole('link', { name: 'Overnight Oats' })).toBeInTheDocument();
        expect(screen.queryByRole('link', { name: "Grandma's Pasta" })).not.toBeInTheDocument();
    });

    it('omits the "Quick (<30m)" chip when no loaded recipe qualifies (other facets still render)', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(
            makeRecipesPage([
                makePublicRecipe({ id: 'rec_1', title: "Grandma's Pasta", totalTimeMinutes: 45, cuisine: 'Italian' }),
            ]),
        );

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client);
        await screen.findByRole('link', { name: "Grandma's Pasta" });

        const chips = screen.getByRole('group', { name: 'Quick filters' });
        expect(within(chips).getByRole('button', { name: /^Italian( \d+)?$/ })).toBeInTheDocument();
        expect(within(chips).queryByRole('button', { name: /^Under 30 min/ })).not.toBeInTheDocument();
    });
});

describe('RecipeListContainer — a failed refresh of the rows on screen', () => {
    it('⛔ keeps the rows, says the refresh failed, and a Try again that works clears it and moves focus to the heading', async () => {
        const user = userEvent.setup();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const client = createFakeRecipeServiceClient();
        const page = makeRecipesPage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]);
        const listRecipes = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValueOnce(page)
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(page);

        renderWithRecipeClient(<RecipeListContainer locale="en-US" />, client, { queryClient });
        await screen.findByRole('link', { name: 'Weeknight Pasta' });

        // A focus or reconnect refetch that fails over the loaded page.
        await act(async () => {
            await queryClient.refetchQueries({ queryKey: recipeServiceKeys.recipeLists });
        });

        expect(await screen.findAllByText('We couldn’t refresh your recipes.')).not.toHaveLength(0);
        expect(screen.getByRole('link', { name: 'Weeknight Pasta' })).toBeInTheDocument();
        expect(screen.queryByText('We couldn’t load your recipes.')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.queryAllByText('We couldn’t refresh your recipes.')).toHaveLength(0));
        expect(listRecipes).toHaveBeenCalledTimes(3);
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Recipes' })));
    });
});

/**
 * `/recipes` is server-prefetched. The frame (heading, source switcher, search) sits outside the read boundary, so it
 * ships in the HTML either way; the rows ship only when the prefetch succeeded, and a failed one ships the loading state
 * with no read on the server (B19).
 */
describe('RecipeListContainer — across the server render', () => {
    function page(client: ReturnType<typeof createFakeRecipeServiceClient>, queryClient: QueryClient): ReactNode {
        return (
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <RecipeListContainer locale="en-US" />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
    }

    /** The request's cache after a SUCCESSFUL prefetch, built exactly as the page builds it. */
    async function prefetched(client: ReturnType<typeof createFakeRecipeServiceClient>): Promise<QueryClient> {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

        await queryClient.prefetchInfiniteQuery(recipeQueries(client).library({ sortBy: 'updatedAt' }));

        return queryClient;
    }

    it('⛔ ships the frame AND the prefetched rows in the server HTML, reading nothing more', async () => {
        const client = createFakeRecipeServiceClient();
        const list = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValue(makeRecipesPage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]));
        const queryClient = await prefetched(client);

        const html = renderToString(page(client, queryClient));

        expect(html).toContain('Search your recipes');
        expect(html).toContain('Weeknight Pasta');
        expect(html).not.toContain('Loading recipes');
        expect(list).toHaveBeenCalledTimes(1);
    });

    it('ships the frame and the loading state — no dial — reading nothing, when the prefetch failed', () => {
        const client = createFakeRecipeServiceClient();
        const list = vi.spyOn(client, 'listRecipes');

        const html = renderToString(page(client, new QueryClient({ defaultOptions: { queries: { retry: false } } })));

        expect(html).toContain('Search your recipes');
        expect(html).toContain('Loading recipes');
        expect(html).not.toContain('New recipe');
        expect(list).not.toHaveBeenCalled();
    });

    it('hydrates the prefetched rows with no recoverable error and no refetch', async () => {
        const client = createFakeRecipeServiceClient();
        const list = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValue(makeRecipesPage([makePublicRecipe({ id: 'rec_1', title: 'Weeknight Pasta' })]));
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
        expect(list).toHaveBeenCalledTimes(2);
        expect(container.textContent).toContain('Weeknight Pasta');
        container.remove();
    });
});
