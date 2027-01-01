import { KeptSessionContext } from '@commise/features-recipes/session';
import { LocaleProvider } from '@commise/i18n/react';
import { RecipeStatus } from '@kitchensink/recipe-core';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { settle } from '../../src/__fixtures__/settleKept.js';
import { makeKeptStore } from '../../src/__fixtures__/makeKeptStore.js';
import { makeCookingRecipe } from '../../src/__fixtures__/makeCookingRecipe.js';
import type { CookingRecipe } from '../../src/cookingViewProps.js';
import { DONE_SETTLE_MS } from '../../src/doneSettle.js';
import { NULL_ALARM_SOUND } from '../../src/timer/alarmSound.js';
import { TimerProvider } from '../../src/timer/TimerProvider.js';
import { useCookingTimers } from '../../src/timer/useCookingTimers.js';
import { useHoldingTimer } from '../../src/timer/useHoldingTimer.js';
import { useCookingSessionScreen } from '../../src/useCookingSessionScreen.js';

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

/**
 * The session screen model over everything real: the locale provider and the resolved cooking messages, the session
 * hook over cooking-core's real reducers and splitter, the step view model, and the real keep-awake adapter. Only the
 * browser's wake lock is stood in for. Steps 1, 2 and 4 have text; step 3 is blank and skipped, so the cook walks three
 * steps and step 1 has two lines.
 */
const RECIPE: CookingRecipe = makeCookingRecipe({
    id: 'rec_1',
    title: 'Weeknight roast',
    status: RecipeStatus.PUBLISHED,
    steps: [
        { stepNumber: 1, instruction: 'Heat the oil. Add the onion.' },
        { stepNumber: 2, instruction: 'Stir until golden.' },
        { stepNumber: 3, instruction: '   ' },
        { stepNumber: 4, instruction: 'Serve it hot.' },
    ],
});

/** The locale over a kept store of its own, scoped to the cook. */
const makeWrapper = (kept = makeKeptStore().kept) => {
    void kept.scope('user_1');

    return function Wrapper({ children }: { readonly children: ReactNode }) {
        return (
            <LocaleProvider locale="en">
                <KeptSessionContext value={kept}>{children}</KeptSessionContext>
            </LocaleProvider>
        );
    };
};

/** The same, with a real timer provider over the same kept store, for the rows that read the timers. */
const makeTimerWrapper = () => {
    const { kept } = makeKeptStore();
    const Session = makeWrapper(kept);

    return function TimerWrapper({ children }: { readonly children: ReactNode }) {
        return (
            <Session>
                <TimerProvider subject="user_1" kept={kept} sound={NULL_ALARM_SOUND}>
                    {children}
                </TimerProvider>
            </Session>
        );
    };
};

const mount = async (recipe = RECIPE, onLeave = vi.fn()) => {
    const view = renderHook(() => useCookingSessionScreen({ recipe, onLeave }), { wrapper: makeWrapper() });
    await settle();

    return { onLeave, ...view };
};

