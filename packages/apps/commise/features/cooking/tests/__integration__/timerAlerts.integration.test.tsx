/**
 * The phone alerts over the REAL kept store, timer store, provider and alarm hook; only the phone, the app state and the
 * clock are stood in for. Mutation lens: an `alerted` sent a turn late (the app sounds for a timer the phone already
 * told), an `alertMissed` that tells a second `ended`, and a record that keeps `ringing` each fail a row here.
 */
import { LocaleProvider } from '@commise/i18n/react';
import { SnackbarHost } from '@commise/ui/snackbar';
import { activeTimerOf } from '@commise/features-recipes/session';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeCookingRecipe } from '../../src/__fixtures__/makeCookingRecipe.js';
import { makeKeptStore } from '../../src/__fixtures__/makeKeptStore.js';
import { useCookingAlarm } from '../../src/alarm/useCookingAlarm.js';
import { cookingMessages } from '../../src/messages.js';
import type { AlarmSound } from '../../src/timer/alarmSound.js';
import { TimerProvider } from '../../src/timer/TimerProvider.js';
import { useTimerStore } from '../../src/timer/useTimerStore.js';
import { makeFakeAlertPhone } from '../../src/timerAlerts/__fixtures__/makeFakeAlertPhone.js';
import { alertSessionOf } from '../../src/timerAlerts/alertSessionOf.js';
import { createTimerAlerts } from '../../src/timerAlerts/createTimerAlerts.js';
import { useCookingSessionDock } from '../../src/useCookingSessionDock.js';

const RECIPE = makeCookingRecipe({
    id: 'rec_1',
    steps: [{ stepNumber: 1, instruction: 'Roast for 20 min.', timerSeconds: 1200 }],
});
const PAST_THE_END = 20 * 60_000 + 1000;

const play = vi.fn<AlarmSound['play']>();
const sound: AlarmSound = { prime: () => undefined, play, stop: () => undefined };

async function mountWithAlerts() {
    const { kept } = makeKeptStore();
    await kept.scope('user_1');
    const phone = makeFakeAlertPhone();
    let state = 'active';
    const listeners = new Set<(next: string) => void>();
    const appState = {
        current: () => state,
        subscribe: (listener: (next: string) => void) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
    };
    const alerts = createTimerAlerts({ phone: phone.phone, kept, appState, now: () => Date.now(), report: vi.fn() });

    const view = renderHook(
        () => {
            const store = useTimerStore();
            const dock = useCookingSessionDock({ recipe: RECIPE, position: 1, finished: false });
            const alarm = useCookingAlarm({
                recipe: RECIPE,
                sheetOpen: false,
                focus: dock.focusStore,
                focusAfterGone: dock.timerDock.focusAfterGone,
            });

            return { store, dock, alarm };
        },
        {
            wrapper: ({ children }: { readonly children: ReactNode }) => (
                <LocaleProvider locale="en">
                    <TimerProvider subject="user_1" kept={kept} sound={sound}>
                        <SnackbarHost>{children}</SnackbarHost>
                    </TimerProvider>
                </LocaleProvider>
            ),
        },
    );
    const { store } = view.result.current;
    const ended = vi.fn();
    const disconnect = alerts.connect(
        alertSessionOf(
            store,
            () => undefined,
            () => cookingMessages.en,
        ),
    );
    store.onEnded(ended);

    const go = async (next: string) => {
        await act(async () => {
            state = next;
            listeners.forEach((listener) => {
                listener(next);
            });
            await vi.advanceTimersByTimeAsync(0);
        });
    };

    await act(async () => {
        view.result.current.dock.timerDock.offer?.onPress();
        await vi.advanceTimersByTimeAsync(0);
    });

    const [id] = [...phone.pending.keys()];

    const recordKinds = () => {
        const snapshot = kept.getSnapshot();

        return snapshot.status === 'ready'
            ? snapshot.doc.timers.map((timer) => activeTimerOf(timer).kind)
            : snapshot.status;
    };

    const endWhileAway = async (shown: boolean) => {
        await go('background');

        if (shown && id !== undefined) {
            phone.fire(id, false);
        }

        await act(() => vi.advanceTimersByTimeAsync(PAST_THE_END));
    };

    return { view, phone, go, endWhileAway, recordKinds, ended, disconnect, id };
}

beforeEach(() => {
    vi.useFakeTimers();
    play.mockClear();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe('a timer that ends while away, with its phone alert', () => {
    it('is stored as ended away, with one ended, no alarm and no sound', async () => {
        const app = await mountWithAlerts();

        expect(app.id).toBeDefined();
        await app.endWhileAway(true);
        await app.go('active');

        expect(app.recordKinds()).toEqual(['endedAway']);
        expect(app.view.result.current.store.getSnapshot().timers.map((timer) => timer.kind)).toEqual(['endedAway']);
        expect(app.ended).toHaveBeenCalledTimes(1);
        expect(play).not.toHaveBeenCalled();
    });

    it('rings in the app after all when the phone still holds the alert on return, with no second ended', async () => {
        const app = await mountWithAlerts();

        await app.endWhileAway(false);
        await app.go('active');

        expect(app.recordKinds()).toEqual(['ringing']);
        expect(app.phone.pending.size).toBe(0);
        expect(app.ended).toHaveBeenCalledTimes(1);
        expect(play).toHaveBeenCalledTimes(1);
    });
});
