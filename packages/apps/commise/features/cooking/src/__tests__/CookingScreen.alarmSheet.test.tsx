/**
 * The web alarm with two timers ringing. Real store, real provider. Mutation lens:
 * a close rule that runs, and moves focus, while another timer still rings fails a row here.
 */
import { stepDigestsOf, type RingingTimer, type TimerLabel } from '@kitchensink/cooking-core';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../__fixtures__/settleKept.js';
import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeRecipeIngredientView } from '../__fixtures__/makeRecipeIngredientView.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { CookingScreen } from '../CookingScreen.js';
import { createTimerStore } from '../timer/timerStore.js';

const STEPS = [
    { stepNumber: 1, instruction: 'Chop the onion.' },
    { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
];
const DIGESTS = stepDigestsOf(STEPS);

const ringing = (id: string, endedAt: number, label?: TimerLabel): RingingTimer => ({
    kind: 'ringing',
    id,
    run: 1,
    recipeId: 'r1',
    stepIndex: 1,
    stepDigest: DIGESTS[1] ?? '',
    ordinal: 1,
    label,
    origin: { kind: 'added' },
    durationMs: 60_000,
    endedAt,
});

async function mount(...timers: RingingTimer[]): Promise<void> {
    const { Wrapper } = makeCookingWrapper(createTimerStore({ timers, undo: undefined }));

    render(
        <CookingScreen
            read={{
                kind: 'ready',
                viewerIsOwner: true,
                recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
            }}
            recipeId="r1"
            onLeave={vi.fn()}
            onEdit={vi.fn()}
            onHome={vi.fn()}
        />,
        { wrapper: Wrapper },
    );
    await act(async () => {});
    await act(async () => {});
    await settle();
}

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('CookingScreen: two timers ringing', () => {
    it('keeps focus on Stop alarm when the first is stopped, and the dialog stays up', async () => {
        // A different label for the second ring, so a dialog keyed on its words would remount.
        await mount(ringing('a', 1), ringing('b', 2, { kind: 'typed', text: 'Rice' }));

        const stop = await screen.findByRole('button', { name: /^Stop alarm/u });
        const dialog = screen.getByRole('alertdialog');
        const focus = vi.spyOn(HTMLElement.prototype, 'focus');

        await settle(() => fireEvent.click(stop));

        const next = screen.getByRole('button', { name: /^Stop alarm/u });

        expect(screen.getByRole('alertdialog')).toBe(dialog);
        expect(document.activeElement).toBe(next);
        // Nothing outside the dialog took focus on the way: a close rule that ran for the first stop would have.
        expect(
            focus.mock.contexts.filter(
                (context) =>
                    context instanceof HTMLElement &&
                    context !== document.body &&
                    context.closest('[role="alertdialog"]') === null,
            ),
        ).toEqual([]);
    });

    it.each([/^Stop alarm/u, /^\+ 5 min/u])(
        'puts focus on the Ingredients sheet title when %s closes an alarm over the open sheet',
        async (control) => {
            // A narrow window: the Ingredients open as a sheet, which the alarm rings over.
            vi.stubGlobal('matchMedia', () => ({
                matches: false,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            }));
            vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
            const { Wrapper, store } = makeCookingWrapper();
            const disconnect = store.connect();

            render(
                <CookingScreen
                    read={{
                        kind: 'ready',
                        viewerIsOwner: true,
                        recipe: makeCookingRecipe({
                            id: 'r1',
                            status: RecipeStatus.PUBLISHED,
                            steps: STEPS,
                            ingredients: [makeRecipeIngredientView({ ingredientId: 'ing_flour', name: 'flour' })],
                        }),
                    }}
                    recipeId="r1"
                    onLeave={vi.fn()}
                    onEdit={vi.fn()}
                    onHome={vi.fn()}
                />,
                { wrapper: Wrapper },
            );
            await act(async () => {});
            await act(async () => {});
            await settle();
            await settle(() => fireEvent.click(screen.getByRole('button', { name: 'Ingredients' })));

            // The cook's focus is on the page itself, so the alarm's close finds it lost and the rule must choose.
            if (document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
            }

            act(() => {
                store.start({
                    recipeId: 'r1',
                    stepIndex: 1,
                    stepDigest: DIGESTS[1] ?? '',
                    label: undefined,
                    origin: { kind: 'added' },
                    durationMs: 60_000,
                });
            });
            act(() => {
                vi.advanceTimersByTime(120_000);
            });
            // Every element that takes focus from here on. A timer that runs on after + time has a control in the dock
            // behind the sheet, and a close rule that ignored the open sheet would send focus there.
            const focus = vi.spyOn(HTMLElement.prototype, 'focus');

            await settle(() => fireEvent.click(screen.getByRole('button', { name: control })));
            // Radix hands focus back from a timeout after the dialog unmounts.
            act(() => {
                vi.advanceTimersByTime(50);
            });

            // The sheet is still open under the alarm, so the cook returns to its title, never to the dock behind it.
            expect(screen.queryByRole('alertdialog', { name: /timer done/u })).toBeNull();
            expect(document.activeElement).toBe(screen.getByRole('heading', { name: /ingredient/iu }));
            expect(
                focus.mock.contexts
                    .filter((context): context is HTMLElement => context instanceof HTMLElement)
                    .filter(
                        (element) =>
                            element !== document.body &&
                            element.closest('[role="dialog"], [role="alertdialog"]') === null,
                    ),
            ).toEqual([]);
            disconnect();
        },
    );
});
