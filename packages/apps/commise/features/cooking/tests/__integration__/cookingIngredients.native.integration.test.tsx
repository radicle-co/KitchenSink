/**
 * Cooking mode's ingredients list on the NATIVE lane (react-native-web over jsdom) against the recipe page's own
 * pieces, with nothing mocked: the real kept session store, the real serving scale, recipe-core's scaling and the real
 * `IngredientCheckRow` the page draws. A mock of any of them would hide the drift this tier exists to catch: a row that
 * names an amount differently from the page, or a tick the page never sees.
 */
import { resolveMessages } from '@commise/i18n';
import { IngredientCheckRow, useCookMarks, useServingScale } from '@commise/features-recipes/cook';
import { render } from '@commise/ui/testing/tamagui';
import { ABSENT_QUANTITY, statedQuantity, type RecipeIngredientView } from '@kitchensink/recipe-core';
import { scaleRecipeForServings } from '@kitchensink/recipe-core/scaling';
import { makeRecipeDetail } from '@kitchensink/recipe-core/testing';
import { act, cleanup, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FC } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeKeptWrapper } from '../../src/__fixtures__/makeKeptWrapper.js';
import { cookingMessages } from '../../src/messages.js';
import { CookingIngredientsList } from '../../src/ingredients/CookingIngredientsList.native.js';
import { useCookingIngredients } from '../../src/ingredients/useCookingIngredients.js';

afterEach(() => {
    cleanup();
    Wrapper = makeKeptWrapper();
});

const copy = resolveMessages(cookingMessages, 'en');

const line = (id: string, name: string, low: number, unit?: string, high?: number): RecipeIngredientView => ({
    ingredientId: id,
    name,
    quantity: statedQuantity(low, high) ?? ABSENT_QUANTITY,
    ...(unit === undefined ? {} : { unit }),
    isUserEntered: false,
});

const FLOUR = line('ing_flour', 'flour', 1, 'cup');
const SALT = line('ing_salt', 'salt', 1, 'tsp');
const OIL = line('ing_oil', 'oil', 1, 'tbsp', 2);
const TASTE: RecipeIngredientView = {
    ingredientId: 'ing_taste',
    name: 'pepper to taste',
    quantity: ABSENT_QUANTITY,
    isUserEntered: false,
};
const LINES = [FLOUR, SALT, OIL, TASTE];

let Wrapper = makeKeptWrapper();

const STEPS = [1, 2, 3].map((stepNumber) => ({ stepNumber, instruction: `Step ${String(stepNumber)}.` }));

let counter = 0;
const nextId = (): string => `rec_int_${String((counter += 1))}`;

/** The accessible names of the checkboxes a list of lines draws through the page's own row. */
function namesOfRows(lines: readonly RecipeIngredientView[]): readonly string[] {
    render(
        <ul>
            {lines.map((ingredient) => (
                <IngredientCheckRow
                    key={ingredient.ingredientId}
                    ingredient={ingredient}
                    checked={false}
                    allRemoved={false}
                    onToggle={() => undefined}
                />
            ))}
        </ul>,
        { wrapper: Wrapper },
    );

    const names = screen.getAllByRole('checkbox').map((box) => box.getAttribute('aria-label') ?? '');

    cleanup();

    return names;
}

describe('cooking mode ingredients against the recipe page', () => {
    it.each([1, 2, 100])('names every row as the page does at %i servings', async (servings) => {
        const id = nextId();
        const { result } = renderHook(
            () => useCookingIngredients({ recipe: { id, ingredients: LINES, servings: 2 }, copy, locale: 'en' }),
            { wrapper: Wrapper },
        );

        await act(() => {
            result.current.setServings(servings);

            return Promise.resolve();
        });

        const cookingRows = result.current.view.kind === 'list' ? result.current.view.ingredients : [];
        const pageRows = scaleRecipeForServings(
            makeRecipeDetail({ servings: 2, ingredients: [...LINES] }),
            servings,
        ).ingredients;

        expect(namesOfRows(cookingRows)).toEqual(namesOfRows(pageRows));
        expect(namesOfRows(cookingRows)).toHaveLength(LINES.length);
    });

    it('shows one and a half cups of flour when two servings become three', async () => {
        const id = nextId();
        const { result } = renderHook(
            () => useCookingIngredients({ recipe: { id, ingredients: LINES, servings: 2 }, copy, locale: 'en' }),
            { wrapper: Wrapper },
        );

        await act(() => {
            result.current.setServings(3);

            return Promise.resolve();
        });

        const rows = result.current.view.kind === 'list' ? result.current.view.ingredients : [];

        expect(namesOfRows(rows)[0]).toBe('1½ cups flour');
    });

    it('ticks a line through the real list, and the page’s own marks binding sees it', async () => {
        const id = nextId();
        const user = userEvent.setup();

        // The cooking list and the page's marks binding sit under ONE provider, as the app root mounts them.
        const Screen: FC = () => {
            const cooking = useCookingIngredients({
                recipe: { id, ingredients: LINES, servings: 2 },
                copy,
                locale: 'en',
            });
            const marks = useCookMarks(id, LINES, STEPS);

            return (
                <>
                    {cooking.view.kind === 'list' ? (
                        <CookingIngredientsList
                            view={cooking.view}
                            copy={copy.ingredients}
                            onToggle={cooking.toggle}
                            onSetServings={cooking.setServings}
                            onClear={() => void cooking.clearTicks()}
                        />
                    ) : null}
                    <output aria-label="page ticks">{[...marks.checkedLines].join(',')}</output>
                </>
            );
        };

        render(<Screen />, { wrapper: Wrapper });
        const [firstTick] = screen.getAllByRole('checkbox');
        await user.click(firstTick);

        expect(screen.getByLabelText('page ticks').textContent).toBe('0');
    });

    it('clears the ticks, keeps the step, and Undo brings the cleared ticks back', async () => {
        const id = nextId();
        const { result } = renderHook(
            () => ({
                cooking: useCookingIngredients({ recipe: { id, ingredients: LINES, servings: 2 }, copy, locale: 'en' }),
                marks: useCookMarks(id, LINES, STEPS),
                scale: useServingScale(id, 2),
            }),
            { wrapper: Wrapper },
        );
        let undo: () => void = () => undefined;

        await act(() => {
            result.current.marks.toggleStep(3);
            result.current.cooking.toggle(0);
            result.current.cooking.toggle(1);

            return Promise.resolve();
        });
        await act(() => {
            undo = result.current.cooking.clearTicks();

            return Promise.resolve();
        });

        expect(result.current.marks.checkedLines.size).toBe(0);
        expect(result.current.marks.currentStep).toBe(3);

        await act(() => {
            undo();

            return Promise.resolve();
        });

        expect(new Set(result.current.marks.checkedLines)).toEqual(new Set([0, 1]));
        expect(result.current.marks.currentStep).toBe(3);
    });
});
