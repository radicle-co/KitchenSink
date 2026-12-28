/**
 * Unit tests for the plan of an erasure's file sweep: which recipes the jobs of one cook removed, and which
 * prefixes hold their objects, in both key forms.
 */
import { describe, expect, it } from 'vitest';

import {
    cdnMediaPaths,
    erasedObjectPrefixes,
    isErasureMediaKeyError,
    removedRecipesOf,
    type ErasureRecord,
} from '../removedRecipeObjects.js';

const OWNER = '01JOWNER0000000000000000A';
const OWNER_KEY = '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c';
const RECIPE_KEY = '0a9b8c7d-6e5f-4a3b-8c2d-1e0f9a8b7c6d';
const VERSION_7 = '018f4d2a-7c3b-7e1d-9a2f-6b5c4d3e2f1a';

const job = (ids: string[] | null, keys: Record<string, unknown> | null): ErasureRecord => ({
    removedRecipeIds: ids,
    removedMediaKeys: keys,
});

const thrownBy = (run: () => unknown): unknown => {
    try {
        run();
    } catch (error) {
        return error;
    }

    throw new Error('nothing was thrown');
};

describe('removedRecipesOf', () => {
    it('gives each removed recipe once, with its key or none', () => {
        const jobs = [job(['a', 'b'], { a: RECIPE_KEY, b: null }), job(['a'], { a: RECIPE_KEY })];

        expect(removedRecipesOf(OWNER, jobs)).toEqual([
            { recipeId: 'a', mediaKey: RECIPE_KEY },
            { recipeId: 'b', mediaKey: null },
        ]);
    });

    it('reads a job with no map as a null entry for each of its ids', () => {
        expect(removedRecipesOf(OWNER, [job(['a'], null)])).toEqual([{ recipeId: 'a', mediaKey: null }]);
    });

    it.each([
        ['the key first', [job(['a'], { a: RECIPE_KEY }), job(['a'], { a: null })]],
        ['the null first', [job(['a'], { a: null }), job(['a'], { a: RECIPE_KEY })]],
        ['a job with no map', [job(['a'], null), job(['a'], { a: RECIPE_KEY })]],
    ])('takes a key over a null, %s', (_name, jobs) => {
        expect(removedRecipesOf(OWNER, jobs)).toEqual([{ recipeId: 'a', mediaKey: RECIPE_KEY }]);
    });

    it('finds an id that one job lacks in the map of another', () => {
        const jobs = [job(['a', 'b'], { a: null }), job(['b'], { b: RECIPE_KEY })];

        expect(removedRecipesOf(OWNER, jobs)).toEqual([
            { recipeId: 'a', mediaKey: null },
            { recipeId: 'b', mediaKey: RECIPE_KEY },
        ]);
    });

    it('refuses an id that no job has an entry for, naming the recipe and no key', () => {
        const error = thrownBy(() => removedRecipesOf(OWNER, [job(['a', 'b'], { a: RECIPE_KEY })]));

        expect(isErasureMediaKeyError(error)).toBe(true);
        expect(String(error)).toContain('recipe b');
        expect(String(error)).not.toContain(RECIPE_KEY);
        expect(String(error)).not.toContain(OWNER);
    });

    it.each([
        ['blank', ''],
        ['of version 7', VERSION_7],
        ['not a string', 5],
    ])('refuses a value that is %s, even beside a good one', (_name, value) => {
        const jobs = [job(['a'], { a: RECIPE_KEY }), job(['a'], { a: value })];
        const error = thrownBy(() => removedRecipesOf(OWNER, jobs));

        expect(isErasureMediaKeyError(error)).toBe(true);
        expect(String(error)).not.toContain(VERSION_7);
    });

    it('is empty when no job removed anything', () => {
        expect(removedRecipesOf(OWNER, [job(null, null), job([], {})])).toEqual([]);
    });
});

describe('erasedObjectPrefixes', () => {
    it('gives the owner-id prefix, and the media-key prefix for a recipe with a key', () => {
        const removed = removedRecipesOf(OWNER, [job(['a', 'b'], { a: RECIPE_KEY, b: null })]);

        expect(erasedObjectPrefixes(OWNER, OWNER_KEY, removed)).toEqual([
            { recipeId: 'a', form: 'old', prefix: `recipes/${OWNER}/a/` },
            { recipeId: 'a', form: 'new', prefix: `recipes/${OWNER_KEY}/${RECIPE_KEY}/` },
            { recipeId: 'b', form: 'old', prefix: `recipes/${OWNER}/b/` },
        ]);
    });

    it('needs no owner key when no removed recipe has a key', () => {
        const removed = removedRecipesOf(OWNER, [job(['a'], { a: null })]);

        expect(erasedObjectPrefixes(OWNER, null, removed)).toEqual([
            { recipeId: 'a', form: 'old', prefix: `recipes/${OWNER}/a/` },
        ]);
    });

    it('accepts a cook who removed nothing', () => {
        expect(erasedObjectPrefixes(OWNER, null, [])).toEqual([]);
    });

    it.each([
        ['there is no owner key', null],
        ['the owner key is of version 7', VERSION_7],
    ])('refuses a recipe with a key when %s', (_name, ownerKey) => {
        const removed = removedRecipesOf(OWNER, [job(['a'], { a: RECIPE_KEY })]);

        expect(isErasureMediaKeyError(thrownBy(() => erasedObjectPrefixes(OWNER, ownerKey, removed)))).toBe(true);
    });

    it.each([
        ['owner id', ' ', 'a'],
        ['recipe id', OWNER, ''],
    ])('refuses a blank %s, whose prefix would list too much', (_name, ownerId, recipeId) => {
        const run = (): unknown => erasedObjectPrefixes(ownerId, null, [{ recipeId, mediaKey: null }]);

        expect(isErasureMediaKeyError(thrownBy(run))).toBe(true);
    });
});

describe('cdnMediaPaths', () => {
    it('purges one path per form', () => {
        expect(cdnMediaPaths(OWNER, OWNER_KEY)).toEqual([`/recipes/${OWNER}/*`, `/recipes/${OWNER_KEY}/*`]);
    });

    it('leaves the media-key path out when the cook has no key', () => {
        expect(cdnMediaPaths(OWNER, null)).toEqual([`/recipes/${OWNER}/*`]);
    });

    it('refuses a key that is not a version 4 UUID', () => {
        expect(isErasureMediaKeyError(thrownBy(() => cdnMediaPaths(OWNER, VERSION_7)))).toBe(true);
    });
});
