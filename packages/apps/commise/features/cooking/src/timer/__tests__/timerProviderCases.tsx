import { KEPT_KEY_PREFIX, type KeptSessionStore } from '@commise/features-recipes/session';
import { useKeepAwake } from '@commise/ui/keep-awake';
import { focusManager } from '@tanstack/react-query';
import { act, render, renderHook } from '@testing-library/react';
import { StrictMode, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';

import { makeKeptStore } from '../../__fixtures__/makeKeptStore.js';
import { NULL_ALARM_SOUND, useAlarmSound, type AlarmSound } from '../alarmSound.js';
import { NULL_COOKING_HINT, useCookingHint } from '../../timerSection/hintContext.js';
import type { CookingHintRecord } from '../../timerSection/hintRecord.js';
import { TimerProvider } from '../TimerProvider.js';
import { useCookingTimers } from '../useCookingTimers.js';

const STEP = {
    recipeId: 'roast',
    stepIndex: 2,
    stepDigest: 's1:0000000d',
    label: undefined,
    origin: { kind: 'added' },
} as const;
const MINUTE = 60_000;

/** What the probe last read: the hook's value in the newest render. */
interface Mounted {
    readonly timers: () => ReturnType<typeof useCookingTimers>;
    /** The sound a descendant reads through `useAlarmSound`. */
    readonly sound: () => AlarmSound;
    /** The hint record a descendant reads through `useCookingHint`. */
    readonly hint: () => CookingHintRecord;
    readonly rerender: (subject: string | null | undefined) => void;
    readonly unmount: () => void;
}

/** Mounts a probe of the hook under a provider whose cook the test can change. */
function mount(
    subject: string | null | undefined,
    strict = false,
    kept: KeptSessionStore = makeKeptStore().kept,
    given: AlarmSound = NULL_ALARM_SOUND,
    record: CookingHintRecord = NULL_COOKING_HINT,
): Mounted {
    let read: ReturnType<typeof useCookingTimers> | undefined;
    let heard: AlarmSound | undefined;

    let flag: CookingHintRecord | undefined;

    const Probe = (): null => {
        read = useCookingTimers();
        heard = useAlarmSound();
        flag = useCookingHint();

        return null;
    };

    const tree = (cook: string | null | undefined): ReactElement => {
        const inner = (
            <TimerProvider subject={cook} kept={kept} sound={given} hint={record}>
                <Probe />
            </TimerProvider>
        );

        return strict ? <StrictMode>{inner}</StrictMode> : inner;
    };

    const view = render(tree(subject));

    return {
        timers: () => {
            if (read === undefined) {
                throw new Error('The probe has not rendered.');
            }

            return read;
        },
        sound: () => {
            if (heard === undefined) {
                throw new Error('The probe has not rendered.');
            }

            return heard;
        },
        hint: () => {
            if (flag === undefined) {
                throw new Error('The probe has not rendered.');
            }

            return flag;
        },
        rerender: (cook) => {
            view.rerender(tree(cook));
        },
        unmount: view.unmount,
    };
}

/**
 * The provider's cases, shared by the web and the native test files (the provider is plain React, so both run the same
 * body under their own config). The hook reads the one store the provider makes.
 *
 * @param holds - How many screen-on holds the platform has now (wake locks on web, keep-awake tags on native).
 */
export function timerProviderCases(holds: () => number): void {
    it('gives the hook one store across re-renders', () => {
        const view = mount('A');

        act(() => {
            view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
        });
        view.rerender('A');

        expect(view.timers().order).toHaveLength(1);
        expect(view.timers().alarmQueue).toEqual([]);
    });

    it('writes a started timer through to the kept record it was given', async () => {
        const { kept, data } = makeKeptStore();
        const view = mount('A', false, kept);

        await act(async () => {
            await kept.scope('A');
        });
        await act(async () => {
            view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
            await Promise.resolve();
        });
        await vi.waitFor(() => {
            expect(data.get(`${KEPT_KEY_PREFIX}A`)).toContain('"origin":{"kind":"added"}');
        });
    });

    it('names the held Undo timer after a cancel', () => {
        const view = mount('A');
        let id: string | undefined;

        act(() => {
            id = view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
        });
        act(() => {
            view.timers().command({ kind: 'cancel', id: id ?? '', run: 1 });
        });

        expect(id).toBeDefined();
        expect(view.timers().order).toEqual([{ kind: 'held', id }]);
    });

    it('clears the timers when the cook changes, in the same commit', () => {
        const view = mount('A');

        act(() => {
            view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
        });
        expect(view.timers().order).toHaveLength(1);

        view.rerender('B');

        // The order holds the live rows and the held Undo slots, so empty means neither.
        expect(view.timers().order).toEqual([]);
    });

    it('keeps the timers while Clerk is loading (undefined) and for a first signed-out value', () => {
        const view = mount('A');

        act(() => {
            view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
        });
        view.rerender(undefined);

        expect(view.timers().order).toHaveLength(1);
    });

    it('hears the app come to the front once under StrictMode, and not after it unmounts', () => {
        vi.useFakeTimers({ now: Date.parse('2026-11-20T10:00:00.000Z') });
        focusManager.setFocused(false);

        try {
            const view = mount('A', true);

            act(() => {
                view.timers().start({ ...STEP, durationMs: 5_000 });
            });
            vi.setSystemTime(Date.now() + MINUTE);
            act(() => {
                focusManager.setFocused(true);
            });

            expect(view.timers().alarmQueue).toHaveLength(1);

            view.unmount();

            expect(vi.getTimerCount()).toBe(0);
        } finally {
            vi.useRealTimers();
            focusManager.setFocused();
        }
    });

    it('gives descendants the sound it was given', () => {
        const given: AlarmSound = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };

        expect(mount('A', false, makeKeptStore().kept, given).sound()).toBe(given);
    });

    it('gives descendants the hint record it was given', () => {
        const given: CookingHintRecord = { wasShown: vi.fn(), markShown: vi.fn() };

        expect(mount('A', false, makeKeptStore().kept, NULL_ALARM_SOUND, given).hint()).toBe(given);
    });

    it('never plays or stops the sound by itself when a timer ends; ringing is the alarm surface’s job', () => {
        const play = vi.fn();
        const stop = vi.fn();
        const given: AlarmSound = { prime: vi.fn(), play, stop };

        vi.useFakeTimers({ now: Date.parse('2026-11-20T10:00:00.000Z') });
        focusManager.setFocused(false);

        try {
            const view = mount('A', false, makeKeptStore().kept, given);

            act(() => {
                view.timers().start({ ...STEP, durationMs: 5_000 });
            });
            vi.setSystemTime(Date.now() + MINUTE);
            act(() => {
                focusManager.setFocused(true);
            });

            expect(view.timers().alarmQueue).toHaveLength(1);
            expect(play).not.toHaveBeenCalled();
            expect(stop).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
            focusManager.setFocused();
        }
    });

    it('holds the screen on while a timer counts down, and lets go when it is paused', async () => {
        const view = mount('A');
        let id = '';

        expect(holds()).toBe(0);

        await act(async () => {
            id = view.timers().start({ ...STEP, durationMs: 5 * MINUTE }) ?? '';
            await Promise.resolve();
        });

        expect(holds()).toBe(1);

        await act(async () => {
            view.timers().command({ kind: 'pause', id, run: 1 });
            await Promise.resolve();
        });

        expect(holds()).toBe(0);
    });

    // Ringing holds only in cooking mode, by the screen's own hold: no other page can stop the alarm yet.
    it('lets go when the timer rings outside cooking mode', async () => {
        vi.useFakeTimers({ now: Date.parse('2026-11-20T10:00:00.000Z') });
        focusManager.setFocused(false);

        try {
            const view = mount('A');
            await act(async () => {
                view.timers().start({ ...STEP, durationMs: 5_000 });
                await Promise.resolve();
            });
            expect(holds()).toBe(1);

            vi.setSystemTime(Date.now() + MINUTE);
            await act(async () => {
                focusManager.setFocused(true);
                await Promise.resolve();
            });

            expect(view.timers().alarmQueue).toHaveLength(1);
            expect(holds()).toBe(0);
        } finally {
            vi.useRealTimers();
            focusManager.setFocused();
        }
    });

    // No cook can start a second timer today (`TIMER_LIMIT`), but a kept record loads every timer it holds.
    it('keeps one hold for a kept record with one timer ringing and a second still running', async () => {
        vi.useFakeTimers({ now: Date.parse('2026-11-20T10:00:00.000Z') });
        focusManager.setFocused(false);

        const { kept, data } = makeKeptStore();
        const timer = {
            recipeId: 'roast',
            stepIndex: 2,
            stepDigest: 's1:0000000d',
            run: 1,
            durationMs: 10 * MINUTE,
            state: 'running',
            origin: { kind: 'added' },
        };

        data.set(
            `${KEPT_KEY_PREFIX}A`,
            JSON.stringify({
                v: 2,
                rev: 1,
                entries: {},
                timers: [
                    {
                        ...timer,
                        id: '01900000-0000-7000-8000-000000000001',
                        ordinal: 1,
                        endsAt: new Date(Date.now() + 5_000).toISOString(),
                    },
                    {
                        ...timer,
                        id: '01900000-0000-7000-8000-000000000002',
                        ordinal: 2,
                        endsAt: new Date(Date.now() + 10 * MINUTE).toISOString(),
                    },
                ],
            }),
        );

        try {
            const view = mount('A', false, kept);

            await act(async () => {
                await kept.scope('A');
                await vi.advanceTimersByTimeAsync(0);
            });

            expect(view.timers().order).toHaveLength(2);

            vi.setSystemTime(Date.now() + MINUTE);
            await act(async () => {
                focusManager.setFocused(true);
                await Promise.resolve();
            });

            expect(view.timers().alarmQueue).toHaveLength(1);
            expect(holds()).toBe(1);
        } finally {
            vi.useRealTimers();
            focusManager.setFocused();
        }
    });

    it('lets go when the cook signs out', async () => {
        const view = mount('A');

        await act(async () => {
            view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
            await Promise.resolve();
        });
        expect(holds()).toBe(1);

        await act(async () => {
            view.rerender(null);
            await Promise.resolve();
        });

        expect(holds()).toBe(0);
    });

    it('keeps its own hold when another screen-on holder lets go', async () => {
        const Other = (): null => {
            useKeepAwake(true);

            return null;
        };

        const view = mount('A');

        await act(async () => {
            view.timers().start({ ...STEP, durationMs: 5 * MINUTE });
            await Promise.resolve();
        });

        const other = render(<Other />);

        await act(async () => {
            await Promise.resolve();
        });
        expect(holds()).toBe(2);

        await act(async () => {
            other.unmount();
            await Promise.resolve();
        });

        expect(holds()).toBe(1);
    });

    it('throws a plain error when the hook is read outside the provider', () => {
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);

        expect(() => renderHook(() => useCookingTimers())).toThrow(/TimerProvider/);
        quiet.mockRestore();
    });
}
