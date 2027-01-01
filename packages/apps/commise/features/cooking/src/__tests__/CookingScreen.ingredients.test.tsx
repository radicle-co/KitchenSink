/**
 * The web cooking screen's ingredients wiring (T-015a): the top bar's Ingredients button, the scale note and the sheet
 * at one column, the column and no button at two. The cook marks and the serving scale are the real ones the recipe
 * page
 * reads, the copy is the real catalogue, and the band comes from a `matchMedia` that answers the real 50 em query.
 */
import { useServingScale } from '@commise/features-recipes/cook';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeKeptStore } from '../__fixtures__/makeKeptStore.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeRecipeIngredientView } from '../__fixtures__/makeRecipeIngredientView.js';
import { CookingScreen } from '../CookingScreen.js';
import type { CookingScreenRead } from '../cookingViewProps.js';

/**
 * The web cooking screen's ingredients wiring (T-015a): the header's Ingredients button, the scale note and the sheet
 * below the desktop edge, the column and no button at it. The cook marks and the serving scale are the real ones the
 * recipe page reads, the copy is the real catalogue, and the room comes from the window's size (1024 wide, and 62
 * times the text).
 */
/** Gives the window a width, and tells the page, as a resize does. */
const sizeWindow = (width: number): void => {
    vi.stubGlobal('innerWidth', width);
    window.dispatchEvent(new Event('resize'));
};

let counter = 0;

/** A recipe with two ingredient lines and two steps, under a fresh id (the serving scale is keyed by recipe id). */
async function open(options: { readonly width: number; readonly servings?: number; readonly lines?: number }) {
    counter += 1;
    const id = `rec_screen_${String(counter)}`;
    const lines = options.lines ?? 2;
    const read: CookingScreenRead = {
        kind: 'ready',
        viewerIsOwner: true,
        recipe: makeCookingRecipe({
            id,
            servings: 2,
            steps: [
                { stepNumber: 1, instruction: 'Mix the flour.' },
                { stepNumber: 2, instruction: 'Bake it.' },
            ],
            ingredients: ['flour', 'sugar']
                .slice(0, lines)
                .map((name) => makeRecipeIngredientView({ ingredientId: `ing_${name}`, name })),
        }),
    };

    sizeWindow(options.width);

    // One kept store for the press and the screen, as one app has.
    const { kept } = makeKeptStore();
    void kept.scope('user_test');
    const { Wrapper } = makeCookingWrapper(undefined, kept);

    if (options.servings !== undefined) {
        const servings = options.servings;

        renderHook(() => useServingScale(id, 2), { wrapper: Wrapper }).result.current.setServings(servings);
        await act(async () => {});
        await act(async () => {});
        await settle();
    }

    const rendered = render(
        <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />,
        {
            wrapper: Wrapper,
        },
    );
    await act(async () => {});
    await act(async () => {});
    await settle();

    return rendered;
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.sessionStorage.clear();
});

const column = () => screen.getByRole('complementary', { name: 'Ingredients' });

describe('CookingScreen ingredients: by the room', () => {
    it('draws the header button below the desktop edge, and the column waits hidden', async () => {
        await open({ width: 1023 });

        const button = within(screen.getByRole('banner')).getByRole('button', { name: 'Ingredients' });

        expect(button.closest('[class~="min-[1024px]:min-[62rem]:hidden"]')).not.toBeNull();
        expect(column().className.split(' ')).toContain('hidden');
        expect(column().className.split(' ')).toContain('min-[1024px]:min-[62rem]:flex');
    });

    it('draws the column beside the step and no button from the edge', async () => {
        await open({ width: 1024 });

        expect(within(column()).getByRole('checkbox', { name: /flour/u })).toBeTruthy();
        expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Ingredients' })).toBeNull();
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    });

    it('opens the sheet from the header and closes it on the same step', async () => {
        await open({ width: 390 });

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));
        expect(screen.getByRole('dialog')).toBeTruthy();
        expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: /flour/u })).toBeTruthy();

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Close ingredients' })));

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    });

    it('shows no scale note at the recipe servings', async () => {
        await open({ width: 390 });

        expect(screen.queryByRole('note')).toBeNull();
    });

    it('draws the scale note once the servings differ, with nothing to press', async () => {
        await open({ width: 390, servings: 4 });

        const note = screen.getByRole('note');

        expect(note.textContent).toContain('You’re making 4');
        expect(within(note).queryByRole('button')).toBeNull();
    });

    it('closes an open sheet when the window crosses the edge, and keeps it closed on the way back', async () => {
        await open({ width: 390 });
        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));
        expect(screen.getByRole('dialog')).toBeTruthy();

        act(() => {
            sizeWindow(1024);
        });
        act(() => {
            sizeWindow(390);
        });

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('draws nothing to open on a recipe with no ingredients', async () => {
        await open({ width: 390, lines: 0 });

        expect(screen.queryByRole('button', { name: 'Ingredients' })).toBeNull();
        expect(screen.queryByRole('complementary', { name: 'Ingredients' })).toBeNull();
    });

    // P60: no Clear ticks without its Undo, and the Undo's outlet is not on main yet.
    it('draws no Clear ticks after a line is ticked', async () => {
        await open({ width: 1024 });

        await settle(() => fireEvent.click(within(column()).getByRole('checkbox', { name: /flour/u })));

        expect(within(column()).getByRole('checkbox', { name: /flour/u }).getAttribute('aria-checked')).toBe('true');
        expect(screen.queryByRole('button', { name: 'Clear ticks' })).toBeNull();
    });
});
