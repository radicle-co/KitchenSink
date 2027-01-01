import { KeptSessionContext } from '@commise/features-recipes/session';
import { resolveMessages } from '@commise/i18n';
import { InvalidTotalStepsError, stepDigest } from '@kitchensink/cooking-core';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../../src/__fixtures__/settleKept.js';
import { makeKeptStore } from '../../src/__fixtures__/makeKeptStore.js';
import { makeKeptSession } from '../../src/__fixtures__/makeKeptSession.js';
import { makeRecipeIngredientView } from '../../src/__fixtures__/makeRecipeIngredientView.js';
import { useCookingIngredients } from '../../src/ingredients/useCookingIngredients.js';
import { navOf } from '../../src/cookingCopy.js';
import { cookingMessages } from '../../src/messages.js';
import { useCookingSession } from '../../src/useCookingSession.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

/**
 * The hook holds no rule: every case runs over cooking-core's REAL reducers, splitter and place
 * formatters, with nothing mocked but the browser's wake lock. Steps 1, 2 and 4 have text; step 3 is blank and must be
 * skipped, so the cook walks three steps and step 1 has two lines.
 */
const STEPS = [
    { stepNumber: 1, instruction: 'Heat the oil. Add the onion.' },
    { stepNumber: 2, instruction: 'Stir until golden.' },
    { stepNumber: 3, instruction: '   ' },
    { stepNumber: 4, instruction: 'Serve it hot.' },
];

/** `act` over an event: its async form, so the queued microtasks run before it returns. */
const press = (event: () => void): Promise<void> =>
    act(() => {
        event();

        return Promise.resolve();
    });

const KEY = 'cook.v2.user_1';

/** The stored record as these cases read it. */
const storedRecord = (data: Map<string, string>) =>
    JSON.parse(data.get(KEY) ?? '{}') as {
        readonly entries: Record<string, { readonly marks: readonly unknown[] }>;
    };

/** A stored record with one session of `rec_1` on the step at `index`, last touched at `lastTouch`. */
const serializedAt = (index: number, lastTouch: string): string =>
    JSON.stringify({
        v: 2,
        rev: 1,
        entries: {
            rec_1: {
                kind: 'cooking',
                step: { index, digest: stepDigest('Serve it hot.') },
                marks: [],
                lineTicks: [],
                ticks: [],
                lastTouch,
            },
        },
        timers: [],
    });

const entryOf = (data: Map<string, string>): { readonly lineTicks: readonly unknown[] } | undefined =>
    (
        JSON.parse(data.get(KEY) ?? '{}') as {
            readonly entries?: Record<string, { readonly lineTicks: readonly unknown[] }>;
        }
    ).entries?.['rec_1'];

/** One mount of the hook over the REAL kept store; `data` is the storage a later mount reads again. */
const mount = async (
    steps = STEPS,
    data = new Map<string, string>(),
    recipeId = 'rec_1',
    faults?: Parameters<typeof makeKeptSession>[1],
) => {
    const { kept, wrapper } = await makeKeptSession(data, faults);
    const view = renderHook((props: { steps: typeof STEPS }) => useCookingSession({ recipeId, steps: props.steps }), {
        initialProps: { steps },
        wrapper,
    });
    await waitFor(() => {
        expect(view.result.current.loading).toBe(false);
    });

    return { ...view, kept, data, wrapper };
};

