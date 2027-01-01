/** The stack rule of a way into cooking mode: one cooking screen, and "Edit" returns to that recipe's editor. */
import { describe, expect, it } from 'vitest';

import { routesForCooking, routesToEditorOf } from '../../src/navigation/cookingStack.js';

const tabs = { key: 't', name: 'Tabs' };
const editor = (recipeId: string, key: string) => ({ key, name: 'RecipeEdit', params: { recipeId } });
const cooking = (recipeId: string, key: string) => ({ key, name: 'CookingMode', params: { recipeId } });
const food = { key: 'f', name: 'FoodDetail', params: { foodId: 'x' } };

describe('routesForCooking', () => {
    it('puts one cooking screen on top and keeps every other route with its key', () => {
        expect(routesForCooking([tabs, cooking('a', 'c1'), editor('a', 'e'), food], 'b')).toEqual([
            tabs,
            editor('a', 'e'),
            food,
            { name: 'CookingMode', params: { recipeId: 'b' } },
        ]);
    });

    it('replaces a cooking screen that is already on top', () => {
        expect(routesForCooking([tabs, cooking('a', 'c1')], 'a')).toEqual([
            tabs,
            { name: 'CookingMode', params: { recipeId: 'a' } },
        ]);
    });
});

describe('routesToEditorOf', () => {
    it("ends the stack at that recipe's editor, not at the nearest one", () => {
        const routes = [tabs, editor('a', 'ea'), editor('b', 'eb'), cooking('a', 'c')];

        expect(routesToEditorOf(routes, 'a')).toEqual([tabs, editor('a', 'ea')]);
    });

    it('gives nothing when no editor of that recipe is open', () => {
        expect(routesToEditorOf([tabs, editor('b', 'eb'), cooking('a', 'c')], 'a')).toBeUndefined();
    });
});
