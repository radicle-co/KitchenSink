import { describe, expect, it } from 'vitest';

import { RecipeStatus, RecipeVisibility, usesPremiumCapability } from '../../index.js';
import { makePublicRecipe, makeRecipe, PUBLIC_RECIPE_STATE } from '../fixtures.js';

describe('makeRecipe (T1 shared Object Mother)', () => {
    it('derives usesPremiumCapability from the recipe, never a hard-coded literal', () => {
        const priv = makeRecipe({ visibility: RecipeVisibility.PRIVATE });
        expect(priv.usesPremiumCapability).toBe(usesPremiumCapability(priv));
    });

    it('keeps averageRating absent exactly when ratingCount is 0 (no domain-illegal state)', () => {
        expect(makeRecipe({ ratingCount: 0 }).averageRating).toBeUndefined();
        expect(makeRecipe({ ratingCount: 3, averageRating: 4.5 }).averageRating).toBe(4.5);
    });
});

describe('makePublicRecipe (a card named by its title alone)', () => {
    it('is a published public recipe, whatever the default recipe is', () => {
        const recipe = makePublicRecipe();

        expect(recipe.status).toBe(RecipeStatus.PUBLISHED);
        expect(recipe.visibility).toBe(RecipeVisibility.PUBLIC);
        expect(PUBLIC_RECIPE_STATE).toEqual({ status: RecipeStatus.PUBLISHED, visibility: RecipeVisibility.PUBLIC });
    });

    it('lets an override win and keeps the derived fields honest', () => {
        const draft = makePublicRecipe({ status: RecipeStatus.DRAFT, title: 'Salt' });

        expect(draft.status).toBe(RecipeStatus.DRAFT);
        expect(draft.title).toBe('Salt');
        expect(draft.usesPremiumCapability).toBe(usesPremiumCapability(draft));
    });
});