describe('useCookingSession — walking the steps', () => {
    it('opens on step 1, line 1, with nothing ticked, counting only steps with text', async () => {
        const { result } = await mount();

        expect(result.current.status).toBe('cooking');
        expect(result.current.place).toEqual({ position: 1, total: 3, previous: null, next: 2 });
        expect(result.current.step.lines).toEqual(['Heat the oil.', 'Add the onion.']);
        expect(result.current.focusLine).toBe(0);
        expect(result.current.tickedCount).toBe(0);
        expect(result.current.everyLineTicked).toBe(false);
    });

    it('goes forward and back, and Back on step 1 stays put (the shell leaves to the recipe)', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.back();
        });
        expect(result.current.place.position).toBe(1);

        await press(() => {
            result.current.next();
        });
        expect(result.current.place).toEqual({ position: 2, total: 3, previous: 1, next: 3 });
        expect(result.current.step.lines).toEqual(['Stir until golden.']);

        await press(() => {
            result.current.next();
        });
        expect(result.current.step.lines).toEqual(['Serve it hot.']);
        expect(result.current.place.next).toBeNull();

        await press(() => {
            result.current.back();
        });
        expect(result.current.place.position).toBe(2);
    });

    it('is complete after Next on the last step, and not before', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });
        expect(result.current.status).toBe('cooking');

        await press(() => {
            result.current.next();
        });
        expect(result.current.status).toBe('complete');
    });

    it('starts again from step 1 with every line tick cleared', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });
        expect(result.current.status).toBe('complete');

        await press(() => {
            result.current.cookAgain();
        });
        expect(result.current.status).toBe('cooking');
        expect(result.current.place.position).toBe(1);
        expect(result.current.tickedCount).toBe(0);
        expect(result.current.isTicked(0)).toBe(false);
    });
});

/** The servings the ingredients list shows for the recipe, over the same kept session. */
const listServings = (wrapper: Awaited<ReturnType<typeof mount>>['wrapper']): number | undefined => {
    const { result } = renderHook(
        () =>
            useCookingIngredients({
                recipe: {
                    id: 'rec_1',
                    ingredients: [makeRecipeIngredientView({ ingredientId: 'ing_1', name: 'oil' })],
                    servings: 4,
                },
                copy: resolveMessages(cookingMessages, 'en'),
                locale: 'en',
            }),
        { wrapper },
    );
    const { view } = result.current;

    return view.kind === 'list' ? view.servings : undefined;
};

describe('useCookingSession — the chosen servings outlive Finish', () => {
    it('Cook it again keeps the count the cook chose, on screen and after a reload (mutant: dropped with the entry)', async () => {
        const { result, kept, data, wrapper } = await mount();
        await act(async () => {
            await kept.dispatch({ type: 'setServings', recipeId: 'rec_1', servings: 6 });
        });

        for (let press = 0; press < 3; press++) {
            await act(() => {
                result.current.next();

                return Promise.resolve();
            });
        }

        const write = vi.spyOn(data, 'set');
        await settle(() => {
            result.current.cookAgain();
        });

        // One write, so no close between two can leave the session without its count.
        expect(write).toHaveBeenCalledTimes(1);
        expect(result.current.status).toBe('cooking');
        expect(JSON.parse(data.get(KEY) ?? '{}')).toMatchObject({ entries: { rec_1: { servings: 6 } } });
        expect(listServings(wrapper)).toBe(6);
        const reloaded = await mount(STEPS, data);
        expect(listServings(reloaded.wrapper)).toBe(6);
    });

    it('Cook it again leaves a count chosen elsewhere during Done as it is', async () => {
        const { result, kept, data } = await mount();
        await act(async () => {
            await kept.dispatch({ type: 'setServings', recipeId: 'rec_1', servings: 6 });
        });

        for (let press = 0; press < 3; press++) {
            await act(() => {
                result.current.next();

                return Promise.resolve();
            });
        }

        await act(async () => {
            await kept.dispatch({ type: 'setServings', recipeId: 'rec_1', servings: 8 });
        });
        await settle(() => {
            result.current.cookAgain();
        });

        expect(JSON.parse(data.get(KEY) ?? '{}')).toMatchObject({ entries: { rec_1: { servings: 8 } } });
    });

    it('Cook it again keeps the finished count when the page has only a mark (mutant: page entry wins empty)', async () => {
        const { result, kept, data } = await mount();
        await act(async () => {
            await kept.dispatch({ type: 'setServings', recipeId: 'rec_1', servings: 6 });
        });

        for (let press = 0; press < 3; press++) {
            await act(() => {
                result.current.next();

                return Promise.resolve();
            });
        }

        await act(async () => {
            await kept.dispatch({
                type: 'setPageStep',
                recipeId: 'rec_1',
                step: { index: 0, digest: stepDigest('Heat the oil. Add the onion.') },
            });
        });
        await settle(() => {
            result.current.cookAgain();
        });

        expect(JSON.parse(data.get(KEY) ?? '{}')).toMatchObject({ entries: { rec_1: { servings: 6 } } });
    });

    it.each([
        { name: 'set 3 on the recipe page', chosen: 3, expected: 3 },
        { name: 'set nothing', expected: 6 },
    ])('Cook it again after finishing with 6, $name: $expected', async ({ chosen, expected }) => {
        const { result, kept, data } = await mount();
        await act(async () => {
            await kept.dispatch({ type: 'setServings', recipeId: 'rec_1', servings: 6 });
        });

        for (let press = 0; press < 3; press++) {
            await act(() => {
                result.current.next();

                return Promise.resolve();
            });
        }

        if (chosen !== undefined) {
            await act(async () => {
                await kept.dispatch({ type: 'setServings', recipeId: 'rec_1', servings: chosen });
            });
        }

        await settle(() => {
            result.current.cookAgain();
        });

        expect(JSON.parse(data.get(KEY) ?? '{}')).toMatchObject({
            entries: { rec_1: { kind: 'cooking', servings: expected } },
        });
    });
});

