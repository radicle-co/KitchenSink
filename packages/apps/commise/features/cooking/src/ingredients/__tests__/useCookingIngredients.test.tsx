/**
 * The cooking ingredients hook, over the REAL kept session the recipe page also reads, so a tick or a servings change
 * made here shows on the page and the reverse. Nothing is mocked. Each test has a kept store of its own.
 */
import { resolveMessages } from '@commise/i18n';
import { KeptSessionContext } from '@commise/features-recipes/session';
import { useCookMarks, useServingScale } from '@commise/features-recipes/cook';
import { ABSENT_QUANTITY, statedQuantity, type RecipeIngredientView } from '@kitchensink/recipe-core';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { makeKeptStore } from '../../__fixtures__/makeKeptStore.js';
import { makeKeptWrapper } from '../../__fixtures__/makeKeptWrapper.js';
import { cookingMessages } from '../../messages.js';
import { useCookingIngredients } from '../useCookingIngredients.js';

const copy = resolveMessages(cookingMessages, 'en');

const line = (id: string, name: string, quantity = 1): RecipeIngredientView => ({
    ingredientId: id,
    name,
    quantity: statedQuantity(quantity) ?? ABSENT_QUANTITY,
    isUserEntered: false,
});

const BUTTER = line('ing_butter', 'butter');
const LEMON = line('ing_lemon', 'lemon');
const SALT = line('ing_salt', 'salt');
const LINES = [BUTTER, LEMON, SALT];

let Wrapper = makeKeptWrapper();

const STEPS = [1, 2, 3].map((stepNumber) => ({ stepNumber, instruction: `Step ${String(stepNumber)}.` }));

let counter = 0;
const nextId = (): string => `rec_hook_${String((counter += 1))}`;

afterEach(() => {
    Wrapper = makeKeptWrapper();
});

/** What a rerender may change: the recipe's lines and its authored servings. */
interface MountProps {
    readonly ingredients: readonly RecipeIngredientView[];
    readonly servings?: number;
}

/** The hook under test beside the two bindings the recipe page reads, for one recipe. */
function mount(recipeId: string, ingredients: readonly RecipeIngredientView[] = LINES, servings = 2) {
    const initialProps: MountProps = { ingredients };

    return renderHook(
        (props: MountProps) => ({
            cooking: useCookingIngredients({
                recipe: { id: recipeId, ingredients: props.ingredients, servings: props.servings ?? servings },
                copy,
                locale: 'en',
            }),
            marks: useCookMarks(recipeId, props.ingredients, STEPS),
            scale: useServingScale(recipeId, servings),
        }),
        { wrapper: Wrapper, initialProps },
    );
}

const checkedOf = (result: ReturnType<typeof mount>['result']): readonly number[] => {
    const { view } = result.current.cooking;

    return view.kind === 'list'
        ? view.ingredients.flatMap((_, position) => (view.checked.has(position) ? [position] : []))
        : [];
};

