import { makeCooking } from '@commise/features-recipes/testing/session';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { stepDigestsOf } from '@kitchensink/cooking-core';
import { describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../../__fixtures__/makeCookingRecipe.js';
import type { CookingRecipe, CookingScreenRead } from '../../cookingViewProps.js';
import { homeCardOf } from '../homeCard.js';

const retry = vi.fn();
const recipe = makeCookingRecipe({
    steps: [
        { stepNumber: 1, instruction: 'Chop the leeks.' },
        { stepNumber: 2, instruction: '   ' },
        { stepNumber: 3, instruction: 'Simmer the soup.' },
    ],
});
const digests = stepDigestsOf(recipe.steps);
const entry = makeCooking({ step: { index: 4, digest: digests[1] ?? '' } });

const ready = (over: Partial<CookingRecipe> = {}, viewerIsOwner = false): CookingScreenRead => ({
    kind: 'ready',
    recipe: { ...recipe, ...over },
    viewerIsOwner,
});

const cardOf = (read: CookingScreenRead, parked = false, online = true) => homeCardOf({ entry, read, parked, online });

describe('homeCardOf (R2, R6, R6a, KTD5)', () => {
    it('shows the step the digest now names, out of the steps with text', () => {
        expect(cardOf(ready())).toEqual({ kind: 'full', stepNumber: 2, stepCount: 2, title: 'Soup' });
    });

    it('carries the recipe’s name, photo and cuisine on a full card', () => {
        const cover = { coverPhotoUrl: 'https://img/leek.jpg', cuisine: 'French' };
        const read = ready({ title: 'Leek soup' });

        expect(homeCardOf({ entry, read, cover, parked: false, online: true })).toMatchObject({
            title: 'Leek soup',
            photoUrl: 'https://img/leek.jpg',
            cuisine: 'French',
        });
    });

    it('is loading while a read is under way, online or not parked', () => {
        const pending: CookingScreenRead = { kind: 'pending', retry };

        expect(cardOf(pending)).toEqual({ kind: 'loading', stepNumber: 5 });
        expect(cardOf(pending, true, true)).toEqual({ kind: 'loading', stepNumber: 5 });
        expect(cardOf(pending, false, false)).toEqual({ kind: 'loading', stepNumber: 5 });
    });

    it('falls back when the read is parked offline, or failed', () => {
        expect(cardOf({ kind: 'pending', retry }, true, false)).toEqual({ kind: 'fallback', stepNumber: 5 });
        expect(cardOf({ kind: 'failed', offline: false, retry })).toEqual({ kind: 'fallback', stepNumber: 5 });
    });

    it.each([
        ['gone', { kind: 'gone' } satisfies CookingScreenRead],
        ['has no steps', ready({ steps: [] })],
        ['is another cook’s draft', ready({ status: RecipeStatus.DRAFT })],
    ])('is unavailable when the recipe %s', (_name, read) => {
        expect(cardOf(read)).toEqual({ kind: 'unavailable' });
    });

    it('stays a full card for the owner’s draft, even one with no steps yet', () => {
        expect(cardOf(ready({ status: RecipeStatus.DRAFT }, true))).toMatchObject({ kind: 'full' });
        expect(cardOf(ready({ status: RecipeStatus.DRAFT, steps: [] }, true))).toEqual({
            kind: 'full',
            stepNumber: 5,
            stepCount: undefined,
            title: 'Soup',
        });
    });
});