describe('useCookingSession — a command is valid only for the step it was drawn on', () => {
    it('lands on the last step, not Done, when Next is tapped twice before the screen redraws', async () => {
        const { result } = await mount();
        await press(() => {
            result.current.next();
        });
        expect(result.current.place.position).toBe(2);

        const { next } = result.current;
        await press(() => {
            next();
            next();
        });

        expect(result.current.place.position).toBe(3);
        expect(result.current.status).toBe('cooking');
    });

    it('goes back one step, not two, when Back is tapped twice before the screen redraws', async () => {
        const { result } = await mount();
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });

        const { back } = result.current;
        await press(() => {
            back();
            back();
        });

        expect(result.current.place.position).toBe(2);
    });

    it('keeps a tick queued before Next on the step it was drawn on, never on the new one', async () => {
        const { result, data } = await mount();
        const { next, tick, untick } = result.current;

        await press(() => {
            next();
            tick(1);
            tick(0);
            untick(0);
        });

        await waitFor(() => {
            expect(entryOf(data)?.lineTicks).toEqual([
                { stepIndex: 0, stepDigest: stepDigest('Heat the oil. Add the onion.'), lineIndex: 1 },
            ]);
        });
        expect(result.current.place.position).toBe(2);
        expect(result.current.tickedCount).toBe(0);

        await press(() => {
            result.current.back();
        });
        expect(result.current.isTicked(0)).toBe(false);
        expect(result.current.isTicked(1)).toBe(true);
        expect(result.current.tickedCount).toBe(1);
    });

    it('writes no tick for a line its step has not got, and does not throw', async () => {
        const { result, data } = await mount();
        await press(() => {
            result.current.next();
        });
        const stored = data.get(KEY);

        await press(() => {
            result.current.tick(1);
        });

        expect(data.get(KEY)).toBe(stored);
        expect(result.current.tickedCount).toBe(0);
    });
});

describe('useCookingSession — ticking lines', () => {
    it('moves the focus to the next unticked line, and shows next coming when every line is ticked', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.tick(0);
        });
        expect(result.current.focusLine).toBe(1);
        expect(result.current.tickedCount).toBe(1);
        expect(result.current.isTicked(0)).toBe(true);
        expect(result.current.everyLineTicked).toBe(false);

        await press(() => {
            result.current.tick(1);
        });
        expect(result.current.focusLine).toBeNull();
        expect(result.current.everyLineTicked).toBe(true);
    });

    it('makes an unticked line above the focus the focus again', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.untick(0);
        });

        expect(result.current.focusLine).toBe(0);
        expect(result.current.isTicked(0)).toBe(false);
    });

    it('keeps a step’s ticks when the cook goes to another step and back', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.next();
        });
        expect(result.current.isTicked(0)).toBe(false);

        await press(() => {
            result.current.back();
        });
        expect(result.current.isTicked(0)).toBe(true);
        expect(result.current.focusLine).toBe(1);
    });

    it('does not require a tick to move on', async () => {
        const { result } = await mount();

        await press(() => {
            result.current.next();
        });

        expect(result.current.place.position).toBe(2);
    });
});