describe('useCookingIngredients', () => {
    it('shares its ticks with the recipe page in both directions', async () => {
        const { result } = mount(nextId());

        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });
        expect([...result.current.marks.checkedLines]).toEqual([0]);

        await act(() => {
            result.current.marks.toggleLine(1);

            return Promise.resolve();
        });
        expect(checkedOf(result)).toEqual([0, 1]);

        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });
        expect([...result.current.marks.checkedLines]).toEqual([1]);
    });

    it('opens at the servings the page already chose, and the page sees the servings chosen here', async () => {
        const id = nextId();
        const page = renderHook(() => useServingScale(id, 2), { wrapper: Wrapper });

        await act(() => {
            page.result.current.setServings(6);

            return Promise.resolve();
        });

        const { result } = mount(id);

        expect(result.current.cooking.view.kind === 'list' ? result.current.cooking.view.servings : undefined).toBe(6);

        await act(() => {
            result.current.cooking.setServings(8);

            return Promise.resolve();
        });

        expect(result.current.scale.servings).toBe(8);
        expect(result.current.cooking.view.kind === 'list' ? result.current.cooking.view.servings : undefined).toBe(8);
    });

    it('clears the ticks and keeps the step the cook is on', async () => {
        const { result } = mount(nextId());

        await act(() => {
            result.current.marks.toggleStep(3);
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });
        await act(() => {
            result.current.cooking.clearTicks();

            return Promise.resolve();
        });

        expect(result.current.marks.currentStep).toBe(3);
        expect(result.current.marks.checkedLines.size).toBe(0);
    });

    it('undoes a clear by adding the cleared ticks back and removing none', async () => {
        const { result } = mount(nextId());
        let undo: () => void = () => undefined;

        await act(() => {
            result.current.cooking.toggle(0);
            result.current.cooking.toggle(1);

            return Promise.resolve();
        });
        await act(() => {
            undo = result.current.cooking.clearTicks();

            return Promise.resolve();
        });
        await act(() => {
            result.current.cooking.toggle(2);

            return Promise.resolve();
        });
        await act(() => {
            undo();

            return Promise.resolve();
        });

        expect(new Set(checkedOf(result))).toEqual(new Set([0, 1, 2]));
    });

    it('keeps its lines when the recipe changes underneath it', async () => {
        const { result, rerender } = mount(nextId());
        const idsOf = (): readonly string[] =>
            result.current.cooking.view.kind === 'list'
                ? result.current.cooking.view.ingredients.map((ingredient) => ingredient.ingredientId)
                : [];
        const before = idsOf();

        rerender({ ingredients: [SALT, line('ing_new', 'new line'), BUTTER] });
        // A servings change recomputes the view, so a hook that read the live lines would show them now.
        await act(() => {
            result.current.cooking.setServings(3);

            return Promise.resolve();
        });

        expect(idsOf()).toEqual(before);
    });

    it('keeps the servings it opened with as the base when the recipe changes underneath it', async () => {
        const { result, rerender } = mount(nextId());

        // A refetch that reports other authored servings must not rebase the scaling: 4 of a base of 2 stays doubled.
        rerender({ ingredients: LINES, servings: 8 });
        // A tick recomputes the view, so a hook that read the live base for its default servings would show it now.
        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });
        expect(result.current.cooking.view.kind === 'list' ? result.current.cooking.view.servings : undefined).toBe(2);

        await act(() => {
            result.current.cooking.setServings(4);

            return Promise.resolve();
        });

        const view = result.current.cooking.view;

        expect(view.kind === 'list' ? [view.servings, view.baseServings] : undefined).toEqual([4, 2]);
        expect(view.kind === 'list' ? view.ingredients[0]?.quantity : undefined).toEqual(statedQuantity(2));
    });

    it('an Undo gives back only the ticked line, never its identical twin (mutant: restoring by id or digest)', async () => {
        const twin = { ...BUTTER };
        const { result } = mount(nextId(), [BUTTER, twin, SALT]);
        let undo: () => void = () => undefined;

        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });
        await act(() => {
            undo = result.current.cooking.clearTicks();

            return Promise.resolve();
        });
        expect(checkedOf(result)).toEqual([]);

        await act(() => {
            undo();

            return Promise.resolve();
        });

        expect(checkedOf(result)).toEqual([0]);
    });

    it('agrees with the page on one line when the page reads fresh lines with one inserted above', async () => {
        const { result, rerender } = mount(nextId());

        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });
        rerender({ ingredients: [line('ing_new', 'new line'), BUTTER, LEMON, SALT] });

        // The page (fresh lines) sees butter at position 1; cooking mode (its snapshot) still sees it at 0.
        expect([...result.current.marks.checkedLines]).toEqual([1]);
        expect(checkedOf(result)).toEqual([0]);
    });

    it('keeps the amounts and writes nothing after another tab ended the session', async () => {
        const id = nextId();
        const data = new Map<string, string>();
        const here = makeKeptStore(data).kept;
        await here.scope('user_test');
        await here.dispatch({ type: 'startSession', recipeId: id, step: { index: 0, digest: 'a' } });
        Wrapper = ({ children }) => <KeptSessionContext value={here}>{children}</KeptSessionContext>;
        const { result } = mount(id);
        await act(() => {
            result.current.cooking.setServings(6);

            return Promise.resolve();
        });
        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });

        const elsewhere = makeKeptStore(data).kept;
        await elsewhere.scope('user_test');
        await elsewhere.dispatch({ type: 'finish', recipeId: id });
        await act(async () => here.reread());
        const after = [...data.values()].join();
        await act(() => {
            result.current.cooking.toggle(1);

            return Promise.resolve();
        });
        await act(() => {
            result.current.cooking.setServings(3);

            return Promise.resolve();
        });

        const { view } = result.current.cooking;
        expect(view.kind === 'list' ? view.servings : undefined).toBe(6);
        expect(checkedOf(result)).toEqual([0]);
        expect([...data.values()].join()).toBe(after);
        expect(JSON.parse(data.get('cook.v2.user_test') ?? '{}')).not.toHaveProperty(['entries', id]);
    });

    it('clears nothing after another tab ended the session and ticked on its page (mutant: still writes)', async () => {
        const id = nextId();
        const data = new Map<string, string>();
        const here = makeKeptStore(data).kept;
        await here.scope('user_test');
        await here.dispatch({ type: 'startSession', recipeId: id, step: { index: 0, digest: 'a' } });
        Wrapper = ({ children }) => <KeptSessionContext value={here}>{children}</KeptSessionContext>;
        const { result } = mount(id);

        const elsewhere = makeKeptStore(data).kept;
        await elsewhere.scope('user_test');
        await elsewhere.dispatch({ type: 'finish', recipeId: id });
        const page = renderHook(() => useCookMarks(id, LINES, STEPS), {
            wrapper: ({ children }) => <KeptSessionContext value={elsewhere}>{children}</KeptSessionContext>,
        });
        await act(async () => {
            page.result.current.toggleLine(0);
            await Promise.resolve();
        });
        await act(async () => here.reread());
        const after = [...data.values()].join();
        await act(() => {
            result.current.cooking.clearTicks();

            return Promise.resolve();
        });

        expect(after).toContain(id);
        expect([...data.values()].join()).toBe(after);
    });

    it('drops what it kept when the cook signs out (mutant: the last cook`s amounts stay)', async () => {
        const id = nextId();
        const here = makeKeptStore().kept;
        await here.scope('user_test');
        await here.dispatch({ type: 'startSession', recipeId: id, step: { index: 0, digest: 'a' } });
        Wrapper = ({ children }) => <KeptSessionContext value={here}>{children}</KeptSessionContext>;
        const { result } = mount(id);
        await act(() => {
            result.current.cooking.setServings(6);

            return Promise.resolve();
        });
        await act(() => {
            result.current.cooking.toggle(0);

            return Promise.resolve();
        });

        await act(async () => here.scope(null));

        const { view } = result.current.cooking;
        expect(view.kind === 'list' ? view.servings : undefined).toBe(2);
        expect(checkedOf(result)).toEqual([]);
    });
});
