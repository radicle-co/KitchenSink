/**
 * Component tests for CollectionListContainer (T071 web collection-list wiring). Covers every state the
 * container projects onto the shared collection-list leaves — `CollectionListFrame` around `CollectionListLoading`,
 * `CollectionListLoadError` (with retry) or `CollectionListResults` (populated and empty) — plus navigation on
 * select/create.
 *
 * Migrated (CP-6 T3) off `vi.mock('@kitchensink/recipe-service-client/hooks', ...)` onto the type-checked
 * fake-client seam: `renderWithRecipeClient` mounts the container through the REAL `useCollectionsInfinite`
 * hook (W5/C7 server-paged "Load more") over a real, network-guarded `RecipeServiceClient`
 * (`createFakeRecipeServiceClient`), stubbed per test with a type-checked `vi.spyOn(client, 'listCollections')`.
 * The Next router stays mocked — routing is not part of the recipe-service hooks seam this migration targets.
 *
 * ⚠️ UPDATED for slice 4 (`buildSpec.md` §5.1): New collection opens the sheet (the `/collections/new` page is deleted),
 * a created collection opens its detail, cards are links, and the first run's copy is the overhaul's.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { collectionQueries } from '@kitchensink/recipe-service-client';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecipeServiceProvider, recipeServiceKeys } from '@kitchensink/recipe-service-client/hooks';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithRecipeClient } from '@commise/test-utils';

import { CollectionListContainer } from '@/components/recipes/CollectionListContainer';

import { makeCollection, makeCollectionsPage } from './__fixtures__/collectionFixtures';

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: pushMock }),
}));

afterEach(() => {
    onlineManager.setOnline(true);
    vi.restoreAllMocks();
    vi.clearAllMocks();
});

describe('CollectionListContainer', () => {
    it('renders the loading state while the query is pending', () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockReturnValue(new Promise(() => {}));

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        expect(screen.getByRole('status', { name: 'Loading collections…' })).toBeInTheDocument();
    });

    it('renders the populated list when collections load', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(
            makeCollectionsPage([
                makeCollection({ id: 'col_1', name: 'Weeknight dinners' }),
                makeCollection({ id: 'col_2', name: 'Holiday baking' }),
            ]),
        );

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        expect(await screen.findByRole('link', { name: 'Weeknight dinners' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Holiday baking' })).toBeInTheDocument();
    });

    it('renders the empty state when the load succeeds with no collections', async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(makeCollectionsPage([]));

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        expect(await screen.findByText('Group recipes your way')).toBeInTheDocument();
    });

    // REWRITTEN (designer, 2026-11-03): the floating button stays in the first run, the same as New recipe, and the empty state
    // draws no create button of its own. So the first run has the wide header's button and the floating one, not a third.
    it("floats New collection on the first run too: the wide header's button and the floating one, no button in the empty state", async () => {
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(makeCollectionsPage([]));

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        await screen.findByText('Group recipes your way');
        expect(screen.getAllByRole('button', { name: 'New collection' })).toHaveLength(2);
        expect(
            screen
                .getByRole('heading', { name: 'Group recipes your way' })
                .closest('section')
                ?.querySelectorAll('button'),
        ).toHaveLength(0);
    });

    // The floating "New collection" (§3.4, §5.1) in its six states. The wide header's secondary button is always present
    // (jsdom applies no media query), so ONE "New collection" button means the floating one is absent and TWO means it
    // shows. ⚠️ NEW: the floating button used to mount while loading and vanish when the empty list arrived.
    describe('the floating New collection, by the list`s state', () => {
        const floating = () => screen.getAllByRole('button', { name: 'New collection' }).length - 1;

        it('loading: absent', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockReturnValue(new Promise(() => {}));

            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

            expect(floating()).toBe(0);
        });

        it('loading, then populated: appears once the list settles', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockResolvedValue(
                makeCollectionsPage([makeCollection({ id: 'c1', name: 'Weeknight dinners' })]),
            );

            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);
            expect(floating()).toBe(0);

            await screen.findByRole('link', { name: 'Weeknight dinners' });
            await waitFor(() => expect(floating()).toBe(1));
        });

        it('warm and populated: present from the first render, with no loading frame', () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockReturnValue(new Promise(() => {}));
            const queryClient = new QueryClient();
            queryClient.setQueryData(collectionQueries(client).listInfinite().queryKey, {
                pages: [makeCollectionsPage([makeCollection({ id: 'c1' })])],
                pageParams: [1],
            });

            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client, { queryClient });

            expect(floating()).toBe(1);
        });

        it('load error with nothing cached: shown', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockRejectedValue(new Error('boom'));

            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

            await screen.findByRole('alert');
            await waitFor(() => expect(floating()).toBe(1));
        });

        it('offline with nothing cached (the read parks): shown', async () => {
            onlineManager.setOnline(false);
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockRejectedValue(new Error('offline'));

            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

            await waitFor(() => expect(floating()).toBe(1));
        });

        // REWRITTEN (designer, 2026-11-03): the floating button also stays once the list turns empty, focused or not.
        it('the floating button stays, as the same node, when the list turns empty', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockReturnValue(new Promise(() => {}));
            const queryClient = new QueryClient();
            const queryKey = collectionQueries(client).listInfinite().queryKey;
            const pages = (items: ReturnType<typeof makeCollection>[]) => ({
                pages: [makeCollectionsPage(items)],
                pageParams: [1],
            });
            queryClient.setQueryData(queryKey, pages([makeCollection({ id: 'c1' })]));
            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client, { queryClient });
            const button = screen.getAllByRole('button', { name: 'New collection' })[1] as HTMLElement;
            act(() => button.focus());

            await act(async () => {
                queryClient.setQueryData(queryKey, pages([]));
                // TanStack tells subscribers on a 0 ms timer; let it fire, or the assertion below runs before the screen has heard.
                await new Promise((resolve) => setTimeout(resolve, 0));
            });

            expect(screen.getAllByRole('button', { name: 'New collection' }).includes(button)).toBe(true);
            expect(floating()).toBe(1);
        });

        it('a refetch of a warm list does not take it away', async () => {
            const client = createFakeRecipeServiceClient();
            vi.spyOn(client, 'listCollections').mockReturnValue(new Promise(() => {}));
            const queryClient = new QueryClient();
            const queryKey = collectionQueries(client).listInfinite().queryKey;
            queryClient.setQueryData(queryKey, {
                pages: [makeCollectionsPage([makeCollection({ id: 'c1' })])],
                pageParams: [1],
            });
            queryClient.getQueryCache().find({ queryKey })?.setState({ fetchStatus: 'fetching' });

            renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client, { queryClient });

            expect(floating()).toBe(1);
        });
    });

    it('renders the error state and retries on demand', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const listCollectionsSpy = vi.spyOn(client, 'listCollections').mockRejectedValue(new Error('boom'));

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(listCollectionsSpy).toHaveBeenCalledTimes(1);

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await screen.findByRole('alert');
        expect(listCollectionsSpy).toHaveBeenCalledTimes(2);
    });

    it('navigates to the collection detail route when a collection is selected', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(
            makeCollectionsPage([makeCollection({ id: 'col_42', name: 'Weeknight dinners' })]),
        );

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('link', { name: 'Weeknight dinners' }));

        expect(pushMock).toHaveBeenCalledWith('/en-US/collections/col_42');
    });

    it('opens the new-collection sheet, creates, and opens the new collection', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(makeCollectionsPage([makeCollection({ id: 'c1' })]));
        const create = vi
            .spyOn(client, 'createCollection')
            .mockResolvedValue(makeCollection({ id: 'col_new', name: 'Picnics' }));

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        // Slice 3: two controls open the sheet — the header's (shown from 840) and the floating one (below 840).
        const [newCollection] = await screen.findAllByRole('button', { name: 'New collection' });
        await user.click(newCollection as HTMLElement);
        const dialog = await screen.findByRole('dialog', { name: 'New collection' });
        await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Picnics');
        await user.click(within(dialog).getByRole('button', { name: 'Create collection' }));

        await waitFor(() => {
            expect(pushMock).toHaveBeenCalledWith('/en-US/collections/col_new');
        });
        expect(create).toHaveBeenCalledWith({ name: 'Picnics' });
        expect(pushMock).not.toHaveBeenCalledWith('/en-US/collections/new');
    });

    it('keeps what was typed and says so when the create fails', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(makeCollectionsPage([makeCollection({ id: 'c1' })]));
        vi.spyOn(client, 'createCollection').mockRejectedValue(new Error('down'));

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        // Slice 3: two controls open the sheet — the header's (shown from 840) and the floating one (below 840).
        const [newCollection] = await screen.findAllByRole('button', { name: 'New collection' });
        await user.click(newCollection as HTMLElement);
        const dialog = await screen.findByRole('dialog', { name: 'New collection' });
        await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Picnics');
        await user.click(within(dialog).getByRole('button', { name: 'Create collection' }));

        expect(await within(dialog).findByRole('alert')).toHaveTextContent(
            'We couldn’t create the collection. Try again.',
        );
        expect(within(dialog).getByRole('textbox', { name: 'Name' })).toHaveValue('Picnics');
    });

    it('advances the page and appends the next page when Load more is activated (W5/C7)', async () => {
        const user = userEvent.setup();
        const client = createFakeRecipeServiceClient();
        const listSpy = vi
            .spyOn(client, 'listCollections')
            .mockResolvedValueOnce(
                makeCollectionsPage([makeCollection({ id: 'col_1', name: 'Weeknight dinners' })], {
                    hasMore: true,
                    page: 1,
                }),
            )
            .mockResolvedValueOnce(
                makeCollectionsPage([makeCollection({ id: 'col_2', name: 'Holiday baking' })], {
                    hasMore: false,
                    page: 2,
                }),
            );

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        await screen.findByRole('link', { name: 'Weeknight dinners' });
        await user.click(screen.getByRole('button', { name: 'Load more' }));

        expect(await screen.findByRole('link', { name: 'Holiday baking' })).toBeInTheDocument();
        expect(listSpy).toHaveBeenCalledTimes(2);
        expect(listSpy).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    });

    /**
     * ⛔ A failed NEXT page is not a failed list. TanStack keeps the loaded pages when `fetchNextPage` rejects — and
     * still reports `isError` — so mapping `isError` to the list's error state threw away every loaded collection.
     */
    it('⛔ keeps the loaded collections when the next page fails, and Try again loads it', async () => {
        const user = userEvent.setup();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const client = createFakeRecipeServiceClient();
        vi.spyOn(client, 'listCollections')
            .mockResolvedValueOnce(
                makeCollectionsPage([makeCollection({ id: 'col_1', name: 'Weeknight dinners' })], {
                    hasMore: true,
                    page: 1,
                }),
            )
            .mockRejectedValueOnce(new Error('recipe service unavailable'))
            .mockResolvedValueOnce(
                makeCollectionsPage([makeCollection({ id: 'col_2', name: 'Holiday baking' })], {
                    hasMore: false,
                    page: 2,
                }),
            );

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client);

        await user.click(await screen.findByRole('button', { name: 'Load more' }));

        // The announced alert: the quiet Try again button also describes itself with this text, hidden, so it is not a lone match.
        expect(await screen.findByRole('alert')).toHaveTextContent('We couldn’t load more collections.');
        expect(screen.getByRole('link', { name: 'Weeknight dinners' })).toBeInTheDocument();
        expect(screen.queryByText('We couldn’t load your collections.')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        expect(await screen.findByRole('link', { name: 'Holiday baking' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Weeknight dinners' })).toBeInTheDocument();
    });
});

describe('CollectionListContainer — a failed refresh of the rows on screen', () => {
    it('⛔ keeps the rows, says the refresh failed, and a Try again that works clears it and moves focus to the heading', async () => {
        const user = userEvent.setup();
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        const client = createFakeRecipeServiceClient();
        const page = makeCollectionsPage([makeCollection({ id: 'col_1', name: 'Weeknight dinners' })]);
        const listCollections = vi
            .spyOn(client, 'listCollections')
            .mockResolvedValueOnce(page)
            .mockRejectedValueOnce(new Error('network down'))
            .mockResolvedValue(page);

        renderWithRecipeClient(<CollectionListContainer locale="en-US" />, client, { queryClient });
        await screen.findByRole('link', { name: 'Weeknight dinners' });

        await act(async () => {
            await queryClient.refetchQueries({ queryKey: recipeServiceKeys.collections });
        });

        expect(await screen.findAllByText('We couldn’t refresh your collections.')).not.toHaveLength(0);
        expect(screen.getByRole('link', { name: 'Weeknight dinners' })).toBeInTheDocument();
        expect(screen.queryByText('We couldn’t load your collections.')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Try again' }));

        await waitFor(() => expect(screen.queryAllByText('We couldn’t refresh your collections.')).toHaveLength(0));
        expect(listCollections).toHaveBeenCalledTimes(3);
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Recipes' })));
    });
});

/**
 * `/collections` is server-prefetched. The heading and create action are the frame, outside the read boundary, so they
 * ship in the HTML either way; the rows ship only when the prefetch succeeded, and a failed one ships the loading state
 * with no read on the server (B19).
 */
describe('CollectionListContainer — across the server render', () => {
    function page(client: ReturnType<typeof createFakeRecipeServiceClient>, queryClient: QueryClient): ReactNode {
        return (
            <LocaleProvider locale="en-US">
                <QueryClientProvider client={queryClient}>
                    <RecipeServiceProvider client={client}>
                        <CollectionListContainer locale="en-US" />
                    </RecipeServiceProvider>
                </QueryClientProvider>
            </LocaleProvider>
        );
    }

    /** The request's cache after a SUCCESSFUL prefetch, built exactly as the page builds it. */
    async function prefetched(client: ReturnType<typeof createFakeRecipeServiceClient>): Promise<QueryClient> {
        const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });

        await queryClient.prefetchInfiniteQuery(collectionQueries(client).listInfinite());

        return queryClient;
    }

    it('⛔ ships the heading AND the prefetched rows in the server HTML, reading nothing more', async () => {
        const client = createFakeRecipeServiceClient();
        const list = vi
            .spyOn(client, 'listCollections')
            .mockResolvedValue(makeCollectionsPage([makeCollection({ id: 'col_1', name: 'Weeknight Dinners' })]));
        const queryClient = await prefetched(client);

        const html = renderToString(page(client, queryClient));

        expect(html).toContain('Collections');
        expect(html).toContain('Weeknight Dinners');
        expect(list).toHaveBeenCalledTimes(1);
    });

    it('ships the heading and the loading state, reading nothing, when the prefetch failed', () => {
        const client = createFakeRecipeServiceClient();
        const list = vi.spyOn(client, 'listCollections');

        const html = renderToString(page(client, new QueryClient({ defaultOptions: { queries: { retry: false } } })));

        expect(html).toContain('New collection');
        expect(html).toContain('Loading collections…');
        expect(list).not.toHaveBeenCalled();
    });

    it('hydrates the prefetched rows with no recoverable error and no refetch', async () => {
        const client = createFakeRecipeServiceClient();
        const list = vi
            .spyOn(client, 'listCollections')
            .mockResolvedValue(makeCollectionsPage([makeCollection({ id: 'col_1', name: 'Weeknight Dinners' })]));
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
        expect(container.textContent).toContain('Weeknight Dinners');
        container.remove();
    });
});