describe('useCookingSession — the recipe is read once', () => {
    it('ignores a later change to the recipe’s steps', async () => {
        const { result, rerender } = await mount();

        rerender({ steps: [{ stepNumber: 1, instruction: 'A different first step. With two lines.' }] });

        expect(result.current.place.total).toBe(3);
        expect(result.current.step.lines).toEqual(['Heat the oil.', 'Add the onion.']);
    });

    it('refuses a recipe with nothing to cook, because the screen never mounts it then', async () => {
        const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        await expect(mount([{ stepNumber: 1, instruction: ' ' }])).rejects.toThrow(InvalidTotalStepsError);
        spy.mockRestore();
    });
});

describe('useCookingSession with the real copy — the Back and Next the cook reads', () => {
    const copy = resolveMessages(cookingMessages, 'en');
    const navFor = (result: { current: ReturnType<typeof useCookingSession> }) =>
        navOf({
            place: result.current.place,
            everyLineTicked: result.current.everyLineTicked,
            copy: copy.nav,
        });

    it('reads as the buttons do: Back names where it goes, Next fills once every line is ticked', async () => {
        const { result } = await mount();

        expect(navFor(result).back.a11yName).toBe('Back to the recipe');
        expect(navFor(result).forward).toMatchObject({ kind: 'next', label: 'Next step', filled: false });

        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.tick(1);
        });
        expect(navFor(result).forward).toMatchObject({ kind: 'startStep', label: 'Start step\u00a02', filled: true });

        await press(() => {
            result.current.next();
        });
        expect(navFor(result).back.a11yName).toBe('Back to step 1');

        await press(() => {
            result.current.next();
        });
        expect(navFor(result).forward).toMatchObject({ kind: 'finish', label: 'Finish', filled: false });
    });
});

describe('useCookingSession — the cook comes back (CK-008)', () => {
    it('starts the session at step 1 when cooking mode opens', async () => {
        const { data } = await mount();

        expect(entryOf(data)).toMatchObject({ kind: 'cooking', step: { index: 0 } });
    });

    it('opens at the same step with the same lines ticked over the same storage', async () => {
        const first = await mount();
        await press(() => {
            first.result.current.tick(0);
        });
        await press(() => {
            first.result.current.next();
        });
        await press(() => {
            first.result.current.tick(0);
        });
        first.unmount();

        const { result } = await mount(STEPS, first.data);

        expect(result.current.place.position).toBe(2);
        expect(result.current.isTicked(0)).toBe(true);
        await press(() => {
            result.current.back();
        });
        expect(result.current.isTicked(0)).toBe(true);
        expect(result.current.isTicked(1)).toBe(false);
    });

    it('follows its step when the owner adds one before it, and unticks there', async () => {
        const first = await mount();
        await press(() => {
            first.result.current.next();
        });
        await press(() => {
            first.result.current.tick(0);
        });
        first.unmount();

        const { result } = await mount([{ stepNumber: 1, instruction: 'Wash your hands.' }, ...STEPS], first.data);

        expect(result.current.step.lines).toEqual(['Stir until golden.']);
        expect(result.current.isTicked(0)).toBe(true);
        await press(() => {
            result.current.untick(0);
        });
        expect(result.current.isTicked(0)).toBe(false);
    });

    it('drops the ticks of a step whose words changed', async () => {
        const first = await mount();
        await press(() => {
            first.result.current.tick(0);
        });
        first.unmount();

        const changed = [{ stepNumber: 1, instruction: 'Warm the butter. Add the leek.' }, ...STEPS.slice(1)];
        const { result } = await mount(changed, first.data);

        expect(result.current.isTicked(0)).toBe(false);
    });

    it('removes only its own entry at Finish, so the next cook starts at step 1', async () => {
        const other = await mount(STEPS, new Map(), 'rec_2');
        await press(() => {
            other.result.current.next();
        });
        other.unmount();
        const first = await mount(STEPS, other.data);
        await press(() => {
            first.result.current.next();
        });
        await press(() => {
            first.result.current.next();
        });
        await press(() => {
            first.result.current.next();
        });
        first.unmount();

        const again = await mount(STEPS, first.data);
        expect(again.result.current.place.position).toBe(1);
        again.unmount();
        const { result } = await mount(STEPS, first.data, 'rec_2');
        expect(result.current.place.position).toBe(2);
    });

    it('shows the step another screen moved the session to', async () => {
        const { result, kept } = await mount();
        await press(() => {
            result.current.next();
        });

        await act(async () => {
            await kept.dispatch({
                type: 'setStep',
                recipeId: 'rec_1',
                step: { index: 2, digest: stepDigest('Serve it hot.') },
            });
        });

        expect(result.current.place.position).toBe(3);
    });
});

