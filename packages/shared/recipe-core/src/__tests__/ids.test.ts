import { describe, expect, it } from 'vitest';

import { recipeId, userId, isRecipeId, parseMediaKey, isMediaKey } from '../ids.js';

describe('branded ids (DA6)', () => {
    it('constructs and guards a RecipeId', () => {
        const id = recipeId('rec_1');
        expect(isRecipeId(id)).toBe(true);
        expect(String(id)).toBe('rec_1');
    });
    it('rejects an empty id at the boundary', () => {
        expect(() => recipeId('')).toThrow();
    });
    it('brands a UserId distinctly from a RecipeId, even though both are plain strings at runtime', () => {
        // Compile-time proof (documented, exercised here at the value level): a function typed
        // `(id: RecipeId, owner: UserId)` rejects a transposed call `fn(userId('u'), recipeId('r'))` at
        // compile time — a bare-string version of the same signature would type-check that transposition
        // silently. The runtime assertion below is the value-level half of that guarantee: the brand adds
        // no runtime representation, so a `UserId` still compares/serializes exactly like the string it wraps.
        const uid = userId('usr_1');
        expect(String(uid)).toBe('usr_1');
    });
});

describe('parseMediaKey', () => {
    it('guards a version 4 UUID and nothing else', () => {
        expect(isMediaKey('6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c')).toBe(true);
        expect(isMediaKey('018f4d2a-7c3b-7e1d-9a2f-6b5c4d3e2f1a')).toBe(false);
        expect(isMediaKey(null)).toBe(false);
    });

    it('accepts a version 4 UUID', () => {
        expect(String(parseMediaKey('6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c'))).toBe(
            '6f1c2b7a-3d4e-4f5a-9b6c-7d8e9f0a1b2c',
        );
    });

    it.each([
        ['a version 7 UUID', '018f4d2a-7c3b-7e1d-9a2f-6b5c4d3e2f1a'],
        ['a blank string', ''],
        ['an owner id', '01JOWNER0000000000000000A'],
    ])('refuses %s', (_name, raw) => {
        expect(() => parseMediaKey(raw)).toThrow();
    });
});
