/**
 * The native cooking screen's ingredients wiring (T-015a): the header's Ingredients button, the scale note and the sheet
 * below the desktop edge, the column and no button at it. The cook marks, the serving scale and the copy are the real
 * ones; only the window is doubled, because the room is read from it: 1024 wide, and 62 times the text.
 * Every control is found by its accessible name, which is what a screen reader reads.
 */
import { useServingScale } from '@commise/features-recipes/cook';
import { render } from '@commise/ui/testing/tamagui';
import { cleanup, fireEvent, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeKeptStore } from '../__fixtures__/makeKeptStore.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.native.js';
import { makeRecipeIngredientView } from '../__fixtures__/makeRecipeIngredientView.js';
import { CookingScreen } from '../CookingScreen.native.js';
import type { CookingScreenRead } from '../cookingViewProps.js';

const viewport = vi.hoisted(() => ({ width: 390, height: 844, fontScale: 1 }));

vi.mock('react-native', async (importOriginal) => {
    const actual = await importOriginal<typeof import('react-native')>();

    return {
        ...actual,
        useWindowDimensions: () => ({
            ...actual.useWindowDimensions(),
            width: viewport.width,
            height: viewport.height,
            fontScale: viewport.fontScale,
        }),
        AccessibilityInfo: { ...actual.AccessibilityInfo, sendAccessibilityEvent: vi.fn() },
    };
});

let counter = 0;

/** A recipe with two ingredient lines and two steps, under a fresh id (the serving scale is keyed by recipe id). */
async function open(options: { readonly width: number; readonly servings?: number; readonly lines?: number }) {
    counter += 1;
    const id = `rec_native_screen_${String(counter)}`;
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

    viewport.width = options.width;

    // One kept store for the press and the screen, as one app has.
    const { kept } = makeKeptStore();
    void kept.scope('user_test');
    const { Wrapper } = makeCookingWrapper(undefined, kept);

    if (options.servings !== undefined) {
        renderHook(() => useServingScale(id, 2), { wrapper: Wrapper }).result.current.setServings(options.servings);
        await settle();
        await settle();
    }

    const rendered = render(
        <Wrapper>
            <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />
        </Wrapper>,
    );
    await settle();
    await settle();

    return rendered;
}

afterEach(() => {
    cleanup();
    Object.assign(viewport, { width: 390, fontScale: 1 });
    window.sessionStorage.clear();
});

const column = () => screen.queryByRole('complementary', { name: 'Ingredients' });

describe('CookingScreen (native) ingredients: one column', () => {
    it('offers Ingredients by its accessible name and draws no column', async () => {
        await open({ width: 390 });

        expect(screen.getByRole('button', { name: 'Ingredients' })).toBeTruthy();
        expect(column()).toBeNull();
    });

    it('opens the sheet from the header and closes it on the same step', async () => {
        await open({ width: 390 });

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));
        // The native sheet nests more than one dialog, so the open sheet is found by its one × close.
        expect(screen.getByRole('button', { name: 'Close ingredients' })).toBeTruthy();

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Close ingredients' })));

        expect(screen.queryByRole('button', { name: 'Close ingredients' })).toBeNull();
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    });

    it('shows the scale note once the servings differ, with nothing to press', async () => {
        await open({ width: 390, servings: 4 });

        const note = screen.getByRole('note');

        expect(note.textContent).toContain('You’re making 4');
        expect(within(note).queryByRole('button')).toBeNull();
    });

    it('shows no scale note at the recipe servings', async () => {
        await open({ width: 390 });

        expect(screen.queryByRole('note')).toBeNull();
    });

    it('offers nothing to open on a recipe with no ingredients', async () => {
        await open({ width: 390, lines: 0 });

        expect(screen.queryByRole('button', { name: 'Ingredients' })).toBeNull();
    });
});

describe('CookingScreen (native) ingredients: two columns', () => {
    it('draws the column beside the step from 1024, with no Ingredients button', async () => {
        await open({ width: 1024 });

        const slot = screen.getByRole('complementary', { name: 'Ingredients' });

        expect(within(slot).getByRole('checkbox', { name: /flour/u })).toBeTruthy();
        expect(screen.queryByRole('button', { name: 'Ingredients' })).toBeNull();
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    });

    // P60: no Clear ticks without its Undo, and the Undo's outlet is not on main yet.
    it('draws no Clear ticks after a line is ticked', async () => {
        await open({ width: 1200 });

        const slot = screen.getByRole('complementary', { name: 'Ingredients' });

        await settle(() => fireEvent.click(within(slot).getByRole('checkbox', { name: /flour/u })));

        expect(within(slot).getByRole('checkbox', { name: /flour/u }).getAttribute('aria-checked')).toBe('true');
        expect(screen.queryByRole('button', { name: 'Clear ticks' })).toBeNull();
    });

    it.each([
        { width: 1023, fontScale: 1, wide: false },
        { width: 1279, fontScale: 2, wide: false },
        // 62 times the text decides at twice its size, up to the cap on what a phone draws.
        { width: 1984, fontScale: 2, wide: true },
    ])(
        'is a column from the edge only, at $width and $fontScale times the text',
        async ({ width, fontScale, wide }) => {
            viewport.fontScale = fontScale;
            await open({ width });

            expect(column() !== null).toBe(wide);
        },
    );

    it('keeps the scale note beside the column, with nothing to press', async () => {
        await open({ width: 1200, servings: 4 });

        const note = screen.getByRole('note');

        expect(note.textContent).toContain('You’re making 4');
        expect(within(note).queryByRole('button')).toBeNull();
    });
});