describe('useCookingSession — the start', () => {
    it('keeps a tick on one of two steps with the same words, on that step only and through a reopen', async () => {
        const twins = [
            { stepNumber: 1, instruction: 'Stir well.' },
            { stepNumber: 2, instruction: 'Stir well.' },
        ];
        const first = await mount(twins);

        await settle(() => {
            first.result.current.tick(0);
        });
        expect(first.result.current.isTicked(0)).toBe(true);
        await settle(() => {
            first.result.current.next();
        });
        expect(first.result.current.isTicked(0)).toBe(false);
        first.unmount();

        const { result } = await mount(twins, first.data);
        await settle(() => {
            result.current.back();
        });

        expect(result.current.isTicked(0)).toBe(true);
    });

    it('moves on after the words of the open step changed and the recipe was opened again', async () => {
        const first = await mount();
        first.unmount();
        const reworded = STEPS.map((step) =>
            step.stepNumber === 1 ? { ...step, instruction: 'Warm the oil.' } : step,
        );

        const { result } = await mount(reworded, first.data);
        await settle(() => {
            result.current.next();
        });

        expect(result.current.place.position).toBe(2);
    });

    it('unticks and moves on in a tab that still has the old recipe, after another tab moved the step', async () => {
        const old = await mount();
        await settle(() => {
            old.result.current.next();
        });
        await settle(() => {
            old.result.current.tick(0);
        });
        const added = [{ stepNumber: 0, instruction: 'Wash your hands.' }, ...STEPS];
        const fresh = await mount(added, old.data);
        expect(fresh.result.current.place.position).toBe(3);
        expect(fresh.result.current.isTicked(0)).toBe(true);
        await act(() => old.kept.reread());
        expect(old.result.current.isTicked(0)).toBe(true);

        await settle(() => {
            old.result.current.untick(0);
        });

        expect(entryOf(old.data)?.lineTicks).toEqual([]);
        await settle(() => {
            old.result.current.next();
        });
        expect(old.result.current.place.position).toBe(3);
        await act(() => fresh.kept.reread());
        expect(fresh.result.current.isTicked(0)).toBe(false);
        expect(fresh.result.current.place.position).toBe(4);
        // The old tab's mark for its second step does not take the place of the new recipe's second step.
        expect(storedRecord(old.data).entries['rec_1'].marks).toEqual([
            { index: 1, digest: stepDigest('Heat the oil. Add the onion.') },
            { index: 1, digest: stepDigest('Stir until golden.') },
        ]);
    });

    it('starts over from step 1 when Cook it again is pressed before Finish has been written', async () => {
        let open: (() => void) | undefined;
        let held: Promise<void> | undefined = undefined;
        const { kept, data } = makeKeptStore(new Map(), { gate: () => held ?? Promise.resolve() });
        await kept.scope('user_1');
        const { result } = renderHook(() => useCookingSession({ recipeId: 'rec_1', steps: STEPS }), {
            wrapper: ({ children }) => <KeptSessionContext value={kept}>{children}</KeptSessionContext>,
        });
        await settle();
        await settle(() => {
            result.current.next();
        });
        await settle(() => {
            result.current.next();
        });
        held = new Promise((resolve) => {
            open = resolve;
        });

        await settle(() => {
            result.current.next();
        });
        await settle(() => {
            result.current.cookAgain();
        });
        expect(result.current.status).toBe('complete');
        await settle(() => open?.());

        expect(result.current.status).not.toBe('complete');
        expect(result.current.place.position).toBe(1);
        expect(entryOf(data)).toBeDefined();

        // A Finish queued behind the new start would delete the new session: the next walk ends only that one.
        for (let press = 0; press < 3; press++) {
            await settle(() => {
                result.current.next();
            });
        }

        expect(result.current.status).toBe('complete');
        expect(entryOf(data)).toBeUndefined();
    });

    it('is not complete until Next is pressed on the last step again, after a Back from it', async () => {
        const { result } = await mount();
        await settle(() => {
            result.current.next();
        });
        await settle(() => {
            result.current.next();
        });
        await settle(() => {
            result.current.back();
        });
        await settle(() => {
            result.current.next();
        });

        expect(result.current.status).not.toBe('complete');

        await settle(() => {
            result.current.next();
        });
        expect(result.current.status).toBe('complete');
    });

    it('walks a recipe with one step: not complete at the open, complete after one Next', async () => {
        const { result } = await mount([{ stepNumber: 1, instruction: 'Simmer the soup.' }]);

        expect(result.current.status).not.toBe('complete');

        await settle(() => {
            result.current.next();
        });
        expect(result.current.status).toBe('complete');
    });

    it('never draws the last cook’s step to the next cook on this device', async () => {
        const { kept, wrapper } = await makeKeptSession();
        const seen: { loading: boolean; position: number }[] = [];
        const { result } = renderHook(
            () => {
                const session = useCookingSession({ recipeId: 'rec_1', steps: STEPS });
                seen.push({ loading: session.loading, position: session.place.position });

                return session;
            },
            { wrapper },
        );
        await settle();
        await settle(() => {
            result.current.next();
        });
        expect(result.current.place.position).toBe(2);
        seen.length = 0;

        await settle(() => kept.scope('user_2'));

        expect(seen.filter((render) => !render.loading && render.position === 2)).toEqual([]);
        expect(result.current.place.position).toBe(1);
    });

    it('writes nothing on a tap after another screen ended the session, and keeps the last step shown', async () => {
        const { result, kept, data } = await mount();
        await press(() => {
            result.current.next();
        });
        await act(async () => {
            await kept.dispatch({ type: 'endSession', recipeId: 'rec_1' });
        });

        const stored = data.get(KEY);

        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.back();
        });

        expect(entryOf(data)).toBeUndefined();
        expect(data.get(KEY)).toBe(stored);
        expect(result.current.place.position).toBe(2);
    });

    it('keeps this tab’s step when another tab ends the session and the recipe page marks one', async () => {
        const { result, kept } = await mount();
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });

        await act(async () => {
            await kept.dispatch({ type: 'endSession', recipeId: 'rec_1' });
            await kept.dispatch({
                type: 'setPageStep',
                recipeId: 'rec_1',
                step: { index: 1, digest: stepDigest('Stir until golden.') },
            });
        });

        expect(result.current.place.position).toBe(3);
    });

    it('loads again when the same cook comes back after a sign-out that beat the first answer', async () => {
        const { kept, data, wrapper } = await makeKeptSession();
        const seen: { loading: boolean; written: boolean }[] = [];
        renderHook(
            () => {
                const session = useCookingSession({ recipeId: 'rec_1', steps: STEPS });
                seen.push({ loading: session.loading, written: entryOf(data) !== undefined });

                return session;
            },
            { wrapper },
        );
        await settle(() => kept.scope(null));
        seen.length = 0;

        await settle(() => kept.scope('user_1'));

        expect(seen.filter((render) => !render.loading && !render.written)).toEqual([]);
        expect(seen.at(-1)).toEqual({ loading: false, written: true });
    });

    it.each([
        ['there are no Web Locks', { locks: false }],
        ['storage refuses the write', { writes: false }],
    ])('still moves when %s', async (_name, faults) => {
        const { result } = await mount(STEPS, new Map(), 'rec_1', faults);

        await press(() => {
            result.current.next();
        });

        expect(result.current.place.position).toBe(2);
    });
});

