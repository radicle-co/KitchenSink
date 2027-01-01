/**
 * The timer section on the web cooking page: Start under the step, the section in the dock, the moves that close it, and
 * the Finish question (R31, AE18, AE45). Real store, real copy.
 *
 * Mutation lens: keep the section open over a new step, finish past a running timer, take the focus from the Undo on the
 * end screen, or let Back on the question move a step, and a row fails.
 */
import { KeptSessionContext } from '@commise/features-recipes/session';
import { stepDigestsOf } from '@kitchensink/cooking-core';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../__fixtures__/makeCookingRecipe.js';
import { makeCookingWrapper } from '../__fixtures__/makeCookingWrapper.js';
import { makeKeptStore } from '../__fixtures__/makeKeptStore.js';
import { settle } from '../__fixtures__/settleKept.js';
import { COOKING_STEP_FOCUS_ID } from '../cookingFocusIds.js';
import { AlarmSoundContext } from '../timer/alarmSound.js';
import { CookingScreen } from '../CookingScreen.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

const STEPS = [
    { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 2, instruction: 'Serve.' },
];

async function setup(steps = STEPS) {
    const { Wrapper, store } = makeCookingWrapper();
    const read = {
        kind: 'ready' as const,
        recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps }),
        viewerIsOwner: true,
    };

    render(<CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />, {
        wrapper: Wrapper,
    });
    await act(async () => {
        await Promise.resolve();
    });
    await settle();

    return { store };
}

const press = async (name: string | RegExp): Promise<void> => {
    await settle(() => fireEvent.click(screen.getByRole('button', { name })));
};

const button = (name: string | RegExp) => screen.queryByRole('button', { name });

const startAndNext = async (): Promise<void> => {
    await press('Start 20 min');
    await press(/^Next step, step 2/u);
};

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});

afterEach(() => {
    vi.useRealTimers();
});

describe('the step’s Start', () => {
    it('starts the timer, draws the closed bar, and stands as the started line', async () => {
        const { store } = await setup();

        await press('Start 20 min');

        expect(store.getSnapshot().timers).toHaveLength(1);
        expect(button('Start 20 min')).toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
        expect(document.activeElement?.textContent).toContain('20 min timer started');
    });
});

describe('a step with no words before the timed step', () => {
    it('gives the timer the digest of the step that was pressed, and that step says started', async () => {
        const steps = [
            { stepNumber: 1, instruction: '  ' },
            { ...STEPS[0]!, stepNumber: 2 },
        ];
        const { store } = await setup(steps);

        await press('Start 20 min');

        expect(store.getSnapshot().timers[0]).toMatchObject({ stepIndex: 0, stepDigest: stepDigestsOf(steps)[0] });
        expect(document.activeElement?.textContent).toContain('20 min timer started');
    });
});

describe('the open section on the page', () => {
    it('closes on Next step, and the focus goes to the new step', async () => {
        await setup();
        await press('Start 20 min');
        await press(/Open\.$/u);

        await press(/^Next step, step 2/u);

        expect(button('Close')).toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
        expect(document.activeElement?.id).toBe(COOKING_STEP_FOCUS_ID);
    });

    it('closes on Escape, with the focus on the closed bar', async () => {
        await setup();
        await press('Start 20 min');
        await press(/Open\.$/u);

        await settle(() => fireEvent.keyDown(screen.getByRole('button', { name: 'Close' }), { key: 'Escape' }));

        expect(button('Close')).toBeNull();
        expect(document.activeElement).toBe(button(/Open\.$/u));
    });
});

describe('a tap on the page while the section is open', () => {
    const LINES = [STEPS[0]!, { stepNumber: 2, instruction: 'Butter the dish. Serve.' }];

    const openOnStepTwo = async () => {
        const made = await setup(LINES);
        await startAndNext();
        await press(/Open\.$/u);

        return made;
    };

    it('closes it, and the tick box still ticks', async () => {
        await openOnStepTwo();

        await settle(() => fireEvent.click(screen.getByRole('checkbox', { name: 'Butter the dish.' })));

        expect(button('Close')).toBeNull();
        expect(screen.getByRole('checkbox', { name: 'Butter the dish.' }).getAttribute('aria-checked')).toBe('true');
    });

    it('does not close for a scroll', async () => {
        await openOnStepTwo();

        await settle(() => fireEvent.scroll(screen.getByRole('checkbox', { name: 'Serve.' })));

        expect(button('Close')).not.toBeNull();
    });
});

