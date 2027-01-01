/**
 * The ingredients panel model: what each screen draws for the ingredients at each width band, over the REAL cook marks,
 * serving scale and catalogue (nothing mocked). Narrow, the top bar offers Ingredients, the scale note offers its open
 * button and the sheet exists. Wide, the column exists and neither control does. The sheet closes whenever the band
 * changes, so a window that goes wide and back never reopens it.
 */
import { useServingScale } from '@commise/features-recipes/cook';
import { resolveMessages } from '@commise/i18n';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeKeptWrapper } from '../../__fixtures__/makeKeptWrapper.js';
import { makeCookingRecipe } from '../../__fixtures__/makeCookingRecipe.js';
import { makeRecipeIngredientView } from '../../__fixtures__/makeRecipeIngredientView.js';
import { cookingMessages } from '../../messages.js';
import { panelForBand, useCookingIngredientsPanel } from '../useCookingIngredientsPanel.js';

const copy = resolveMessages(cookingMessages, 'en');

let Wrapper = makeKeptWrapper();

afterEach(() => {
    Wrapper = makeKeptWrapper();
});

let counter = 0;

/** The panel for a fresh recipe under this test's kept store. */
function mount(options: { readonly wide: boolean; readonly lines?: number } = { wide: false }) {
    counter += 1;
    const id = `rec_panel_${String(counter)}`;
    const ingredients = Array.from({ length: options.lines ?? 2 }, (_, index) =>
        makeRecipeIngredientView({ ingredientId: `ing_${String(index)}`, name: `item ${String(index)}` }),
    );
    const recipe = makeCookingRecipe({ id, ingredients, servings: 2 });

    return renderHook(
        ({ wide }: { readonly wide: boolean }) => ({
            panel: useCookingIngredientsPanel({ recipe, copy, locale: 'en', wide }),
            scale: useServingScale(id, 2),
        }),
        { wrapper: Wrapper, initialProps: { wide: options.wide } },
    );
}

describe('useCookingIngredientsPanel', () => {
    // The panel holds every part for either band: web draws them all and CSS picks, native picks with `panelForBand`.
    it.each([false, true])('derives every part of the ingredients whatever the band (wide: %s)', (wide) => {
        const { result } = mount({ wide });
        const { panel } = result.current;

        expect(panel.topAction?.label).toBe('Ingredients');
        expect(panel.sheet?.open).toBe(false);
        expect(panel.column?.view.kind).toBe('list');
    });

    it('opens the sheet from the top bar and closes it from onClose', async () => {
        const { result } = mount();

        await act(() => Promise.resolve(result.current.panel.topAction?.onPress()));
        expect(result.current.panel.sheet?.open).toBe(true);

        await act(() => Promise.resolve(result.current.panel.sheet?.onClose()));
        expect(result.current.panel.sheet?.open).toBe(false);
    });

    it('has no scale note at the recipe servings', () => {
        expect(mount().result.current.panel.scaleNote).toBeUndefined();
    });

    it('gives the scale note an open button that opens the sheet, once the servings differ', async () => {
        const { result } = mount();

        await act(() => {
            result.current.scale.setServings(4);

            return Promise.resolve();
        });

        const note = result.current.panel.scaleNote;

        expect(note?.note).toBe('The steps give amounts for 2. You’re making 4, so use the amounts in Ingredients.');
        expect(note?.openLabel).toBe('Open ingredients');

        await act(() => Promise.resolve(note?.onOpen?.()));
        expect(result.current.panel.sheet?.open).toBe(true);
    });

    describe('crossing the band', () => {
        it('closes an open sheet when the window goes wide, and keeps it closed when it narrows again', async () => {
            const { result, rerender } = mount();

            await act(() => Promise.resolve(result.current.panel.topAction?.onPress()));
            expect(result.current.panel.sheet?.open).toBe(true);

            rerender({ wide: true });
            rerender({ wide: false });

            expect(result.current.panel.sheet?.open).toBe(false);
        });
    });

    describe('panelForBand', () => {
        it('keeps the top bar action, the sheet and the open button when narrow, and drops the column', async () => {
            const { result } = mount();

            await act(() => {
                result.current.scale.setServings(4);

                return Promise.resolve();
            });

            const narrow = panelForBand(result.current.panel, false);

            expect(narrow.topAction).toBeDefined();
            expect(narrow.sheet).toBeDefined();
            expect(narrow.scaleNote?.onOpen).toBeDefined();
            expect(narrow.column).toBeUndefined();
        });

        it('keeps the column and the bare note when wide, and drops the action, the sheet and the open button', async () => {
            const { result } = mount();

            await act(() => {
                result.current.scale.setServings(4);

                return Promise.resolve();
            });

            const wide = panelForBand(result.current.panel, true);

            expect(wide.column).toBeDefined();
            expect(wide.scaleNote?.note).toContain('You’re making 4');
            expect(wide.scaleNote?.onOpen).toBeUndefined();
            expect(wide.topAction).toBeUndefined();
            expect(wide.sheet).toBeUndefined();
        });

        it('is an empty panel for a recipe with no ingredients, at either band', () => {
            const { result } = mount({ wide: false, lines: 0 });

            expect(panelForBand(result.current.panel, false)).toEqual({});
            expect(panelForBand(result.current.panel, true)).toEqual({});
        });
    });

    describe('a recipe with no ingredients', () => {
        it.each([false, true])('offers nothing to open (wide: %s)', (wide) => {
            const { result } = mount({ wide, lines: 0 });
            const { panel } = result.current;

            expect(panel.topAction).toBeUndefined();
            expect(panel.sheet).toBeUndefined();
            expect(panel.column).toBeUndefined();
            expect(panel.scaleNote).toBeUndefined();
        });
    });

    // P60: Clear ticks ships with its Undo or not at all, and the Undo's outlet (the cooking snackbar) is not on main
    // yet.
    it.each([false, true])('gives the list no onClear, so Clear ticks is not drawn (wide: %s)', (wide) => {
        const { result } = mount({ wide });
        const frame = result.current.panel.sheet ?? result.current.panel.column;

        expect(frame).toBeDefined();
        expect(frame?.onClear).toBeUndefined();
    });

    // Each frame hands the list its own onSetServings, so both are exercised, not only the store the test reads.
    it.each(['sheet', 'column'] as const)('sets the servings through the %s the panel hands out', async (frame) => {
        const { result } = mount();

        await act(() => Promise.resolve(result.current.panel[frame]?.onSetServings(4)));

        expect(result.current.scale.servings).toBe(4);
        expect(result.current.panel.scaleNote?.note).toContain('You’re making 4');
    });

    it('ticks a line through the panel, and the column reads it back', async () => {
        const { result } = mount({ wide: true });

        await act(() => Promise.resolve(result.current.panel.column?.onToggle(0)));

        expect(result.current.panel.column?.view.checked.has(0)).toBe(true);
    });
});