describe('useCookingSession — on Done', () => {
    it('changes nothing on back() or next(): the status stays complete and the storage identical', async () => {
        const { result, data } = await mount();
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.next();
        });
        const stored = data.get(KEY);

        await press(() => {
            result.current.back();
        });
        await press(() => {
            result.current.next();
        });

        expect(result.current.status).toBe('complete');
        expect(data.get(KEY)).toBe(stored);
    });
});

describe('useCookingSession — opening (0003-qse S1, S2, S5)', () => {
    const DAY = 24 * 60 * 60 * 1000;

    // The store is ready first and the day passes afterwards, as in an app left open: its own load prunes nothing here.
    it.each([
        ['idle for 24 h less a millisecond opens the kept step', DAY - 1, 3],
        ['idle for exactly 24 h opens step 1 and never draws the old step', DAY, 1],
    ])('a session %s', async (_name, idle, position) => {
        const touched = new Date('2026-06-02T12:00:00.000Z');
        vi.useFakeTimers({ toFake: ['Date'], now: touched });
        const { wrapper } = await makeKeptSession(new Map([[KEY, serializedAt(2, touched.toISOString())]]));
        vi.setSystemTime(touched.getTime() + idle);
        const seen: { loading: boolean; position: number }[] = [];

        renderHook(
            () => {
                const session = useCookingSession({ recipeId: 'rec_1', steps: STEPS });
                seen.push({ loading: session.loading, position: session.place.position });
            },
            { wrapper },
        );
        await settle();

        expect(seen[0]?.loading).toBe(true);
        expect(new Set(seen.filter((render) => !render.loading).map((render) => render.position))).toEqual(
            new Set([position]),
        );
    });

    it('writes one entry at step 1, and opening again writes nothing and shows the kept step', async () => {
        const first = await mount();
        expect(Object.keys(storedRecord(first.data).entries)).toEqual(['rec_1']);
        first.unmount();
        const stored = first.data.get(KEY);

        const { result } = await mount(STEPS, first.data);

        expect(first.data.get(KEY)).toBe(stored);
        expect(result.current.place.position).toBe(1);
    });

    it('counts a tap made before the start has answered', async () => {
        const { wrapper } = await makeKeptSession();
        const { result } = renderHook(() => useCookingSession({ recipeId: 'rec_1', steps: STEPS }), { wrapper });
        expect(result.current.loading).toBe(true);

        await press(() => {
            result.current.next();
        });

        await waitFor(() => {
            expect(result.current.place.position).toBe(2);
        });
    });
});

describe('useCookingSession — an untick removes only its own line', () => {
    it('leaves the other ticked line of the same step', async () => {
        const { result, data } = await mount();
        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.tick(1);
        });
        await press(() => {
            result.current.untick(1);
        });

        expect(result.current.isTicked(0)).toBe(true);
        expect(result.current.isTicked(1)).toBe(false);
        expect(entryOf(data)?.lineTicks).toEqual([
            { stepIndex: 0, stepDigest: stepDigest('Heat the oil. Add the onion.'), lineIndex: 0 },
        ]);
    });

    it('leaves the same line number of another step', async () => {
        const { result } = await mount();
        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.next();
        });
        await press(() => {
            result.current.tick(0);
        });
        await press(() => {
            result.current.untick(0);
        });
        await press(() => {
            result.current.back();
        });

        expect(result.current.isTicked(0)).toBe(true);
    });
});