describe('useCookingSessionScreen over the real session, copy and wake lock', () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ released: false, release }));

    beforeEach(() => {
        release.mockClear();
        request.mockClear();
        Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
        // The adapter needs a secure context; jsdom's default page is not one.
        Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    });

    afterEach(() => {
        Reflect.deleteProperty(navigator, 'wakeLock');
        Reflect.deleteProperty(window, 'isSecureContext');
    });

    it('opens on step 1 of 3 with nothing announced, and Back on step 1 leaves', async () => {
        const { result, onLeave } = await mount();

        expect(result.current.place).toBe('Step 1 of 3');
        expect(result.current.announcement).toBe('');
        expect(result.current.nav.back.a11yName).toBe('Back to the recipe');

        await settle(() => {
            result.current.goBack();
        });

        expect(onLeave).toHaveBeenCalledTimes(1);
        expect(result.current.moves).toBe(0);
    });

    it('announces the step the cook reaches, however late the storage answers, and never the one left', async () => {
        let open: (() => void) | undefined;
        let held: Promise<void> | undefined = undefined;
        const { kept } = makeKeptStore(new Map(), { gate: () => held ?? Promise.resolve() });
        const view = renderHook(() => useCookingSessionScreen({ recipe: RECIPE, onLeave: vi.fn() }), {
            wrapper: makeWrapper(kept),
        });
        await settle();
        held = new Promise((resolve) => {
            open = resolve;
        });

        await settle(() => {
            view.result.current.goForward();
        });
        expect(view.result.current.moves).toBe(0);
        expect(view.result.current.announcement).toBe('');

        await settle(() => open?.());
        expect(view.result.current.moves).toBe(1);
        expect(view.result.current.announcement).toBe('Step 2 of 3. Stir until golden.');
    });

    it('opens on the kept step with no move counted and nothing announced', async () => {
        const data = new Map<string, string>();
        const first = renderHook(() => useCookingSessionScreen({ recipe: RECIPE, onLeave: vi.fn() }), {
            wrapper: makeWrapper(makeKeptStore(data).kept),
        });
        await settle();
        await settle(() => {
            first.result.current.goForward();
        });
        await settle(() => {
            first.result.current.goForward();
        });
        first.unmount();

        const { result } = renderHook(() => useCookingSessionScreen({ recipe: RECIPE, onLeave: vi.fn() }), {
            wrapper: makeWrapper(makeKeptStore(data).kept),
        });
        await settle();

        expect(result.current.place).toMatch(/^Step\s3\sof\s3$/u);
        expect(result.current.moves).toBe(0);
        expect(result.current.announcement).toBe('');
    });

    it('announces a move once, and a tick afterwards changes nothing it says', async () => {
        const { result } = await mount();

        await settle(() => {
            result.current.goForward();
        });
        expect(result.current.announcement).toBe('Step 2 of 3. Stir until golden.');

        await settle(() => result.current.step.focus?.onToggle());

        expect(result.current.step.ticked?.summary).toBe('You ticked 1 line');
        expect(result.current.announcement).toBe('Step 2 of 3. Stir until golden.');
        expect(result.current.moves).toBe(1);
    });

    // Done ignores a press for DONE_SETTLE_MS after it appears (S24, D15), so this test steps a fake clock past it: a
    // press before then is ignored, which the first assertion below proves.
    it('holds the wake lock while cooking, lets go on Done with the plural title, and holds again on Cook again', async () => {
        vi.useFakeTimers();
        const { result } = await mount();
        await act(() => Promise.resolve());
        expect(request).toHaveBeenCalledTimes(1);

        await settle(() => {
            result.current.goForward();
        });
        await settle(() => {
            result.current.goForward();
        });
        await settle(() => {
            result.current.goForward();
        });
        await act(() => Promise.resolve());

        expect(result.current.done?.title).toBe('All 3 steps done');
        expect(result.current.done?.enjoy).toBe('Weeknight roast. Enjoy it.');
        expect(result.current.done?.screenNote).toBe('The screen can turn off again.');
        expect(release).toHaveBeenCalledTimes(1);

        await settle(() => result.current.done?.cookAgain.onPress());
        expect(result.current.done, 'a press inside the settle is ignored').not.toBeNull();

        await act(async () => vi.advanceTimersByTimeAsync(DONE_SETTLE_MS));
        await settle(() => result.current.done?.cookAgain.onPress());
        await act(() => Promise.resolve());

        expect(result.current.done).toBeNull();
        expect(result.current.announcement).toBe('Step 1 of 3. Heat the oil.');
        expect(request).toHaveBeenCalledTimes(2);
    });

    it('titles a one-step recipe "All done"', async () => {
        const { result } = await mount({ ...RECIPE, steps: [{ stepNumber: 1, instruction: 'Simmer the soup.' }] });

        await settle(() => {
            result.current.goForward();
        });

        expect(result.current.done?.title).toBe('All done');
    });
});

/**
 * S3a.U3 case 9 (R12a): a timer belongs to the cook's device session, not to the cooking screen. Finish and
 * "Cook it again" leave a running, a paused and a ringing timer as they were, during the Done settle and after it.
 */
