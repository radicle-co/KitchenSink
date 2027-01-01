import { useServingScale } from '@commise/features-recipes/cook';
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeKeptStore } from '../__fixtures__/makeKeptStore.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { htmlElementOf } from '../__fixtures__/htmlElementOf.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeRecipeIngredientView } from '../__fixtures__/makeRecipeIngredientView.js';
import { CookingScreen } from '../CookingScreen.js';
import { TWO_COLUMN } from '../cookingLayout.js';
import type { CookingScreenRead } from '../cookingViewProps.js';

/**
 * The web cooking screen's ingredients wiring (T-015a): the top bar's Ingredients button, the scale note and the sheet
 * at one column, the column and no button at two. The cook marks and the serving scale are the real ones the recipe
 * page
 * reads, the copy is the real catalogue, and the band comes from a `matchMedia` that answers the real 50 em query.
 */

/** Answer the two-column query, and let a test cross the band as a resize does. */
function stubWindow(wide: boolean) {
    let matches = wide;
    const listeners = new Set<() => void>();

    vi.stubGlobal('matchMedia', (query: string) => ({
        get matches() {
            return matches && query === TWO_COLUMN.webQuery;
        },
        addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    }));

    return {
        resizeTo: (next: boolean) => {
            matches = next;
            listeners.forEach((listener) => {
                listener();
            });
        },
    };
}

let counter = 0;

/** A recipe with two ingredient lines and two steps, under a fresh id (the serving scale is keyed by recipe id). */
async function open(options: {
    readonly wide: boolean;
    readonly servings?: number;
    readonly lines?: number;
    readonly keepStub?: boolean;
}) {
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

    if (options.keepStub !== true) {
        stubWindow(options.wide);
    }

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

/** The element's own class list holds a class (jsdom evaluates no media query, so the band is read from the class). */
const closestWith = (element: HTMLElement, className: string) => element.closest(`[class~="${className}"]`);

describe('CookingScreen ingredients: structure by CSS band', () => {
    it('draws the top bar button, hidden from the two-column band by its wrapper', async () => {
        await open({ wide: false });

        const button = within(screen.getByRole('banner')).getByRole('button', { name: 'Ingredients' });

        expect(closestWith(button, TWO_COLUMN.narrowOnlyWebClassName)).not.toBeNull();
    });

    it('draws the column beside the step in a slot that shows only from the two-column band', async () => {
        await open({ wide: false });

        const column = htmlElementOf(screen.getByRole('heading', { name: /ingredients/iu }).parentElement);
        const slot = htmlElementOf(closestWith(column, TWO_COLUMN.columnWebClassName.split(' ')[0] ?? ''));

        for (const token of TWO_COLUMN.columnWebClassName.split(' ')) {
            expect(slot.className.split(' ')).toContain(token);
        }

        expect(within(column).getByRole('checkbox', { name: /flour/u })).toBeTruthy();
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    });

    it('draws the same structure whatever the window says, because the server cannot know the window', async () => {
        await open({ wide: true });

        expect(screen.getByRole('heading', { name: /ingredients/iu })).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Ingredients' })).toBeTruthy();
    });

    it('opens the sheet from the top bar and closes it on the same step', async () => {
        await open({ wide: false });

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));
        expect(screen.getByRole('dialog')).toBeTruthy();
        expect(within(screen.getByRole('dialog')).getByRole('checkbox', { name: /flour/u })).toBeTruthy();

        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Close ingredients' })));

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    });

    it('shows no scale note at the recipe servings', async () => {
        await open({ wide: false });

        expect(screen.queryByRole('note')).toBeNull();
    });

    it('draws the scale note with an open button that is hidden from the two-column band and opens the sheet', async () => {
        await open({ wide: false, servings: 4 });

        const note = screen.getByRole('note');
        const button = within(note).getByRole('button', { name: 'Open ingredients' });

        expect(note.textContent).toContain('You’re making 4');
        expect(closestWith(button, TWO_COLUMN.narrowOnlyWebClassName)).not.toBeNull();

        await settle(() => fireEvent.click(button));

        expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('closes an open sheet when the window crosses the band, and keeps it closed on the way back', async () => {
        const media = stubWindow(false);

        await open({ wide: false, keepStub: true });
        await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));
        expect(screen.getByRole('dialog')).toBeTruthy();

        act(() => {
            media.resizeTo(true);
        });
        act(() => {
            media.resizeTo(false);
        });

        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('draws nothing to open on a recipe with no ingredients', async () => {
        await open({ wide: false, lines: 0 });

        expect(screen.queryByRole('button', { name: 'Ingredients' })).toBeNull();
        expect(screen.queryByRole('heading', { name: /ingredients/iu })).toBeNull();
    });

    // P60: no Clear ticks without its Undo, and the Undo's outlet is not on main yet.
    it('draws no Clear ticks after a line is ticked', async () => {
        await open({ wide: true });

        const column = htmlElementOf(screen.getByRole('heading', { name: /ingredients/iu }).parentElement);

        await settle(() => fireEvent.click(within(column).getByRole('checkbox', { name: /flour/u })));

        expect(within(column).getByRole('checkbox', { name: /flour/u }).getAttribute('aria-checked')).toBe('true');
        expect(screen.queryByRole('button', { name: 'Clear ticks' })).toBeNull();
    });
});

describe('CookingScreen ingredients: the width container', () => {
    it('lets the step stack keep its own 680 cap with a column, and drops the surface cap', async () => {
        const { container } = await open({ wide: true });
        const main = htmlElementOf(container.querySelector('main'));

        expect(main.firstElementChild?.className).not.toContain('max-w-[680px]');
    });
});
