// @vitest-environment jsdom
/**
 * The hooks of one import item: what is read, what a delete removes, that a delete is sent at the press or not at all,
 * and the public `applyPublicVersionSaved` that a caller runs when the answer of a saving command was lost.
 */
import { act, cleanup } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { applyPublicVersionSaved, useDeleteImport, useImportItem } from '../hooks.js';
import { recipeServiceKeys } from '../queries.js';
import { FIXTURE_IMPORT_UUID, makeImportView } from '../__fixtures__/publicVersion.js';
import { CACHE_PROBES, expectedProbes, invalidatedProbes, seedCacheProbes } from './utils/cacheProbes.js';
import { makeGuardedClient, makeTestQueryClient, renderRecipeHook } from './utils/hookHarness.js';

const READ = { item: makeImportView(2).items[0], allowance: makeImportView(2).allowance };

function render<TResult>(hook: () => TResult) {
    const client = makeGuardedClient();
    const queryClient = makeTestQueryClient();
    seedCacheProbes(queryClient);

    return { ...renderRecipeHook(hook, { client, queryClient }), client, queryClient };
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('useImportItem', () => {
    it('reads the item of that ordinal under its own key, and nothing for no import id', async () => {
        const client = makeGuardedClient();
        const get = vi.spyOn(client, 'getImportItem').mockResolvedValue(READ);
        const queryClient = makeTestQueryClient();

        const { result } = renderRecipeHook(
            () => ({ item: useImportItem(FIXTURE_IMPORT_UUID, 2), none: useImportItem('', 0) }),
            { client, queryClient },
        );
        await pass(10);

        expect(get.mock.calls).toEqual([[FIXTURE_IMPORT_UUID, 2]]);
        expect(result.current.item.data).toEqual(READ);
        expect(queryClient.getQueryData(recipeServiceKeys.importItem(FIXTURE_IMPORT_UUID, 2))).toEqual(READ);
    });
});

describe('useDeleteImport', () => {
    it('removes every read of that import and of no other', async () => {
        const { result, client, queryClient } = render(useDeleteImport);
        const remove = vi.spyOn(client, 'deleteImport').mockResolvedValue();

        await act(async () => {
            await result.current.mutateAsync('imp_a');
        });

        expect(remove.mock.calls).toEqual([['imp_a']]);
        expect(queryClient.getQueryData(CACHE_PROBES.importItem)).toBeUndefined();
        expect(queryClient.getQueryData(CACHE_PROBES.otherImportItem)).toBeDefined();
    });

    it('is tried at the press while offline, and never sent later', async () => {
        const { result, client } = render(useDeleteImport);
        const remove = vi.spyOn(client, 'deleteImport').mockRejectedValue(new Error('offline'));
        onlineManager.setOnline(false);

        act(() => {
            result.current.mutate('imp_a');
        });
        await pass(10);
        onlineManager.setOnline(true);
        await pass(60_000);

        expect(remove).toHaveBeenCalledTimes(1);
    });
});

describe('applyPublicVersionSaved', () => {
    it('reads the job, every import and every recipe read again', async () => {
        const queryClient = makeTestQueryClient();
        seedCacheProbes(queryClient);

        await applyPublicVersionSaved(queryClient, 'job_a');

        expect(invalidatedProbes(queryClient)).toEqual(
            expectedProbes([
                'importItem',
                'otherImportItem',
                'privateSlots',
                'publicVersionJob',
                'recipeA',
                'recipeAPhotos',
                'recipeAVersions',
                'recipeB',
                'recipeList',
                'recipeSearch',
            ]),
        );
    });
});
