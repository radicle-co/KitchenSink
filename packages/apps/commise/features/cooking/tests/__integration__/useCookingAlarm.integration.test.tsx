/**
 * The alarm over the REAL timer provider, store, focus store and the screen's timer section, with a spy sound. Mutation lens: a play with no
 * alarm on screen (D101), a second play for one ring, no stop on Stop, +time that primes before it stops (the prime is
 * then a no-op), a ring that survives a change of cook, and a close that sends focus to the wrong control each fail a
 * row here.
 */
import { stepDigestsOf } from '@kitchensink/cooking-core';
import type { RingingTimer } from '@kitchensink/cooking-core';
import { LocaleProvider } from '@commise/i18n/react';
import { KeptSessionContext, type KeptSessionStore } from '@commise/features-recipes/session';
import { SnackbarHost } from '@commise/ui/snackbar';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import type { FC, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../../src/__fixtures__/makeCookingRecipe.js';
import { makeKeptStore } from '../../src/__fixtures__/makeKeptStore.js';
import { settle } from '../../src/__fixtures__/settleKept.js';
import type { CookingAlarmProps } from '../../src/alarm/cookingAlarmProps.js';
import { useCookingAlarm } from '../../src/alarm/useCookingAlarm.js';
import { ALARM_FOCUS_ID, COOKING_SHEET_TITLE_FOCUS_ID, timerPrimaryFocusId } from '../../src/cookingFocusIds.js';
import { AlarmSoundContext, type AlarmSound } from '../../src/timer/alarmSound.js';
import { NULL_COOKING_HINT } from '../../src/timerSection/hintContext.js';
import { TimerProvider } from '../../src/timer/TimerProvider.js';
import { TimerStoreContext } from '../../src/timer/timerContext.js';
import { createTimerStore } from '../../src/timer/timerStore.js';
import { useTimerStore } from '../../src/timer/useTimerStore.js';
import { TIMER_SECTION_FOCUS_ID, TIMER_START_FOCUS_ID } from '../../src/timerSection/timerFocusIds.js';
import { useCookingSectionScreen } from '../../src/useCookingSectionScreen.js';
import { useCookingSessionScreen } from '../../src/useCookingSessionScreen.js';

const RECIPE = makeCookingRecipe({
    id: 'rec_1',
    steps: [
        { stepNumber: 1, instruction: 'Chop the onion.' },
        { stepNumber: 2, instruction: 'Roast for 20 min.', timerSeconds: 1200 },
    ],
});

const MINUTE = 60_000;
const order: string[] = [];
let alarmShown = false;
const playedWithNoAlarm: number[] = [];
// The spies are named apart from the object, so a test reads each as a function and never as a method off `sound`.
const prime = vi.fn<AlarmSound['prime']>(() => {
    order.push('prime');
});
const play = vi.fn<AlarmSound['play']>(() => {
    order.push('play');

    if (!alarmShown) {
        playedWithNoAlarm.push(order.length);
    }
});
const stop = vi.fn<AlarmSound['stop']>(() => {
    order.push('stop');
});
const sound: AlarmSound = { prime, play, stop };

let subject: string | null = 'user_1';
let kept: KeptSessionStore;
const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <LocaleProvider locale="en">
        <KeptSessionContext value={kept}>
            <TimerProvider subject={subject} kept={kept} sound={sound} hint={NULL_COOKING_HINT}>
                <SnackbarHost>{children}</SnackbarHost>
            </TimerProvider>
        </KeptSessionContext>
    </LocaleProvider>
);

/** The focus store and the timer section, made as the session screen makes them. */
function useDock(recipe: typeof RECIPE) {
    const model = useCookingSessionScreen({ recipe, onLeave: () => undefined });

    return { ...useCookingSectionScreen(recipe, model), store: useTimerStore() };
}

/** Goes from step 1, where a session opens, to the timed step. */
const toTimedStep = async (forward: () => void): Promise<void> => {
    await settle();
    await settle(forward);
};

const mount = async (sheetOpen = false, recipe = RECIPE, sectionOpen = true) => {
    const view = renderHook(
        ({ open }: { open: boolean }) => {
            const dock = useDock(recipe);
            const alarm = useCookingAlarm({
                recipe,
                shown: true,
                sheetOpen: open,
                sectionOpen,
                focus: dock.focusStore,
                focusAfterGone: dock.focusAfterGone,
            });

            alarmShown = alarm !== undefined;

            return { dock, alarm };
        },
        { wrapper, initialProps: { open: sheetOpen } },
    );
    await toTimedStep(() => view.result.current.dock.goForward());

    return view;
};