describe('Finish with a timer running', () => {
    const askToFinish = async (): Promise<{ store: Awaited<ReturnType<typeof setup>>['store'] }> => {
        const made = await setup();
        await startAndNext();
        await press(/^Finish/u);

        return made;
    };

    it('asks in place of the buttons; Back closes the question on the last step', async () => {
        await askToFinish();

        expect(screen.getByRole('heading', { name: '1 timer still running' })).toBe(document.activeElement);
        expect(button(/^Finish/u)).toBeNull();

        await press(/^Back/u);

        expect(button('Stop it')).toBeNull();
        expect(button(/^Finish/u)).not.toBeNull();
    });

    it('Keep it opens the end screen with the timer in the section', async () => {
        const { store } = await askToFinish();

        await press('Keep it');

        expect(store.getSnapshot().timers).toHaveLength(1);
        expect(button('Cook it again')).not.toBeNull();
        expect(button(/Open\.$/u)).not.toBeNull();
    });

    it('Stop it opens the end screen with no section', async () => {
        const { store } = await askToFinish();

        await press('Stop it');

        expect(store.getSnapshot().timers).toHaveLength(0);
        expect(button('Cook it again')).not.toBeNull();
        expect(button(/Open\.$/u)).toBeNull();
    });

    it('Cancel of the last timer opens the end screen under the Undo, which keeps the focus (AE45)', async () => {
        const { store } = await askToFinish();
        await press(/Open\.$/u);

        await press(/^Cancel .* timer$/u);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });

        expect(button('Cook it again')).not.toBeNull();
        expect(document.activeElement).toBe(button(/^Undo, /u));

        await press(/^Undo, /u);

        expect(store.getSnapshot().timers).toHaveLength(1);
        expect(button('Cook it again')).not.toBeNull();
    });
});

describe('the focus and the Undo across the end of the recipe', () => {
    /** The question stands on the last step, and the open section holds the Undo of a second timer. */
    const askWithUndo = async () => {
        const made = await setup();
        await startAndNext();
        act(() => {
            made.store.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: 'd',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 60_000,
            });
        });
        await press(/^Finish/u);
        await press(/Open\.$/u);
        await press(screen.getAllByRole('button', { name: /^Cancel .* timer$/u })[0]!.getAttribute('aria-label')!);

        return made;
    };

    it.each(['Keep it', 'Stop it'])('%s closes the section, and the focus goes to the end title', async (answer) => {
        const { store } = await askWithUndo();

        await press(answer);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });

        expect(button('Close')).toBeNull();
        expect(store.getSnapshot().undo).toEqual([]);
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: /done/u }));
    });

    it('Cook it again leaves no open section and no Undo behind', async () => {
        const { store } = await setup();
        await startAndNext();
        await press(/^Finish/u);
        await press('Keep it');
        await press(/Open\.$/u);
        await press(/^Cancel .* timer$/u);
        await settle(() => {
            vi.advanceTimersByTime(DONE_SETTLE_MS);
        });

        await press('Cook it again');

        expect(button('Close')).toBeNull();
        expect(store.getSnapshot().undo).toEqual([]);
    });
});

