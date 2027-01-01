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
import type { TimerStore } from '../timer/timerStore.js';
import { staleTab } from '../timerSection/__fixtures__/makeStaleTab.js';
import { CookingScreen } from '../CookingScreen.js';
import { DONE_SETTLE_MS } from '../doneSettle.js';

const STEPS = [
    { stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    { stepNumber: 2, instruction: 'Serve.' },
];

async function setup(steps = STEPS, timers?: TimerStore) {
    const { Wrapper, store } = makeCookingWrapper(timers);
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

describe('a control that had the focus leaves the page with no press', () => {
    /** Keeps the focus event from the page, as a window that is not active does. */
    const silence = (event: Event): void => event.stopPropagation();

    afterEach(() => {
        window.removeEventListener('focusin', silence, true);
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const resize = async (width: number, height: number): Promise<void> => {
        vi.stubGlobal('innerWidth', width);
        vi.stubGlobal('innerHeight', height);
        await settle(() => window.dispatchEvent(new Event('resize')));
    };

    const timer = (durationMs = 60_000) => ({
        recipeId: 'r1',
        stepIndex: 1,
        stepDigest: 'd',
        label: undefined,
        origin: { kind: 'added' as const },
        durationMs,
    });

    const page = async (width = 390, height = 844, count = 1) => {
        vi.stubGlobal('innerWidth', width);
        vi.stubGlobal('innerHeight', height);
        const { store } = await setup();
        const ids: string[] = [];
        await settle(() => {
            for (let made = 0; made < count; made += 1) {
                ids.push(store.start(timer(60_000 * (made + 1)))!);
            }
        });
        const end = (id: string) =>
            settle(() => {
                store.command({ kind: 'cancel', id, run: 1 });
                store.command({ kind: 'discardUndo', id });
            });

        return { store, ids, end };
    };

    const focus = (control: HTMLElement | null): HTMLElement => {
        control!.focus();
        expect(document.activeElement).toBe(control);

        return control!;
    };

    const next = () => screen.getByRole('button', { name: /^Next step/u });
    const heading = () => screen.getByRole('heading', { name: /timer/iu });

    const SIZES = [
        [390, 844],
        [844, 390],
        [1280, 800],
    ] as const;

    it.each(SIZES)('keeps Next step when the last row goes, at %i by %i', async (width, height) => {
        const { ids, end } = await page(width, height);
        await press(/Open\.$/u);
        focus(next());

        await end(ids[0]!);

        expect(document.activeElement).toBe(next());
    });

    it.each(SIZES)('goes on from the heading when the last row goes, at %i by %i', async (width, height) => {
        const { ids, end } = await page(width, height);
        await press(/Open\.$/u);
        focus(heading());

        await end(ids[0]!);

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });

    it('goes on from the closed bar whose only timer goes', async () => {
        const { ids, end } = await page();
        focus(button(/Open\.$/u));

        await end(ids[0]!);

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });

    it('goes to the heading when a row goes and another stays, and Escape still closes', async () => {
        const { ids, end } = await page(390, 844, 2);
        await press(/Open\.$/u);
        focus(screen.getAllByRole('button', { name: /^Pause /u })[0]!);

        await end(ids[0]!);

        expect(document.activeElement).toBe(heading());

        await settle(() => fireEvent.keyDown(document.activeElement!, { key: 'Escape' }));

        expect(button('Close')).toBeNull();
    });

    it('goes on from the started line when its timer goes', async () => {
        const { store } = await setup();
        await press('Start 20 min');
        const { id } = store.getSnapshot().timers[0]!;

        await settle(() => {
            store.command({ kind: 'cancel', id, run: 1 });
            store.command({ kind: 'discardUndo', id });
        });

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });

    it('stays on the row’s Pause when a resize draws the dock again, both ways', async () => {
        await page(1280, 800);
        await press(/Open\.$/u);
        focus(button(/^Pause /u));

        await resize(844, 390);

        expect(document.activeElement).toBe(button(/^Pause /u));

        focus(button(/^Pause /u));
        await resize(390, 844);

        expect(document.activeElement).toBe(button(/^Pause /u));

        focus(button(/^Pause /u));
        await resize(1280, 800);

        expect(document.activeElement).toBe(button(/^Pause /u));
    });

    it('stays with the Finish question when a resize draws the dock again', async () => {
        await page(1280, 800);
        await press(/^Next step, step 2/u);
        await press(/^Finish/u);
        await press(/Open\.$/u);
        const keep = focus(button(/^Keep/u));

        await resize(390, 844);

        expect(keep.isConnected).toBe(false);
        expect(document.activeElement).toBe(screen.getByRole('heading', { name: /still running/u }));
    });

    it('goes back to Start when the record refuses the start late', async () => {
        const { one, other } = await staleTab();
        await setup(STEPS, one);
        await settle(other);

        await press('Start 20 min');

        expect(document.activeElement).toBe(button('Start 20 min'));
    });

    it('goes back to the row’s Undo when the record refuses it late', async () => {
        const { one, other } = await staleTab();
        await setup(STEPS, one);
        await press('Start 20 min');
        await press(/Open\.$/u);
        await press('Cancel Roast timer');
        await settle(other);
        const undo = focus(button(/^Undo, /u));

        await press(/^Undo, /u);

        // The press took the row to running and the refusal brought it back, so this is a new Undo.
        expect(undo.isConnected).toBe(false);
        expect(document.activeElement).toBe(button(/^Undo, /u));
    });

    it('keeps its claim in a window that is not active, which gets no focus event', async () => {
        const { ids, end } = await page(390, 844, 2);
        await press(/Open\.$/u);
        vi.spyOn(document, 'hasFocus').mockReturnValue(false);
        focus(screen.getAllByRole('button', { name: /^Pause /u })[0]!);
        window.addEventListener('focusin', silence, true);

        await end(ids[0]!);
        await end(ids[1]!);

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });

    it('takes the focus from nobody who stands outside the dock', async () => {
        const { ids, end } = await page();
        await press(/Open\.$/u);
        const exit = focus(screen.getByRole('button', { name: 'Exit cooking mode' }));

        await end(ids[0]!);

        expect(document.activeElement).toBe(exit);
    });

    it('moves nothing for a cook who clicked an empty place', async () => {
        const { ids, end } = await page();
        await press(/Open\.$/u);
        focus(heading()).blur();

        await end(ids[0]!);

        expect(document.activeElement).toBe(document.body);
    });

    it('still knows the control after a blur that leaves it active, as another window does', async () => {
        const { ids, end } = await page();
        await press(/Open\.$/u);
        fireEvent.blur(focus(heading()));

        await end(ids[0]!);

        expect([next(), button('Start 20 min')]).toContain(document.activeElement);
    });
});

describe('the end title on a small page (D215)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        document.documentElement.style.fontSize = '';
    });

    it('says the short words where the title with the count needs a second line', async () => {
        vi.stubGlobal('innerWidth', 320);
        vi.stubGlobal('innerHeight', 568);
        document.documentElement.style.fontSize = '32px';
        const steps = Array.from({ length: 12 }, (_, n) => ({ stepNumber: n + 1, instruction: 'Serve.' }));
        await setup(steps);

        for (let step = 1; step < 12; step += 1) {
            await press(/^Next step/u);
        }

        await press(/^Finish/u);

        expect(screen.queryByRole('heading', { name: 'All done' })).not.toBeNull();
    });
});

describe('the Finish question’s rows (D219)', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        document.documentElement.style.fontSize = '';
    });

    it.each([
        ['fills the rows, with no arrow, on a small page at large text', 320, 568, '32px', true, false],
        ['leaves one row, with Back’s arrow, on a phone', 390, 844, '16px', false, true],
    ])('%s', async (_, width, height, font, fills, arrow) => {
        vi.stubGlobal('innerWidth', width);
        vi.stubGlobal('innerHeight', height);
        document.documentElement.style.fontSize = font;
        await setup();
        await startAndNext();

        await press(/^Finish/u);

        const back = screen.getByRole('button', { name: 'Back' });

        expect(back.className.split(' ').includes('w-full')).toBe(fills);
        expect(back.querySelector('.lucide-chevron-left') !== null).toBe(arrow);
    });
});
