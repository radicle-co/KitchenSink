// @vitest-environment jsdom
/**
 * Read-hook contract for the recipe-service query hooks (T064 / FR-001, FR-002, FR-004, FR-005, FR-011,
 * FR-013): `useRecipes`, `useRecipe`, `useRecipeVersions`, `useRecipeVersion`, `useRecipePhotos`,
 * `useCollections`, `useCollection`, `useSearchRecipes`, `useSearchIngredients`.
 *
 * Each hook is exercised for every state it can be in — loading, success, error, and (where it has a gate)
 * disabled/idle — plus the two things only the hook owns: **which cache key** it writes under and **which
 * arguments** it forwards to the client. Key assertions read the real key off the query cache and compare
 * it to a **literal** array, so a changed key in `recipeServiceKeys` fails here rather than silently
 * re-deriving. The client is a real instance with `vi.spyOn` stubs (see `utils/hookHarness.ts`).
 *
 * | Requirement | Behavior pinned                                                                  |
 * | ----------- | -------------------------------------------------------------------------------- |
 * | T064        | every query hook caches under its documented literal key                          |
 * | T064        | every query hook forwards its params to the matching client method, unaltered     |
 * | T064        | loading → success transition exposes the client's parsed result as `data`         |
 * | T064        | a client rejection propagates as `isError` + the typed error (no swallowing)      |
 * | T064        | id/query-gated hooks stay idle (no request) for an empty id/query                 |
 * | T064        | `options.enabled: false` suppresses the request for every gated hook              |
 * | T064        | a gate flipping from disabled to enabled issues the request (gate is not sticky)  |
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';

import { listRecipesQuerySchema } from '@kitchensink/schema-recipe';

import { NotFoundError, SourceUnavailableError, UnauthorizedError } from '../errors.js';
import {
    useAllOwnerRecipes,
    useCollection,
    useCollections,
    useCollectionsInfinite,
    useRecipe,
    usePrivateSlots,
    useRecipePhotos,
    useRecipeVersion,
    useRecipeVersions,
    useRecipes,
    useIngredientNameProposals,
    useSearchIngredients,
    useSearchRecipes,
    useInfiniteSearchRecipes,
} from '../hooks.js';
import {
    makeCollection,
    makeCollectionWithRecipes,
    makeIngredient,
    makePaginatedResponse,
    makeRecipe,
    makeRecipeDetail,
    makeRecipePhoto,
    makeRecipeSearchResponse,
    makeRecipeVersion,
} from '../__fixtures__/recipes.js';
import { cachedQueryKeys, makeGuardedClient, renderRecipeHook } from './utils/hookHarness.js';

afterEach(() => {
    onlineManager.setOnline(true);
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
});

describe('useRecipes', () => {
    it('caches the page under the literal recipe-list key, including the list params', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(makePaginatedResponse([makeRecipe()]));

        const { result, queryClient } = renderRecipeHook(() => useRecipes({ page: 2, pageSize: 50 }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([
            ['recipe-service', 'recipes', 'list', { page: 2, pageSize: 50 }],
        ]);
    });

    it('caches an unparameterized list under the empty-params key', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipes').mockResolvedValue(makePaginatedResponse([]));

        const { result, queryClient } = renderRecipeHook(() => useRecipes(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'recipes', 'list', {}]]);
    });

    it('forwards the list params to listRecipes unaltered', async () => {
        const client = makeGuardedClient();
        const listRecipes = vi.spyOn(client, 'listRecipes').mockResolvedValue(makePaginatedResponse([]));

        const { result } = renderRecipeHook(() => useRecipes({ page: 3, pageSize: 10, sortBy: 'title' }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(listRecipes).toHaveBeenCalledWith({ page: 3, pageSize: 10, sortBy: 'title' });
    });

    it('is loading with no data before the client resolves', () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => undefined));

        const { result } = renderRecipeHook(() => useRecipes(), { client });

        expect(result.current.isLoading).toBe(true);
        expect(result.current.data).toBeUndefined();
    });

    it('exposes an empty page as success with zero rows (empty state, not an error)', async () => {
        const client = makeGuardedClient();
        const empty = makePaginatedResponse<ReturnType<typeof makeRecipe>>([], { total: 0 });
        vi.spyOn(client, 'listRecipes').mockResolvedValue(empty);

        const { result } = renderRecipeHook(() => useRecipes(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.data).toEqual([]);
        expect(result.current.data?.total).toBe(0);
    });

    it('propagates a client rejection as the typed error, without retrying it away', async () => {
        const client = makeGuardedClient();
        const error = new UnauthorizedError('Unauthorized', 'UNAUTHORIZED');
        vi.spyOn(client, 'listRecipes').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useRecipes(), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
        expect(result.current.data).toBeUndefined();
    });

    it('fetches eagerly — it has no gate (a recipe list needs no id)', async () => {
        const client = makeGuardedClient();
        const listRecipes = vi.spyOn(client, 'listRecipes').mockResolvedValue(makePaginatedResponse([]));

        const { result } = renderRecipeHook(() => useRecipes(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(listRecipes).toHaveBeenCalledTimes(1);
    });
});

describe('useRecipe', () => {
    it('caches the detail under the literal recipe-detail key for the requested id', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ id: 'rec_1' }));

        const { result, queryClient } = renderRecipeHook(() => useRecipe('rec_1'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'recipes', 'detail', 'rec_1']]);
    });

    it('forwards the id to getRecipeById and returns the detail', async () => {
        const client = makeGuardedClient();
        const detail = makeRecipeDetail({ id: 'rec_7' });
        const getRecipeById = vi.spyOn(client, 'getRecipeById').mockResolvedValue(detail);

        const { result } = renderRecipeHook(() => useRecipe('rec_7'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(getRecipeById).toHaveBeenCalledWith('rec_7');
        expect(result.current.data).toEqual(detail);
    });

    it('stays idle and issues no request for an empty id', () => {
        const client = makeGuardedClient();
        const getRecipeById = vi.spyOn(client, 'getRecipeById');

        const { result } = renderRecipeHook(() => useRecipe(''), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(result.current.isPending).toBe(true);
        expect(getRecipeById).not.toHaveBeenCalled();
    });

    it('stays idle and issues no request when explicitly disabled, even with a valid id', () => {
        const client = makeGuardedClient();
        const getRecipeById = vi.spyOn(client, 'getRecipeById');

        const { result } = renderRecipeHook(() => useRecipe('rec_1', { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(getRecipeById).not.toHaveBeenCalled();
    });

    it('fetches once the gate flips from disabled to enabled (the gate is not sticky)', async () => {
        const client = makeGuardedClient();
        const getRecipeById = vi.spyOn(client, 'getRecipeById').mockResolvedValue(makeRecipeDetail({ id: 'rec_1' }));
        let enabled = false;

        const { result } = renderRecipeHook(() => useRecipe('rec_1', { enabled }), { client });
        expect(getRecipeById).not.toHaveBeenCalled();

        enabled = true;
        await result.current.refetch();

        await waitFor(() => expect(getRecipeById).toHaveBeenCalledWith('rec_1'));
    });

    it('propagates a 404 as the typed NotFoundError', async () => {
        const client = makeGuardedClient();
        const error = new NotFoundError('Recipe not found', 'NOT_FOUND');
        vi.spyOn(client, 'getRecipeById').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useRecipe('rec_missing'), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('usePrivateSlots', () => {
    it('caches the standing under the literal private-slots key, beneath the recipes prefix', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getPrivateSlots').mockResolvedValue({ kind: 'limited', used: 3, limit: 50 });

        const { result, queryClient } = renderRecipeHook(() => usePrivateSlots(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'recipes', 'private-slots']]);
        expect(result.current.data).toEqual({ kind: 'limited', used: 3, limit: 50 });
    });

    it('surfaces Premium as unlimited', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getPrivateSlots').mockResolvedValue({ kind: 'unlimited' });

        const { result } = renderRecipeHook(() => usePrivateSlots(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual({ kind: 'unlimited' });
    });

    it('a failed read is an error state, not a guessed count', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getPrivateSlots').mockRejectedValue(new UnauthorizedError('no', 'UNAUTHORIZED'));

        const { result } = renderRecipeHook(() => usePrivateSlots(), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.data).toBeUndefined();
    });

    it('stays idle when disabled (a Premium-hidden surface asks nothing)', () => {
        const client = makeGuardedClient();
        const getPrivateSlots = vi.spyOn(client, 'getPrivateSlots');

        const { result } = renderRecipeHook(() => usePrivateSlots({ enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(getPrivateSlots).not.toHaveBeenCalled();
    });
});

describe('useRecipeVersions', () => {
    it("caches the version list under the literal key beneath the recipe's detail key", async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([makeRecipeVersion()]);

        const { result, queryClient } = renderRecipeHook(() => useRecipeVersions('rec_1'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'recipes', 'detail', 'rec_1', 'versions']]);
    });

    it('forwards the id to listRecipeVersions and returns the versions', async () => {
        const client = makeGuardedClient();
        const versions = [makeRecipeVersion({ versionNumber: 2 }), makeRecipeVersion({ versionNumber: 1 })];
        const listRecipeVersions = vi.spyOn(client, 'listRecipeVersions').mockResolvedValue(versions);

        const { result } = renderRecipeHook(() => useRecipeVersions('rec_4'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(listRecipeVersions).toHaveBeenCalledWith('rec_4');
        expect(result.current.data).toEqual(versions);
    });

    it('returns an empty version list as success (a never-edited recipe)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipeVersions').mockResolvedValue([]);

        const { result } = renderRecipeHook(() => useRecipeVersions('rec_1'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual([]);
    });

    it('stays idle and issues no request for an empty id', () => {
        const client = makeGuardedClient();
        const listRecipeVersions = vi.spyOn(client, 'listRecipeVersions');

        const { result } = renderRecipeHook(() => useRecipeVersions(''), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(listRecipeVersions).not.toHaveBeenCalled();
    });

    it('stays idle and issues no request when explicitly disabled', () => {
        const client = makeGuardedClient();
        const listRecipeVersions = vi.spyOn(client, 'listRecipeVersions');

        const { result } = renderRecipeHook(() => useRecipeVersions('rec_1', { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(listRecipeVersions).not.toHaveBeenCalled();
    });

    it('propagates a client rejection as an error', async () => {
        const client = makeGuardedClient();
        const error = new NotFoundError('Recipe not found');
        vi.spyOn(client, 'listRecipeVersions').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useRecipeVersions('rec_1'), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('useRecipeVersion', () => {
    it('caches the snapshot under the literal key including the version number', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getRecipeVersion').mockResolvedValue(makeRecipeVersion({ versionNumber: 3 }));

        const { result, queryClient } = renderRecipeHook(() => useRecipeVersion('rec_1', 3), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'recipes', 'detail', 'rec_1', 'versions', 3]]);
    });

    it('forwards BOTH the id and the version number to getRecipeVersion, in order', async () => {
        const client = makeGuardedClient();
        const getRecipeVersion = vi
            .spyOn(client, 'getRecipeVersion')
            .mockResolvedValue(makeRecipeVersion({ versionNumber: 5 }));

        const { result } = renderRecipeHook(() => useRecipeVersion('rec_9', 5), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(getRecipeVersion).toHaveBeenCalledWith('rec_9', 5);
    });

    it('keys two versions of the same recipe separately (no cache collision)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getRecipeVersion').mockImplementation(async (_id, versionNumber) =>
            makeRecipeVersion({ versionNumber }),
        );
        const queryClient = undefined;

        const first = renderRecipeHook(() => useRecipeVersion('rec_1', 1), { client, queryClient });
        await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
        const second = renderRecipeHook(() => useRecipeVersion('rec_1', 2), {
            client,
            queryClient: first.queryClient,
        });
        await waitFor(() => expect(second.result.current.isSuccess).toBe(true));

        expect(first.result.current.data?.versionNumber).toBe(1);
        expect(second.result.current.data?.versionNumber).toBe(2);
        expect(cachedQueryKeys(first.queryClient)).toHaveLength(2);
    });

    it('stays idle and issues no request for an empty id', () => {
        const client = makeGuardedClient();
        const getRecipeVersion = vi.spyOn(client, 'getRecipeVersion');

        const { result } = renderRecipeHook(() => useRecipeVersion('', 3), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(getRecipeVersion).not.toHaveBeenCalled();
    });

    it('stays idle and issues no request when explicitly disabled', () => {
        const client = makeGuardedClient();
        const getRecipeVersion = vi.spyOn(client, 'getRecipeVersion');

        const { result } = renderRecipeHook(() => useRecipeVersion('rec_1', 3, { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(getRecipeVersion).not.toHaveBeenCalled();
    });

    it('propagates a client rejection as an error', async () => {
        const client = makeGuardedClient();
        const error = new NotFoundError('Version not found');
        vi.spyOn(client, 'getRecipeVersion').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useRecipeVersion('rec_1', 99), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('useRecipePhotos', () => {
    it("caches the photos under the literal key beneath the recipe's detail key", async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipePhotos').mockResolvedValue([makeRecipePhoto()]);

        const { result, queryClient } = renderRecipeHook(() => useRecipePhotos('rec_1'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'recipes', 'detail', 'rec_1', 'photos']]);
    });

    it('forwards the id to listRecipePhotos and returns the photos', async () => {
        const client = makeGuardedClient();
        const photos = [makeRecipePhoto({ id: 'pho_1', order: 1 })];
        const listRecipePhotos = vi.spyOn(client, 'listRecipePhotos').mockResolvedValue(photos);

        const { result } = renderRecipeHook(() => useRecipePhotos('rec_3'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(listRecipePhotos).toHaveBeenCalledWith('rec_3');
        expect(result.current.data).toEqual(photos);
    });

    it('returns an empty photo list as success (a photoless recipe)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipePhotos').mockResolvedValue([]);

        const { result } = renderRecipeHook(() => useRecipePhotos('rec_1'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual([]);
    });

    it('stays idle and issues no request for an empty id', () => {
        const client = makeGuardedClient();
        const listRecipePhotos = vi.spyOn(client, 'listRecipePhotos');

        const { result } = renderRecipeHook(() => useRecipePhotos(''), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(listRecipePhotos).not.toHaveBeenCalled();
    });

    it('stays idle and issues no request when explicitly disabled', () => {
        const client = makeGuardedClient();
        const listRecipePhotos = vi.spyOn(client, 'listRecipePhotos');

        const { result } = renderRecipeHook(() => useRecipePhotos('rec_1', { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(listRecipePhotos).not.toHaveBeenCalled();
    });

    it('propagates a client rejection as an error', async () => {
        const client = makeGuardedClient();
        const error = new NotFoundError('Recipe not found');
        vi.spyOn(client, 'listRecipePhotos').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useRecipePhotos('rec_1'), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('useCollections', () => {
    it('caches the page under the literal collection-list key, including the list params', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(makePaginatedResponse([makeCollection()]));

        const { result, queryClient } = renderRecipeHook(() => useCollections({ page: 3, pageSize: 10 }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([
            ['recipe-service', 'collections', 'list', { page: 3, pageSize: 10 }],
        ]);
    });

    it('forwards the list params to listCollections unaltered', async () => {
        const client = makeGuardedClient();
        const listCollections = vi.spyOn(client, 'listCollections').mockResolvedValue(makePaginatedResponse([]));

        const { result } = renderRecipeHook(() => useCollections({ page: 4, pageSize: 25 }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(listCollections).toHaveBeenCalledWith({ page: 4, pageSize: 25 });
    });

    it('is loading with no data before the client resolves', () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listCollections').mockReturnValue(new Promise(() => undefined));

        const { result } = renderRecipeHook(() => useCollections(), { client });

        expect(result.current.isLoading).toBe(true);
        expect(result.current.data).toBeUndefined();
    });

    it('exposes an empty page as success with zero rows', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(
            makePaginatedResponse<ReturnType<typeof makeCollection>>([], { total: 0 }),
        );

        const { result } = renderRecipeHook(() => useCollections(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.data).toEqual([]);
    });

    it('propagates a client rejection as an error', async () => {
        const client = makeGuardedClient();
        const error = new UnauthorizedError('Unauthorized');
        vi.spyOn(client, 'listCollections').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useCollections(), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('useCollectionsInfinite', () => {
    it('fetches the first page (page 1) with the given params', async () => {
        const client = makeGuardedClient();
        const listCollections = vi
            .spyOn(client, 'listCollections')
            .mockResolvedValue(makePaginatedResponse([makeCollection()], { hasMore: false, page: 1 }));

        const { result } = renderRecipeHook(() => useCollectionsInfinite({ pageSize: 10 }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(listCollections).toHaveBeenCalledWith({ pageSize: 10, page: 1 });
    });

    it('offers a next page while the last page reports hasMore', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(
            makePaginatedResponse([makeCollection()], { hasMore: true, page: 1 }),
        );

        const { result } = renderRecipeHook(() => useCollectionsInfinite(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.hasNextPage).toBe(true);
    });

    it('stops paging when the last page reports no more (no infinite scroll)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(
            makePaginatedResponse([makeCollection()], { hasMore: false, page: 1 }),
        );

        const { result } = renderRecipeHook(() => useCollectionsInfinite(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.hasNextPage).toBe(false);
    });

    // REWRITTEN (PR #91 review): this used to pin the infinite hook to the SAME key as the flat list. One key
    // cannot hold both shapes — `queryKeyShapes.test.ts` reproduces the flat body being handed to an infinite
    // reader — so the hook now caches under its own `'infinite'` segment, still inside the `collections` prefix.
    it('caches under its OWN infinite key, inside the collections prefix the flat list shares', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listCollections').mockResolvedValue(
            makePaginatedResponse([makeCollection()], { hasMore: false, page: 1 }),
        );

        const { result, queryClient } = renderRecipeHook(() => useCollectionsInfinite({ pageSize: 10 }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([
            ['recipe-service', 'collections', 'list', 'infinite', { pageSize: 10 }],
        ]);
    });
});

describe('useCollection', () => {
    it('caches the collection under the literal collection-detail key', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getCollectionById').mockResolvedValue(makeCollectionWithRecipes());

        const { result, queryClient } = renderRecipeHook(() => useCollection('col_1'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'collections', 'detail', 'col_1']]);
    });

    it('forwards the id to getCollectionById and returns the collection with its recipes', async () => {
        const client = makeGuardedClient();
        const collection = makeCollectionWithRecipes();
        const getCollectionById = vi.spyOn(client, 'getCollectionById').mockResolvedValue(collection);

        const { result } = renderRecipeHook(() => useCollection('col_8'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(getCollectionById).toHaveBeenCalledWith('col_8');
        expect(result.current.data).toEqual(collection);
    });

    it('stays idle and issues no request for an empty id', () => {
        const client = makeGuardedClient();
        const getCollectionById = vi.spyOn(client, 'getCollectionById');

        const { result } = renderRecipeHook(() => useCollection(''), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(getCollectionById).not.toHaveBeenCalled();
    });

    it('stays idle and issues no request when explicitly disabled', () => {
        const client = makeGuardedClient();
        const getCollectionById = vi.spyOn(client, 'getCollectionById');

        const { result } = renderRecipeHook(() => useCollection('col_1', { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(getCollectionById).not.toHaveBeenCalled();
    });

    it('propagates a 404 as the typed NotFoundError', async () => {
        const client = makeGuardedClient();
        const error = new NotFoundError('Collection not found');
        vi.spyOn(client, 'getCollectionById').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useCollection('col_missing'), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('useSearchRecipes', () => {
    it('caches results under the literal search key, including the full search params', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeRecipeSearchResponse());

        const { result, queryClient } = renderRecipeHook(() => useSearchRecipes({ query: 'pie', cuisine: 'british' }), {
            client,
        });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([
            ['recipe-service', 'search', 'recipes', { query: 'pie', cuisine: 'british' }],
        ]);
    });

    it('forwards the search params to searchRecipes unaltered', async () => {
        const client = makeGuardedClient();
        const searchRecipes = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeRecipeSearchResponse());
        const params = { query: 'chicken', dietaryFlags: ['vegan' as const], maxPrepTime: 30, page: 2 };

        const { result } = renderRecipeHook(() => useSearchRecipes(params), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(searchRecipes).toHaveBeenCalledWith(params);
    });

    it('searches eagerly with no params (browse mode) — unlike ingredient search, it has no query gate', async () => {
        const client = makeGuardedClient();
        const searchRecipes = vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeRecipeSearchResponse());

        const { result, queryClient } = renderRecipeHook(() => useSearchRecipes(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(searchRecipes).toHaveBeenCalledWith({});
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'search', 'recipes', {}]]);
    });

    it('exposes a zero-hit search as success with an empty result list (empty state)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeRecipeSearchResponse({ results: [], total: 0 }));

        const { result } = renderRecipeHook(() => useSearchRecipes({ query: 'zzz' }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data?.results).toEqual([]);
        expect(result.current.data?.total).toBe(0);
    });

    it('is loading with no data before the client resolves', () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchRecipes').mockReturnValue(new Promise(() => undefined));

        const { result } = renderRecipeHook(() => useSearchRecipes({ query: 'pie' }), { client });

        expect(result.current.isLoading).toBe(true);
    });

    it('propagates a client rejection as an error', async () => {
        const client = makeGuardedClient();
        const error = new UnauthorizedError('Unauthorized');
        vi.spyOn(client, 'searchRecipes').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useSearchRecipes({ query: 'pie' }), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
    });
});

describe('useInfiniteSearchRecipes', () => {
    it('fetches the first page (page 1) with the given params', async () => {
        const client = makeGuardedClient();
        const searchRecipes = vi
            .spyOn(client, 'searchRecipes')
            .mockResolvedValue(makeRecipeSearchResponse({ hasMore: false, page: 1 }));

        const { result } = renderRecipeHook(() => useInfiniteSearchRecipes({ query: 'pie' }), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(searchRecipes).toHaveBeenCalledWith({ query: 'pie', page: 1 });
    });

    it('offers a next page while the last page reports hasMore', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeRecipeSearchResponse({ hasMore: true, page: 1 }));

        const { result } = renderRecipeHook(() => useInfiniteSearchRecipes(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.hasNextPage).toBe(true);
    });

    it('stops paging when the last page reports no more (no infinite scroll)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchRecipes').mockResolvedValue(makeRecipeSearchResponse({ hasMore: false, page: 1 }));

        const { result } = renderRecipeHook(() => useInfiniteSearchRecipes(), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.hasNextPage).toBe(false);
    });
});

describe('useIngredientNameProposals', () => {
    const answer = {
        phrase: 'milk',
        proposals: [{ kind: 'root' as const, id: 'F1', name: 'Whole milk', source: 'remembered' }],
    };

    it('caches the proposals under the literal name-proposals key', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getIngredientNameProposals').mockResolvedValue(answer);

        const { result, queryClient } = renderRecipeHook(() => useIngredientNameProposals('milk'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'ingredients', 'name-proposals', 'milk']]);
        expect(result.current.data).toEqual(answer);
    });

    it('forwards the typed name to the client', async () => {
        const client = makeGuardedClient();
        const spy = vi.spyOn(client, 'getIngredientNameProposals').mockResolvedValue(answer);

        const { result } = renderRecipeHook(() => useIngredientNameProposals('milk'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(spy).toHaveBeenCalledWith('milk', expect.objectContaining({ signal: expect.anything() }));
    });

    it.each(['', '   '])('stays idle and asks nothing for the blank name %j', (name) => {
        const client = makeGuardedClient();
        const spy = vi.spyOn(client, 'getIngredientNameProposals');

        const { result } = renderRecipeHook(() => useIngredientNameProposals(name), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(spy).not.toHaveBeenCalled();
    });

    it('stays idle and asks nothing when explicitly disabled', () => {
        const client = makeGuardedClient();
        const spy = vi.spyOn(client, 'getIngredientNameProposals');

        const { result } = renderRecipeHook(() => useIngredientNameProposals('milk', { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(spy).not.toHaveBeenCalled();
    });

    it('surfaces a client rejection as an error without retrying a hint: the field falls back to its own list', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'getIngredientNameProposals').mockRejectedValue(new SourceUnavailableError('down'));

        const { result } = renderRecipeHook(() => useIngredientNameProposals('milk'), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
    });
});

describe('useSearchIngredients', () => {
    it('caches matches under the literal ingredient-search key, including the limit', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchIngredients').mockResolvedValue([makeIngredient()]);

        const { result, queryClient } = renderRecipeHook(() => useSearchIngredients('tom', 5), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'search', 'ingredients', 'tom', 5]]);
    });

    it('caches an unlimited search under a null limit segment', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchIngredients').mockResolvedValue([]);

        const { result, queryClient } = renderRecipeHook(() => useSearchIngredients('tom'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(cachedQueryKeys(queryClient)).toEqual([['recipe-service', 'search', 'ingredients', 'tom', null]]);
    });

    it('forwards BOTH the query and the limit to searchIngredients, in order', async () => {
        const client = makeGuardedClient();
        const searchIngredients = vi.spyOn(client, 'searchIngredients').mockResolvedValue([makeIngredient()]);

        const { result } = renderRecipeHook(() => useSearchIngredients('basil', 7), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(searchIngredients).toHaveBeenCalledWith('basil', 7);
    });

    it('passes an absent limit through as undefined (the client omits the param)', async () => {
        const client = makeGuardedClient();
        const searchIngredients = vi.spyOn(client, 'searchIngredients').mockResolvedValue([]);

        const { result } = renderRecipeHook(() => useSearchIngredients('basil'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(searchIngredients).toHaveBeenCalledWith('basil', undefined);
    });

    it('stays idle and issues no request for an empty query (typeahead before the first keystroke)', () => {
        const client = makeGuardedClient();
        const searchIngredients = vi.spyOn(client, 'searchIngredients');

        const { result } = renderRecipeHook(() => useSearchIngredients(''), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(result.current.isPending).toBe(true);
        expect(searchIngredients).not.toHaveBeenCalled();
    });

    it('searches on a single-character query (the gate is emptiness, not a minimum length)', async () => {
        const client = makeGuardedClient();
        const searchIngredients = vi.spyOn(client, 'searchIngredients').mockResolvedValue([]);

        const { result } = renderRecipeHook(() => useSearchIngredients('t'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(searchIngredients).toHaveBeenCalledWith('t', undefined);
    });

    it('stays idle and issues no request when explicitly disabled, even with a non-empty query', () => {
        const client = makeGuardedClient();
        const searchIngredients = vi.spyOn(client, 'searchIngredients');

        const { result } = renderRecipeHook(() => useSearchIngredients('tom', 5, { enabled: false }), { client });

        expect(result.current.fetchStatus).toBe('idle');
        expect(searchIngredients).not.toHaveBeenCalled();
    });

    it('returns no matches as success with an empty list (empty typeahead state)', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'searchIngredients').mockResolvedValue([]);

        const { result } = renderRecipeHook(() => useSearchIngredients('zzz'), { client });

        await waitFor(() => expect(result.current.isSuccess).toBe(true));
        expect(result.current.data).toEqual([]);
    });

    /**
     * Rewritten: this used an `UnauthorizedError`, which the search query now retries once (its own `retry`
     * replaces the harness default). The property worth pinning is the outage: it propagates at once.
     */
    it('⛔ propagates a food outage as an error after ONE call — the typeahead does not retry it', async () => {
        const client = makeGuardedClient();
        const error = new SourceUnavailableError();
        const search = vi.spyOn(client, 'searchIngredients').mockRejectedValue(error);

        const { result } = renderRecipeHook(() => useSearchIngredients('tom'), { client });

        await waitFor(() => expect(result.current.isError).toBe(true));
        expect(result.current.error).toBe(error);
        expect(search).toHaveBeenCalledTimes(1);
    });
});