describe('a timer across Finish and Cook it again', () => {
    const STEP = {
        recipeId: 'rec_1',
        stepIndex: 0,
        stepDigest: 's1:0000000d',
        label: undefined,
        origin: { kind: 'added' },
    } as const;

    afterEach(() => {
        Reflect.deleteProperty(navigator, 'wakeLock');
    });

    it.each([
        [
            'running',
            (timers: ReturnType<typeof useCookingTimers>) => timers.start({ ...STEP, durationMs: 90 * 60_000 }),
        ],
        [
            'paused',
            (timers: ReturnType<typeof useCookingTimers>) => {
                const id = timers.start({ ...STEP, durationMs: 90 * 60_000 }) ?? '';

                timers.command({ kind: 'pause', id, run: 1 });
            },
        ],
        ['ringing', (timers: ReturnType<typeof useCookingTimers>) => timers.start({ ...STEP, durationMs: 5_000 })],
    ])('leaves a %s timer as it was, in the settle window and after it', async (kind, begin) => {
        vi.useFakeTimers();
        const { result } = renderHook(
            () => ({
                screen: useCookingSessionScreen({ recipe: RECIPE, onLeave: vi.fn() }),
                timers: useCookingTimers(),
            }),
            { wrapper: makeTimerWrapper() },
        );
        await settle();

        await settle(() => {
            begin(result.current.timers);
        });

        if (kind === 'ringing') {
            await act(async () => vi.advanceTimersByTimeAsync(5_000));
        }

        const before = result.current.timers.order;

        expect(before).toHaveLength(1);
        await settle(() => {
            result.current.screen.goForward();
        });
        await settle(() => {
            result.current.screen.goForward();
        });
        await settle(() => {
            result.current.screen.goForward();
        });
        await settle(() => {
            result.current.screen.done?.cookAgain.onPress();
        });

        expect(result.current.timers.order, 'inside the settle').toEqual(before);

        await act(async () => vi.advanceTimersByTimeAsync(DONE_SETTLE_MS));
        await settle(() => {
            result.current.screen.done?.cookAgain.onPress();
        });

        expect(result.current.screen.done).toBeNull();
        expect(result.current.timers.order, 'after the settle').toEqual(before);
    });
});

/**
 * S3a.U4 (R12a): a timer that counts down keeps the screen on after Done, and Done says so. The real timer store, the
 * real session, the real holding-timer read and the real wake-lock adapter meet here; only the browser's wake lock is
 * stood in for. Mutation lens: a hold that ignores the timer releases on Done, and one that ignores a pause never
 * lets go.
 */
describe('the screen-on hold while a timer runs, over the real timer store and wake lock', () => {
    const release = vi.fn(() => Promise.resolve());
    const request = vi.fn(() => Promise.resolve({ released: false, release }));

    beforeEach(() => {
        release.mockClear();
        request.mockClear();
        Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
        Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    });

    afterEach(() => {
        Reflect.deleteProperty(navigator, 'wakeLock');
        Reflect.deleteProperty(window, 'isSecureContext');
    });

    const mountOnDone = async () => {
        vi.useFakeTimers();
        const view = renderHook(
            () => ({
                screen: useCookingSessionScreen({ recipe: RECIPE, onLeave: vi.fn(), holding: useHoldingTimer() }),
                timers: useCookingTimers(),
            }),
            { wrapper: makeTimerWrapper() },
        );
        await settle();
        let id = '';

        await settle(() => {
            id =
                view.result.current.timers.start({
                    recipeId: 'rec_1',
                    stepIndex: 0,
                    stepDigest: 's1:0000000d',
                    label: undefined,
                    origin: { kind: 'added' },
                    durationMs: 90 * 60_000,
                }) ?? '';
        });

        for (let moves = 0; moves < 3; moves += 1) {
            await settle(() => {
                view.result.current.screen.goForward();
            });
        }

        await settle(() => Promise.resolve());

        return { ...view, id };
    };

    it('keeps the lock on Done while a timer runs, and Done names the timer', async () => {
        const { result } = await mountOnDone();

        expect(result.current.screen.done).not.toBeNull();
        expect(release).not.toHaveBeenCalled();
        expect(result.current.screen.done?.screenNote).toBe('The screen stays on until your Step\u00a01 timer ends.');
    });

    it('lets the lock go and says the screen can turn off once the timer is paused', async () => {
        const { result, id } = await mountOnDone();

        // Two holds, the screen's and the provider's (0002-U7awake): a pause lets go of both.
        expect(request).toHaveBeenCalledTimes(2);
        expect(release).not.toHaveBeenCalled();

        await settle(() => {
            result.current.timers.command({ kind: 'pause', id, run: 1 });
        });
        await settle(() => Promise.resolve());

        expect(request).toHaveBeenCalledTimes(2);
        expect(release).toHaveBeenCalledTimes(2);
        expect(result.current.screen.done?.screenNote).toBe('The screen can turn off again.');
    });
});
