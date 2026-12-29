/**
 * The pure classifier behind the floating create button (`docs/design/uiOverhaul/buildSpec.md` §3.4): which of four
 * library states the query cache is in. Each test is built so that breaking one branch of the classifier fails it.
 */
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { recipeServiceKeys } from '@kitchensink/recipe-service-client';
import { applyRecipeDeleted } from '@kitchensink/recipe-service-client/hooks';

import {
    createEntryYields,
    createEntryYieldsWhileLoading,
    libraryStateOf,
    libraryTotalOf,
    type ReadSnapshot,
} from '../libraryState.js';

const chunk = (total: number) => ({ pages: [{ total }] });
const page = (total: number) => ({ total });

const read = (over: Partial<ReadSnapshot> = {}): ReadSnapshot => ({
    data: undefined,
    dataUpdatedAt: 0,
    status: 'pending',
    fetchStatus: 'fetching',
    ...over,
});
const settled = (data: ReadSnapshot['data'], dataUpdatedAt = 1, over: Partial<ReadSnapshot> = {}): ReadSnapshot =>
    read({ data, dataUpdatedAt, status: 'success', fetchStatus: 'idle', ...over });

describe('libraryStateOf', () => {
    it('populated: a settled read with recipes (chunked or one page)', () => {
        expect(libraryStateOf([settled(chunk(3))], undefined)).toBe('populated');
        expect(libraryStateOf([settled(page(2))], undefined)).toBe('populated');
    });

    it('empty: a settled read of nothing (chunked or one page)', () => {
        expect(libraryStateOf([settled(chunk(0))], undefined)).toBe('empty');
        expect(libraryStateOf([settled(page(0))], undefined)).toBe('empty');
    });

    it('loading: nothing settled and the own read is fetching, or has no entry yet', () => {
        expect(libraryStateOf([], read())).toBe('loading');
        expect(libraryStateOf([], undefined)).toBe('loading');
        expect(libraryStateOf([read()], read())).toBe('loading');
    });

    it('unreachable: nothing settled and the own read is paused (offline)', () => {
        expect(libraryStateOf([], read({ fetchStatus: 'paused' }))).toBe('unreachable');
    });

    it('unreachable: nothing settled and the own read errored, even while it retries', () => {
        expect(libraryStateOf([], read({ status: 'error', fetchStatus: 'idle' }))).toBe('unreachable');
        expect(libraryStateOf([], read({ status: 'error', fetchStatus: 'fetching' }))).toBe('unreachable');
    });

    it('warm: cached data wins over a refetch that is in flight, paused or failed', () => {
        expect(libraryStateOf([settled(chunk(2), 1, { fetchStatus: 'fetching' })], undefined)).toBe('populated');
        expect(libraryStateOf([settled(chunk(2), 1, { fetchStatus: 'paused' })], undefined)).toBe('populated');
        expect(libraryStateOf([settled(chunk(0), 1, { status: 'error' })], undefined)).toBe('empty');
    });

    it('is family-wide: another sort`s settled read judges while the own key is still fetching', () => {
        expect(libraryStateOf([settled(chunk(4)), read()], read())).toBe('populated');
        expect(libraryStateOf([settled(chunk(0))], read())).toBe('empty');
    });

    it('takes the LATEST settled read of the family', () => {
        expect(libraryStateOf([settled(chunk(0), 10), settled(page(5), 20)], undefined)).toBe('populated');
        expect(libraryStateOf([settled(chunk(5), 10), settled(page(0), 20)], undefined)).toBe('empty');
    });

    it('on a tie of time, prefers populated (a button that stays is the safe error)', () => {
        expect(libraryStateOf([settled(chunk(0), 10), settled(page(5), 10)], undefined)).toBe('populated');
        expect(libraryStateOf([settled(page(5), 10), settled(chunk(0), 10)], undefined)).toBe('populated');
    });

    it('an own read that settled is used when the family holds no settled read', () => {
        expect(libraryStateOf([], settled(chunk(0)))).toBe('empty');
        expect(libraryStateOf([], settled(chunk(1)))).toBe('populated');
    });
});

describe('createEntryYields', () => {
    it.each([
        ['loading', true],
        ['empty', true],
        ['populated', false],
        ['unreachable', false],
    ] as const)('%s -> %s', (state, expected) => {
        expect(createEntryYields(state)).toBe(expected);
    });
});

// Designer ruling (2026-11-03): Collections floats "New collection" in its first run too, the same as "New recipe", so it
// gives way only while the first fetch is in flight (it must not mount and then vanish) and never once the list has settled.
describe('createEntryYieldsWhileLoading', () => {
    it.each([
        ['loading', true],
        ['empty', false],
        ['populated', false],
        ['unreachable', false],
    ] as const)('%s -> %s', (state, expected) => {
        expect(createEntryYieldsWhileLoading(state)).toBe(expected);
    });
});

// The Collections frame draws its pinned search from six collections, and it sits outside the read's boundary, so it reads the
// total from the cache, the same latest-settled-read rule as the state.
describe('libraryTotalOf', () => {
    it('is the total of the settled read (chunked or one page)', () => {
        expect(libraryTotalOf([settled(chunk(7))], undefined)).toBe(7);
        expect(libraryTotalOf([settled(page(2))], undefined)).toBe(2);
    });

    it('takes the LATEST settled read of the family, and the larger total on a tie', () => {
        expect(libraryTotalOf([settled(chunk(3), 1), settled(chunk(9), 5)], undefined)).toBe(9);
        expect(libraryTotalOf([settled(chunk(9), 1), settled(chunk(3), 5)], undefined)).toBe(3);
        expect(libraryTotalOf([settled(chunk(3), 4), settled(chunk(8), 4)], undefined)).toBe(8);
    });

    it('is 0 while nothing has settled: loading, offline and failed alike', () => {
        expect(libraryTotalOf([], read())).toBe(0);
        expect(libraryTotalOf([], undefined)).toBe(0);
        expect(libraryTotalOf([], read({ status: 'error', fetchStatus: 'idle' }))).toBe(0);
    });
});

// Taking a deleted recipe out of a stored list is not a new answer from the server, so it must not make that list the
// "latest settled" one: an old library read brought to nothing would outvote Home's newer read and hide the create button.
describe('libraryStateOf after a delete (#710)', () => {
    it('keeps a newer read that still holds recipes as the verdict when an older one is emptied', () => {
        const queryClient = new QueryClient();
        const libraryKey = recipeServiceKeys.recipeLibrary({ sortBy: 'updatedAt' });
        const recentKey = recipeServiceKeys.recipeList({ pageSize: 8 });
        queryClient.setQueryData(libraryKey, { pages: [{ data: [{ id: 'gone' }], total: 1 }] }, { updatedAt: 1000 });
        queryClient.setQueryData(recentKey, { data: [{ id: 'other' }], total: 1 }, { updatedAt: 2000 });

        applyRecipeDeleted(queryClient, 'gone');

        const snapshots = [libraryKey, recentKey].map((queryKey) => {
            const state = queryClient.getQueryState(queryKey);

            return read({
                data: state?.data as ReadSnapshot['data'],
                dataUpdatedAt: state?.dataUpdatedAt ?? 0,
                status: 'success',
                fetchStatus: 'idle',
            });
        });

        expect(libraryStateOf(snapshots, snapshots[0])).toBe('populated');
    });
});