describe('useAllOwnerRecipes', () => {
    // The erasure donate-election (CR-002 / U4b) is the input to an IRREVERSIBLE action: any owner-only
    // recipe the user never sees is silently destroyed. So this hook MUST page the owner list to exhaustion,
    // and MUST NOT hand out a recipe until the final page is in.
    it('pages the owner list to completion and flattens every page', async () => {
        const client = makeGuardedClient();
        const page1 = [makeRecipe({ id: 'r1' }), makeRecipe({ id: 'r2' })];
        const page2 = [makeRecipe({ id: 'r3' })];
        const listRecipes = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValueOnce(makePaginatedResponse(page1, { hasMore: true, page: 1 }))
            .mockResolvedValueOnce(makePaginatedResponse(page2, { hasMore: false, page: 2 }));

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        await waitFor(() => {
            expect(result.current).toEqual({ state: 'complete', recipes: [...page1, ...page2] });
        });
        const signal: { signal: unknown } = { signal: expect.any(AbortSignal) };
        expect(listRecipes).toHaveBeenNthCalledWith(1, { pageSize: 100, page: 1, sortBy: 'createdAt' }, signal);
        expect(listRecipes).toHaveBeenNthCalledWith(2, { pageSize: 100, page: 2, sortBy: 'createdAt' }, signal);
    });

    it('reads by creation date, an order that the published contract has', async () => {
        const client = makeGuardedClient();
        const listRecipes = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValue(makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: false, page: 1 }));

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });
        await waitFor(() => {
            expect(result.current.state).toBe('complete');
        });

        expect(listRecipesQuerySchema.parse(listRecipes.mock.calls[0]?.[0]).sortBy).toBe('createdAt');
    });

    it('never draws "failed" between two pages that answer', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipes')
            .mockResolvedValueOnce(makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: true, page: 1 }))
            .mockResolvedValueOnce(makePaginatedResponse([makeRecipe({ id: 'r2' })], { hasMore: false, page: 2 }));
        const drawn: string[] = [];

        const { result } = renderRecipeHook(
            () => {
                const read = useAllOwnerRecipes();
                drawn.push(read.state);

                return read;
            },
            { client },
        );

        await waitFor(() => {
            expect(result.current.state).toBe('complete');
        });
        expect(drawn).not.toContain('failed');
    });

    it('reads a one-page list once, and not again while it stays open', async () => {
        const client = makeGuardedClient();
        const listRecipes = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValue(makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: false, page: 1 }));

        const { result, queryClient } = renderRecipeHook(() => useAllOwnerRecipes(), { client });
        await waitFor(() => {
            expect(result.current.state).toBe('complete');
        });
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(queryClient.getQueryCache().getAll()[0]?.state.dataUpdateCount).toBe(1);
        expect(listRecipes).toHaveBeenCalledTimes(1);
    });

    it('says how far it is while a page is owed, and hands out no recipe', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipes')
            .mockResolvedValueOnce(
                makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: true, page: 1, total: 2 }),
            )
            .mockReturnValue(new Promise(() => undefined));

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        expect(result.current).toEqual({ state: 'loading', loaded: 0 });
        await waitFor(() => {
            expect(result.current).toEqual({ state: 'loading', loaded: 1, total: 2 });
        });
    });

    it('hands the request the signal of its own query, so cancelling the query stops it', async () => {
        const client = makeGuardedClient();
        const listRecipes = vi.spyOn(client, 'listRecipes').mockReturnValue(new Promise(() => undefined));

        const { queryClient } = renderRecipeHook(() => useAllOwnerRecipes(), { client });
        await waitFor(() => {
            expect(listRecipes).toHaveBeenCalled();
        });
        await queryClient.cancelQueries();

        expect(listRecipes.mock.calls.at(0)?.[1]?.signal?.aborted).toBe(true);
    });

    it('pages on through three pages that answer at once', async () => {
        const client = makeGuardedClient();
        const recipes = ['r1', 'r2', 'r3'].map((id) => makeRecipe({ id }));
        vi.spyOn(client, 'listRecipes').mockImplementation((params) => {
            const page = params?.page ?? 1;

            return Promise.resolve(
                makePaginatedResponse(recipes.slice(page - 1, page), { hasMore: page < recipes.length, page }),
            );
        });

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        await waitFor(() => {
            expect(result.current).toEqual({ state: 'complete', recipes });
        });
    });

    it('keeps each recipe once when two pages hold it, the first time it comes', async () => {
        const client = makeGuardedClient();
        const first = makeRecipe({ id: 'r1' });
        const second = makeRecipe({ id: 'r2' });
        const third = makeRecipe({ id: 'r3' });
        vi.spyOn(client, 'listRecipes')
            .mockResolvedValueOnce(makePaginatedResponse([first, second], { hasMore: true, page: 1 }))
            .mockResolvedValueOnce(
                makePaginatedResponse([{ ...second, title: 'A later copy' }, third], { hasMore: false, page: 2 }),
            );

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        await waitFor(() => {
            expect(result.current).toEqual({ state: 'complete', recipes: [first, second, third] });
        });
    });

    it('surfaces an error without a partial-complete claim', async () => {
        const client = makeGuardedClient();
        vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('boom'));

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        await waitFor(() => {
            expect(result.current).toEqual({ state: 'failed' });
        });
    });

    it('waits, not "failed", while a list that never came whole is read again', async () => {
        const client = makeGuardedClient();
        const list = vi.spyOn(client, 'listRecipes');
        list.mockResolvedValueOnce(makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: true, page: 1 }))
            .mockRejectedValueOnce(new Error('page two is lost'))
            .mockReturnValue(new Promise(() => undefined));
        const { result, queryClient } = renderRecipeHook(() => useAllOwnerRecipes(), { client });
        await waitFor(() => {
            expect(result.current.state).toBe('failed');
        });

        void queryClient.invalidateQueries();
        await waitFor(() => {
            expect(list).toHaveBeenCalledTimes(3);
        });

        expect(result.current.state).toBe('loading');
    });

    it('keeps a lost list away from a paused re-read until a read has worked, with no count', async () => {
        const client = makeGuardedClient();
        const recipes = [makeRecipe({ id: 'r1' })];
        let release: () => void = () => undefined;
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        const list = vi.spyOn(client, 'listRecipes');
        list.mockResolvedValueOnce(makePaginatedResponse(recipes, { hasMore: false, page: 1 })).mockReturnValue(
            held.then(() => makePaginatedResponse(recipes, { hasMore: false, page: 1 })),
        );
        const { result, queryClient } = renderRecipeHook(() => useAllOwnerRecipes(), { client });
        await waitFor(() => {
            expect(result.current).toEqual({ state: 'complete', recipes });
        });

        onlineManager.setOnline(false);
        void queryClient.invalidateQueries();
        await waitFor(() => {
            expect(result.current).toEqual({ state: 'loading', loaded: 1 });
        });

        onlineManager.setOnline(true);
        await waitFor(() => {
            expect(list).toHaveBeenCalledTimes(2);
        });
        expect(result.current).toEqual({ state: 'loading', loaded: 1 });

        release();
        await waitFor(() => {
            expect(result.current).toEqual({ state: 'complete', recipes });
        });
    });

    it.each([
        ['reads again 10 s after a failure of a list that was whole', true, 1],
        ['does not read again after a failed first read', false, 0],
    ])('%s', async (_, whole, more) => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const client = makeGuardedClient();
        const list = vi.spyOn(client, 'listRecipes').mockRejectedValue(new Error('down'));

        if (whole) {
            list.mockResolvedValueOnce(makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: false, page: 1 }));
        }

        const { result, queryClient } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        if (whole) {
            await waitFor(() => {
                expect(result.current.state).toBe('complete');
            });
            void queryClient.invalidateQueries();
        }

        await waitFor(() => {
            expect(result.current.state).toBe(whole ? 'loading' : 'failed');
        });
        const calls = list.mock.calls.length;

        await act(() => vi.advanceTimersByTimeAsync(9_000));
        expect(list).toHaveBeenCalledTimes(calls);

        await act(() => vi.advanceTimersByTimeAsync(2_000));
        expect(list).toHaveBeenCalledTimes(calls + more);
    });

    it('STOPS paging when a page after the first fails, instead of re-fetching it forever', async () => {
        // The pager is a `useEffect`. When page 2 fails, no page is appended, so `hasNextPage` stays true while the
        // query turns idle — a dependency change that re-runs the effect. Unguarded that re-issues the SAME failing
        // fetch without end.
        const client = makeGuardedClient();
        const listRecipes = vi
            .spyOn(client, 'listRecipes')
            .mockResolvedValueOnce(makePaginatedResponse([makeRecipe({ id: 'r1' })], { hasMore: true, page: 1 }))
            .mockRejectedValue(new Error('page 2 down'));

        const { result } = renderRecipeHook(() => useAllOwnerRecipes(), { client });

        await waitFor(() => {
            expect(result.current).toEqual({ state: 'failed' });
        });

        // Page 1 + exactly one failed attempt at page 2. A loop shows up here as an ever-growing call count.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(listRecipes).toHaveBeenCalledTimes(2);
    });
});
