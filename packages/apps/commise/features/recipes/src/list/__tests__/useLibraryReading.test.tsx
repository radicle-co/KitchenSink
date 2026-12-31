// @vitest-environment jsdom
/**
 * The non-suspending library read. A NEW SORT is a new query key; without placeholder data it would flip the list
 * back to `pending` (and the header with it) every time the cook changes the sort, which the suspense version hid
 * behind `useDeferredValue`. The previous library stays on screen until the new order lands.
 */
import { makeRecipe } from '@kitchensink/recipe-core/testing';
import {
    applyRecipeCreated,
    applyRecipeDeleted,
    RecipeServiceProvider,
} from '@kitchensink/recipe-service-client/hooks';
import { recipeQueries, recipeServiceKeys, type RecipeServiceClient } from '@kitchensink/recipe-service-client';
import { createFakeRecipeServiceClient } from '@kitchensink/recipe-service-client/testing';
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

import { useLibraryReading } from '../useLibraryReading.js';

const client = createFakeRecipeServiceClient();
let queryClient = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
        <RecipeServiceProvider client={client}>{children}</RecipeServiceProvider>
    </QueryClientProvider>
);
const chunk = { pages: [{ data: [], total: 0, hasMore: false, nextFirstPage: 2 }], pageParams: [1] };

beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => {}));
});

describe('useLibraryReading', () => {
    it('is pending while nothing is cached', () => {
        const { result } = renderHook(() => useLibraryReading(recipeQueries(client).library({ sortBy: 'updatedAt' })), {
            wrapper,
        });

        expect(result.current.reading.kind).toBe('pending');
    });

    it('is settled from the cache with no fetch needed to render', () => {
        queryClient.setQueryData(recipeServiceKeys.recipeLibrary({ sortBy: 'updatedAt' }), chunk as never);
        const { result } = renderHook(() => useLibraryReading(recipeQueries(client).library({ sortBy: 'updatedAt' })), {
            wrapper,
        });

        expect(result.current.reading.kind).toBe('settled');
    });

    it('keeps the previous library on screen while a changed sort is pending', () => {
        queryClient.setQueryData(recipeServiceKeys.recipeLibrary({ sortBy: 'updatedAt' }), chunk as never);
        const { result, rerender } = renderHook(
            ({ sortBy }: { sortBy: 'updatedAt' | 'title' }) =>
                useLibraryReading(recipeQueries(client).library({ sortBy })),
            { wrapper, initialProps: { sortBy: 'updatedAt' } },
        );

        rerender({ sortBy: 'title' });

        expect(result.current.reading.kind).toBe('settled');
    });
});