describe('the buttons while a timer comes and goes', () => {
    const ADDED = {
        recipeId: 'r1',
        stepIndex: 1,
        stepDigest: 'd',
        label: undefined,
        origin: { kind: 'added' },
        durationMs: 60_000,
    } as const;

    const room = (width: number, height: number): void => {
        vi.stubGlobal('innerWidth', width);
        vi.stubGlobal('innerHeight', height);
    };

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each([
        [390, 844],
        [844, 390],
        [1280, 800],
    ])('keeps Next step and its focus from another tab’s timer to its end, at %i by %i', async (width, height) => {
        room(width, height);
        const { store } = await setup();
        const next = screen.getByRole('button', { name: /^Next step/u });
        next.focus();
        let id: string | undefined;

        await settle(() => {
            id = store.start(ADDED);
        });

        expect(button(/Open\.$/u)).not.toBeNull();
        expect(screen.getByRole('button', { name: /^Next step/u })).toBe(next);
        expect(document.activeElement).toBe(next);

        await settle(() => store.command({ kind: 'stop', id: id!, run: 1 }));
        await settle(() => store.command({ kind: 'cancel', id: id!, run: 1 }));

        expect(screen.getByRole('button', { name: /^Next step/u })).toBe(next);
    });

    it.each([
        [844, 390],
        [667, 375],
    ])('leaves the focus where each press that opens or closes sends it, at %i by %i', async (width, height) => {
        room(width, height);
        await setup();
        await press('Start 20 min');

        await press(/Open\.$/u);
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: /timer/iu }));

        await press('Close');
        expect(document.activeElement).toBe(button(/Open\.$/u));

        await press(/Open\.$/u);
        await press(/^Next step, step 2/u);
        expect(document.activeElement?.id).toBe(COOKING_STEP_FOCUS_ID);
    });
});

describe('a timer that rings while the session loads (D101)', () => {
    it('is silent until the page has its Stop, then rings once', async () => {
        const { Wrapper, store } = makeCookingWrapper();
        const { kept } = makeKeptStore();
        const sound = { play: vi.fn(), stop: vi.fn(), prime: vi.fn() };
        const disconnect = store.connect();
        store.start({
            recipeId: 'r1',
            stepIndex: 0,
            stepDigest: 'd',
            label: undefined,
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
        const read = {
            kind: 'ready' as const,
            recipe: makeCookingRecipe({ id: 'r1', status: RecipeStatus.PUBLISHED, steps: STEPS }),
            viewerIsOwner: true,
        };
        render(
            <KeptSessionContext value={kept}>
                <AlarmSoundContext value={sound}>
                    <CookingScreen read={read} recipeId="r1" onLeave={vi.fn()} onEdit={vi.fn()} onHome={vi.fn()} />
                </AlarmSoundContext>
            </KeptSessionContext>,
            { wrapper: Wrapper },
        );
        await settle(() => vi.advanceTimersByTime(120_000));

        expect(sound.play).not.toHaveBeenCalled();

        await settle(() => kept.scope('user_test'));
        await settle();

        expect(button('Stop alarm')).not.toBeNull();
        expect(sound.play).toHaveBeenCalledOnce();
        disconnect();
    });
});

describe('the last row ends with no press, as another tab’s cancel leaves it', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const endUnderOpenSection = async (width: number, height: number, focused: () => HTMLElement) => {
        vi.stubGlobal('innerWidth', width);
        vi.stubGlobal('innerHeight', height);
        const { store } = await setup();
        let id = '';
        await settle(() => {
            id = store.start({
                recipeId: 'r1',
                stepIndex: 1,
                stepDigest: 'd',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 60_000,
            })!;
        });
        await press(/Open\.$/u);
        const before = focused();
        before.focus();
        expect(document.activeElement).toBe(before);

        await settle(() => {
            store.command({ kind: 'cancel', id, run: 1 });
            store.command({ kind: 'discardUndo', id });
        });

        expect(button('Close')).toBeNull();

        return before;
    };

    const next = () => screen.getByRole('button', { name: /^Next step/u });

    const SIZES = [
        [390, 844],
        [844, 390],
        [1280, 800],
    ] as const;

    it.each(SIZES)('does not drop the focus that was on Next step, at %i by %i', async (width, height) => {
        await endUnderOpenSection(width, height, next);

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });

    it.each(SIZES)('does not drop the focus that was on the heading, at %i by %i', async (width, height) => {
        await endUnderOpenSection(width, height, () => screen.getByRole('heading', { name: /timer/iu }));

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });

    it.each(SIZES)('leaves the focus that stood outside the dock, at %i by %i', async (width, height) => {
        const exit = await endUnderOpenSection(width, height, () =>
            screen.getByRole('button', { name: 'Exit cooking mode' }),
        );

        expect(document.activeElement).toBe(exit);
    });
});