/** Start the step's 20 minute timer and let it run out. */
const ring = (view: Awaited<ReturnType<typeof mount>>): void => {
    act(() => {
        view.result.current.dock.section.start();
    });
    act(() => {
        vi.advanceTimersByTime(20 * MINUTE + 1000);
    });
};

beforeEach(() => {
    vi.useFakeTimers();
    order.length = 0;
    playedWithNoAlarm.length = 0;
    prime.mockClear();
    play.mockClear();
    stop.mockClear();
    subject = 'user_1';
    kept = makeKeptStore().kept;
    void kept.scope('user_1');
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('useCookingAlarm over the real timer store', () => {
    it('shows no alarm and makes no sound while a timer only runs', async () => {
        const view = await mount();

        act(() => {
            view.result.current.dock.section.start();
        });

        expect(view.result.current.alarm).toBeUndefined();
        expect(play).not.toHaveBeenCalled();
    });

    it('keeps no clock running while nothing rings and no timer is started', async () => {
        await mount();

        expect(vi.getTimerCount()).toBe(0);
    });

    it('rings once, with the alarm on screen when the sound starts (D101)', async () => {
        const view = await mount();

        ring(view);

        expect(view.result.current.alarm?.headline).toBe('20 min timer done');
        expect(play).toHaveBeenCalledTimes(1);
        expect(playedWithNoAlarm).toEqual([]);
    });

    it('quotes the doneness sentence of the step that started the timer', async () => {
        const sentence = 'Roast for 20 minutes, until golden.';
        const view = await mount(
            false,
            makeCookingRecipe({
                id: 'rec_1',
                steps: [
                    { stepNumber: 1, instruction: 'Chop the onion.' },
                    { stepNumber: 2, instruction: sentence, timerSeconds: 1200 },
                ],
            }),
        );

        ring(view);

        expect(view.result.current.alarm?.body).toBe(`From the step: \u201c${sentence}\u201d`);
        expect(view.result.current.alarm?.groupLabel.startsWith('20 min timer done. ')).toBe(true);
        expect(view.result.current.alarm?.groupLabel).toContain(`From the step: \u201c${sentence}\u201d`);
    });

    it('moves the overline on from "just now" as the ring ages, with no other event', async () => {
        const view = await mount();

        ring(view);
        const first = view.result.current.alarm?.overline;

        act(() => {
            vi.advanceTimersByTime(MINUTE);
        });

        expect(first).toContain('just now');
        expect(view.result.current.alarm?.overline).toContain('rang 1 min ago');
    });

    it('Stop ends the ring and the sound, and itself asks for no focus (the dialog closing does)', async () => {
        const view = await mount();

        ring(view);
        const request = vi.spyOn(view.result.current.dock.focusStore, 'request');

        act(() => {
            view.result.current.alarm?.onStop();
        });

        expect(view.result.current.alarm).toBeUndefined();
        expect(stop).toHaveBeenCalledTimes(1);
        expect(request).not.toHaveBeenCalled();
    });

    describe('two timers ringing (the limit is 1 until S6, so the state is handed to the store)', () => {
        const ringing = (id: string, endedAt: number, stepDigest = id) =>
            ({
                kind: 'ringing',
                id,
                run: 1,
                recipeId: 'rec_1',
                stepIndex: 1,
                stepDigest,
                ordinal: 1,
                label: undefined,
                origin: { kind: 'added' },
                durationMs: MINUTE,
                endedAt,
            }) as const;

        const mountTwo = async (second: RingingTimer = ringing('b', 2), recipe = RECIPE) => {
            const store = createTimerStore({ timers: [ringing('a', 1), second], undo: [] });
            const twoWrapper = ({ children }: { readonly children: ReactNode }) => (
                <LocaleProvider locale="en">
                    <KeptSessionContext value={kept}>
                        <AlarmSoundContext value={sound}>
                            <TimerStoreContext value={store}>
                                <SnackbarHost>{children}</SnackbarHost>
                            </TimerStoreContext>
                        </AlarmSoundContext>
                    </KeptSessionContext>
                </LocaleProvider>
            );

            const view = renderHook(
                () => {
                    const dock = useDock(recipe);
                    const alarm = useCookingAlarm({
                        recipe,
                        shown: true,
                        sheetOpen: false,
                        sectionOpen: true,
                        focus: dock.focusStore,
                        focusAfterGone: dock.focusAfterGone,
                    });

                    alarmShown = alarm !== undefined;

                    return { dock, alarm };
                },
                { wrapper: twoWrapper },
            );
            await toTimedStep(() => view.result.current.dock.goForward());

            return view;
        };

        it.each([
            { name: '+ 5 min', call: 'onAddFive' },
            { name: '+ 10 min', call: 'onAddTen' },
            { name: 'Stop alarm', call: 'onStop' },
        ] as const)('$name on the first keeps the second ringing aloud', async ({ call }) => {
            const view = await mountTwo();

            expect(play).toHaveBeenCalledTimes(1);

            act(() => {
                view.result.current.alarm?.[call]();
            });

            expect(view.result.current.alarm).toBeDefined();
            expect(play).toHaveBeenCalledTimes(2);
            expect(order.at(-1)).toBe('play');
        });

        it('says nothing extra for the first ring, and the next ring in full, once per ring', async () => {
            // A timer of another recipe: the open recipe has no step for it, and the screen's rematch leaves it alone.
            const view = await mountTwo({ ...ringing('b', 2), recipeId: 'rec_2' });
            const first = view.result.current.alarm;

            expect(first?.announcement).toBe('');
            expect(first?.occurrence).toBe(0);

            act(() => {
                first?.onStop();
            });

            const next = view.result.current.alarm;

            expect(next?.occurrence).toBe(1);
            // No body: the second timer's step is not in the open recipe.
            expect(next?.announcement).toBe([next?.headline, next?.overline].join('. '));
        });

        it("adds the body to the next ring's announcement when it has one", async () => {
            const view = await mountTwo(ringing('b', 2, stepDigestsOf(RECIPE.steps)[1]));

            act(() => {
                view.result.current.alarm?.onStop();
            });

            const next = view.result.current.alarm;

            expect(next?.body).toBeDefined();
            expect(next?.announcement).toBe([next?.headline, next?.overline, next?.body].join('. '));
        });

        it("says the next ring's quoted sentence in its announcement", async () => {
            const sentence = 'Roast for 20 minutes, until golden.';
            const recipe = makeCookingRecipe({
                id: 'rec_1',
                steps: [
                    { stepNumber: 1, instruction: 'Chop the onion.' },
                    { stepNumber: 2, instruction: sentence, timerSeconds: 1200 },
                ],
            });
            const second = {
                ...ringing('b', 2, stepDigestsOf(recipe.steps)[1]),
                origin: { kind: 'offer', lineIndex: null },
            } as const;
            const view = await mountTwo(second, recipe);

            act(() => {
                view.result.current.alarm?.onStop();
            });

            const next = view.result.current.alarm;

            expect(next?.announcement).toBe(
                [next?.headline, next?.overline, `From the step: \u201c${sentence}\u201d`].join('. '),
            );
        });

        it('asks for no focus while another timer still rings', async () => {
            const view = await mountTwo();
            const request = vi.spyOn(view.result.current.dock.focusStore, 'request');

            act(() => {
                view.result.current.alarm?.onStop();
            });

            expect(request).not.toHaveBeenCalled();
        });

        it("asks what follows the stopped timer's own row, though another timer is still on the list", async () => {
            const view = await mountTwo();
            const lost = view.result.current.alarm?.onFocusLost;
            const request = vi.spyOn(view.result.current.dock.focusStore, 'request');

            act(() => {
                view.result.current.alarm?.onStop();
            });
            act(() => {
                lost?.();
            });

            // 'a' is gone, so its Pause is no target, whatever else the store still holds.
            expect(request).not.toHaveBeenCalledWith(timerPrimaryFocusId('a'));
        });
    });

    it("after Stop, the focus the dialog's closing asks for is what follows the gone row", async () => {
        const view = await mount();

        ring(view);
        const lost = view.result.current.alarm?.onFocusLost;

        act(() => {
            view.result.current.alarm?.onStop();
        });

        const request = vi.spyOn(view.result.current.dock.focusStore, 'request');

        act(() => {
            lost?.();
        });

        expect(request).toHaveBeenCalledWith(TIMER_START_FOCUS_ID);
    });

    it.each([
        { name: '+ 5 min', call: 'onAddFive', ms: 5 * MINUTE },
        { name: '+ 10 min', call: 'onAddTen', ms: 10 * MINUTE },
    ] as const)('$name stops, then primes inside the press, then adds the time', async ({ call, ms }) => {
        const view = await mount();

        ring(view);
        order.length = 0;

        act(() => {
            view.result.current.alarm?.[call]();
        });

        expect(order.slice(0, 2)).toEqual(['stop', 'prime']);
        expect(view.result.current.alarm).toBeUndefined();

        expect(view.result.current.dock.store.getSnapshot().timers).toMatchObject([{ kind: 'running' }]);
        expect(view.result.current.dock.section.view).toMatchObject({ kind: 'closed', bar: { kind: 'counting' } });
        act(() => {
            vi.advanceTimersByTime(ms - 1000);
        });
        expect(view.result.current.alarm).toBeUndefined();
        act(() => {
            vi.advanceTimersByTime(2000);
        });
        expect(view.result.current.alarm).toBeDefined();
    });

    it('asks for focus on Stop when it opens', async () => {
        const view = await mount();

        ring(view);
        const request = vi.spyOn(view.result.current.dock.focusStore, 'request');

        act(() => {
            view.result.current.alarm?.onShown();
        });

        expect(request).toHaveBeenCalledWith(ALARM_FOCUS_ID);
    });

    describe('where focus goes when the alarm closes with the cook nowhere', () => {
        it('after Stop: to what follows the row that is gone, never the dock', async () => {
            const view = await mount();

            ring(view);
            const request = vi.spyOn(view.result.current.dock.focusStore, 'request');
            const lost = view.result.current.alarm?.onFocusLost;

            act(() => {
                view.result.current.alarm?.onStop();
            });
            act(() => {
                lost?.();
            });

            expect(request).toHaveBeenCalledWith(TIMER_START_FOCUS_ID);
            expect(request).not.toHaveBeenCalledWith(expect.stringContaining('cooking-timer-primary'));
        });

        it('after + time: to the row Pause', async () => {
            const view = await mount();

            ring(view);
            const request = vi.spyOn(view.result.current.dock.focusStore, 'request');
            const lost = view.result.current.alarm?.onFocusLost;
            const id = view.result.current.alarm === undefined ? '' : timerIdOf(view);

            act(() => {
                view.result.current.alarm?.onAddFive();
            });
            act(() => {
                lost?.();
            });

            expect(request).toHaveBeenCalledWith(timerPrimaryFocusId(id));
        });

        it('after + time with the section closed: to the closed bar', async () => {
            const view = await mount(false, RECIPE, false);

            ring(view);
            const request = vi.spyOn(view.result.current.dock.focusStore, 'request');
            const lost = view.result.current.alarm?.onFocusLost;

            act(() => {
                view.result.current.alarm?.onAddFive();
            });
            act(() => {
                lost?.();
            });

            expect(request).toHaveBeenCalledWith(TIMER_SECTION_FOCUS_ID);
        });

        it('with a sheet open: to the sheet title, never the dock behind it', async () => {
            const view = await mount(true);

            ring(view);
            const request = vi.spyOn(view.result.current.dock.focusStore, 'request');
            const lost = view.result.current.alarm?.onFocusLost;

            act(() => {
                view.result.current.alarm?.onStop();
            });
            act(() => {
                lost?.();
            });

            expect(request).toHaveBeenCalledTimes(1);
            expect(request).toHaveBeenCalledWith(COOKING_SHEET_TITLE_FOCUS_ID);
        });
    });

    it('stops the sound when the cook changes while it rings', async () => {
        const view = await mount();

        ring(view);
        order.length = 0;
        subject = 'user_2';
        view.rerender({ open: false });

        expect(view.result.current.alarm).toBeUndefined();
        expect(order).toContain('stop');
    });

    it('stops when cooking mode is left, and rings again when it is entered with the timer still ringing', async () => {
        // The provider stays: the timer outlives the screen. Only the cooking screen comes and goes.
        let latest: { dock: ReturnType<typeof useDock>; alarm: CookingAlarmProps | undefined } | undefined;

        const Screen: FC = () => {
            const dock = useDock(RECIPE);
            const alarm = useCookingAlarm({
                recipe: RECIPE,
                shown: true,
                sheetOpen: false,
                sectionOpen: true,
                focus: dock.focusStore,
                focusAfterGone: dock.focusAfterGone,
            });

            alarmShown = alarm !== undefined;
            latest = { dock, alarm };

            return null;
        };

        const Root: FC<{ readonly inCooking: boolean }> = ({ inCooking }) => (inCooking ? <Screen /> : null);
        const view = render(<Root inCooking />, { wrapper });
        await toTimedStep(() => latest?.dock.goForward());

        act(() => {
            latest?.dock.section.start();
        });
        act(() => {
            vi.advanceTimersByTime(20 * MINUTE + 1000);
        });

        expect(latest?.alarm).toBeDefined();

        order.length = 0;
        view.rerender(<Root inCooking={false} />);

        expect(order).toEqual(['stop']);

        view.rerender(<Root inCooking />);

        expect(latest?.alarm).toBeDefined();
        expect(order.filter((step) => step === 'play')).toHaveLength(1);
        expect(playedWithNoAlarm).toEqual([]);
    });
});

/** The id of the one timer. */
function timerIdOf(view: Awaited<ReturnType<typeof mount>>): string {
    return view.result.current.dock.store.getSnapshot().timers[0]?.id ?? '';
}