// #710: while another screen covers the list, it must not read (Android takes the covered list out of the window, so a
// row that arrives then moves the cook's place), and it reads on the return only when something can have changed.
describe('useLibraryReading while the list is covered', () => {
    const TEN_MINUTES = 10 * 60_000;
    /** Past the library read's staleness window. */
    const A_WHILE = 31_000;

    /** A server answer holding these recipes. */
    const answer = (...ids: readonly string[]) => ({
        data: ids.map((id) => makeRecipe({ id })),
        total: ids.length,
        page: 1,
        pageSize: 100,
        hasMore: false,
    });
    type Answer = ReturnType<typeof answer>;
    let listRecipes: MockInstance<RecipeServiceClient['listRecipes']>;

    /** Every read stays open until the test answers it. */
    const holdReads = (): ((value: Answer) => Promise<void>)[] => {
        const held: ((value: Answer) => Promise<void>)[] = [];
        listRecipes.mockImplementation(
            () =>
                new Promise((resolve) => {
                    held.push(async (value) => {
                        resolve(value);
                        await flush();
                    });
                }),
        );

        return held;
    };

    /** Let the started reads and TanStack's scheduled notifications run. */
    const flush = async (ms = 0): Promise<void> => {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(ms);
        });
    };

    interface Props {
        readonly covered: boolean;
        readonly offline?: boolean;
        readonly sortBy?: 'updatedAt' | 'title';
    }

    /** The ids each render drew, so a test can assert what the FIRST render of a return showed. */
    let drawn: (readonly string[] | undefined)[] = [];

    const mount = (initial: Props) =>
        renderHook(
            ({ covered, offline = false, sortBy = 'updatedAt' }: Props) => {
                const read = useLibraryReading(recipeQueries(client).library({ sortBy }), { covered, offline });
                drawn.push(
                    read.reading.kind === 'settled'
                        ? read.reading.data.pages.flatMap((page) => page.data.map((recipe) => recipe.id))
                        : undefined,
                );

                return read;
            },
            { wrapper, initialProps: initial },
        );

    /** Uncover, and return what the first render of the return drew. */
    const returnTo = (hook: ReturnType<typeof mount>): readonly string[] | undefined => {
        const before = drawn.length;
        hook.rerender({ covered: false });

        return drawn[before];
    };

    /** A save, through the app's own cache rule. */
    const save = async (): Promise<void> => {
        act(() => {
            applyRecipeCreated(queryClient);
        });
        await flush();
    };

    beforeEach(() => {
        vi.useFakeTimers();
        listRecipes = vi.spyOn(client, 'listRecipes');
        drawn = [];
        queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'offlineFirst' } } });
    });

    afterEach(() => {
        cleanup();
        focusManager.setFocused();
        onlineManager.setOnline(true);
        vi.useRealTimers();
    });

    /** A mounted, settled, then covered list of one recipe. */
    const coveredList = async (): Promise<ReturnType<typeof mount>> => {
        const reads = listRecipes.mockResolvedValue(answer('a'));
        const hook = mount({ covered: false });
        await flush();
        hook.rerender({ covered: true });
        await flush();
        reads.mockClear();

        return hook;
    };

    // The cancel is aimed at the list's own read: another open read, such as the editor's, goes on.
    it('cancels no other read when the list starts to rest with its own read open', async () => {
        listRecipes.mockResolvedValue(answer('a'));
        const hook = mount({ covered: false });
        await flush();
        holdReads();
        await save();
        void queryClient.query({ queryKey: ['other'], queryFn: () => new Promise(() => {}) }).catch(() => undefined);

        hook.rerender({ covered: true });
        await flush();

        expect(queryClient.getQueryState(['other'])?.fetchStatus).toBe('fetching');
    });

    it('leaves an open read alone when the list mounts uncovered', async () => {
        listRecipes.mockClear();
        holdReads();
        void queryClient.infiniteQuery(recipeQueries(client).library({ sortBy: 'updatedAt' })).catch(() => undefined);

        mount({ covered: false });
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it('does not fail on a return to the foreground after the stored read was removed', async () => {
        await coveredList();
        queryClient.removeQueries({ queryKey: recipeServiceKeys.recipeLibrary({ sortBy: 'updatedAt' }) });
        focusManager.setFocused(false);

        expect(() => {
            focusManager.setFocused(true);
        }).not.toThrow();
    });

    // Judged on the list's own stored read: a newer read of the same library under another sort must not rest it.
    it('goes on reading while its own read is empty, although a newer read under another sort holds recipes', async () => {
        listRecipes.mockResolvedValue(answer());
        const hook = mount({ covered: false });
        await flush(A_WHILE);
        queryClient.setQueryData(recipeServiceKeys.recipeLibrary({ sortBy: 'title' }), {
            pages: [{ ...answer('a'), nextFirstPage: 2 }],
            pageParams: [1],
        });
        hook.rerender({ covered: true });
        await flush();
        listRecipes.mockClear();

        await save();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it('reads an old stored list on mount when the host says nothing about cover', async () => {
        listRecipes.mockClear();
        queryClient.setQueryData(
            recipeServiceKeys.recipeLibrary({ sortBy: 'updatedAt' }),
            { pages: [{ ...answer('a'), nextFirstPage: 2 }], pageParams: [1] },
            { updatedAt: 0 },
        );
        holdReads();

        renderHook(() => useLibraryReading(recipeQueries(client).library({ sortBy: 'updatedAt' })), { wrapper });
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it('does not read under the cover, and reads once on the return', async () => {
        const hook = await coveredList();
        listRecipes.mockResolvedValue(answer('new', 'a'));

        await save();
        await flush(A_WHILE);

        expect(listRecipes).not.toHaveBeenCalled();

        returnTo(hook);
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
        expect(drawn.at(-1)).toEqual(['new', 'a']);
    });

    it('reads nothing on the return when nothing changed, however long it was covered', async () => {
        const hook = await coveredList();
        await flush(TEN_MINUTES);

        expect(returnTo(hook)).toEqual(['a']);
        await flush(A_WHILE);

        expect(listRecipes).not.toHaveBeenCalled();
    });

    it.each(['fetching', 'paused'] as const)(
        'reads again on the return when a save landed while a %s read was open under the cover',
        async (state) => {
            // `online` mode is what parks a read before its first try, so it can wait for the network.
            queryClient.setDefaultOptions({ queries: { retry: false, networkMode: 'online' } });
            const reads = listRecipes.mockResolvedValue(answer('a'));
            const hook = mount({ covered: false });
            await flush();
            const held = holdReads();
            onlineManager.setOnline(state === 'fetching');

            void hook.result.current.query.refetch();
            await flush();
            hook.rerender({ covered: true });
            await flush();
            await save();
            onlineManager.setOnline(true);
            await flush();
            await held[0]?.(answer('a'));
            reads.mockResolvedValue(answer('new', 'a'));
            reads.mockClear();

            returnTo(hook);
            await flush();

            expect(listRecipes).toHaveBeenCalledTimes(1);
            expect(drawn.at(-1)).toEqual(['new', 'a']);
        },
    );

    it('reads once on the return when a read was open as the list was covered, though nothing was saved', async () => {
        const reads = listRecipes.mockResolvedValue(answer('a'));
        const hook = mount({ covered: false });
        await flush();
        const held = holdReads();
        void hook.result.current.query.refetch();
        await flush();
        hook.rerender({ covered: true });
        await flush();
        await held[0]?.(answer('a'));
        reads.mockResolvedValue(answer('a'));
        reads.mockClear();

        returnTo(hook);
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    const comeBack = {
        'the app comes to the foreground': async () => {
            focusManager.setFocused(false);
            focusManager.setFocused(true);
            await flush();
        },
        'the phone comes back online': async (hook: ReturnType<typeof mount>) => {
            hook.rerender({ covered: true, offline: true });
            hook.rerender({ covered: true });
            await flush();
        },
    };

    it.each(Object.entries(comeBack))('reads once on the return when %s with an old list', async (_name, event) => {
        const hook = await coveredList();
        await flush(A_WHILE);

        await event(hook);
        expect(listRecipes).not.toHaveBeenCalled();
        returnTo(hook);
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it('judges the age when the device is back online, not when it went offline', async () => {
        const hook = await coveredList();
        hook.rerender({ covered: true, offline: true });
        await flush(A_WHILE);
        hook.rerender({ covered: true });

        returnTo(hook);
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it('reads on the return when the list is uncovered while still offline with old rows', async () => {
        const hook = await coveredList();
        hook.rerender({ covered: true, offline: true });
        await flush(A_WHILE);

        hook.rerender({ covered: false, offline: true });
        await flush();

        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it.each(Object.entries(comeBack))('reads nothing when %s with a young list', async (_name, event) => {
        const hook = await coveredList();

        await event(hook);
        returnTo(hook);
        await flush();

        expect(listRecipes).not.toHaveBeenCalled();
    });

    it('reads again when a new mount finds an old stored list, as it did', async () => {
        const reads = listRecipes.mockResolvedValue(answer('a'));
        mount({ covered: false }).unmount();
        await flush();
        mount({ covered: false }).unmount();
        await flush(A_WHILE);
        reads.mockClear();

        mount({ covered: false });
        await flush();

        expect(reads).toHaveBeenCalledTimes(1);
    });

    it('goes on reading under the cover until the first rows arrive, and has them on the return', async () => {
        const held = holdReads();
        const hook = mount({ covered: false });
        await flush();
        hook.rerender({ covered: true });
        await flush();
        await held[0]?.(answer('a'));
        await flush();

        expect(returnTo(hook)).toEqual(['a']);
    });

    it('loads a list that was first drawn under a cover', async () => {
        listRecipes.mockResolvedValue(answer('a'));
        const hook = mount({ covered: true });
        await flush();

        expect(returnTo(hook)).toEqual(['a']);
    });

    it('reads under the cover while the library is empty, so the first recipe is there on the return', async () => {
        const reads = listRecipes.mockResolvedValue(answer());
        const hook = mount({ covered: false });
        await flush();
        hook.rerender({ covered: true });
        await flush();
        reads.mockResolvedValue(answer('first'));
        await save();
        await flush();
        holdReads();

        expect(returnTo(hook)).toEqual(['first']);
    });

    it('does not show a recipe that was deleted long after the list was covered', async () => {
        const hook = await coveredList();
        listRecipes.mockResolvedValue(answer('a', 'gone'));
        await save();
        returnTo(hook);
        await flush();
        hook.rerender({ covered: true });
        // No read may answer from here, so a list that was dropped cannot quietly come back with the server's rows.
        holdReads();
        await flush(TEN_MINUTES);

        act(() => {
            applyRecipeDeleted(queryClient, 'gone');
        });

        expect(returnTo(hook)).toEqual(['a']);
    });

    it('does not bring a deleted recipe back through the previous order', async () => {
        listRecipes.mockResolvedValue(answer('a', 'gone'));
        const hook = mount({ covered: false });
        await flush();
        holdReads();
        hook.rerender({ covered: false, sortBy: 'title' });
        await flush();

        act(() => {
            applyRecipeDeleted(queryClient, 'gone');
        });
        await flush();
        hook.rerender({ covered: false, sortBy: 'title' });

        expect(drawn.at(-1)).toEqual(['a']);
    });
});
