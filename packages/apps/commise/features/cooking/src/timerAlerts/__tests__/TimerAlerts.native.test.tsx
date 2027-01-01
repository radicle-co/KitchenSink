import { LocaleProvider } from '@commise/i18n/react';
import { render } from '@commise/ui/testing/tamagui';
import { cleanup, renderHook } from '@testing-library/react';
import { useContext, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TimerStoreContext } from '../../timer/timerContext.js';
import { createTimerStore } from '../../timer/timerStore.js';
import type { AlertSession, TimerAlerts as Reconciler } from '../createTimerAlerts.js';
import { TimerAlerts } from '../TimerAlerts.native.js';
import { TimerAlertsContext } from '../timerAlertsContext.js';

function fakeReconciler() {
    const disconnect = vi.fn();
    const connect = vi.fn<(session: AlertSession) => () => void>(() => disconnect);
    const alerts: Reconciler = {
        connect,
        getSnapshot: () => undefined,
        subscribe: () => () => undefined,
        press: () => Promise.resolve(),
        tapped: () => undefined,
    };

    return { alerts, connect, disconnect };
}

const store = createTimerStore();
const recipe = { title: 'Roast chicken', steps: [] };
const recipeOf = (id: string) => (id === 'rec_1' ? recipe : undefined);

afterEach(cleanup);

describe('TimerAlerts', () => {
    const wrapperOf =
        (alerts: Reconciler) =>
        ({ children }: { readonly children: ReactNode }) => (
            <LocaleProvider locale="en">
                <TimerStoreContext value={store}>
                    <TimerAlerts alerts={alerts} recipeOf={recipeOf}>
                        {children}
                    </TimerAlerts>
                </TimerStoreContext>
            </LocaleProvider>
        );

    it('gives the screens the reconciler and connects the session once, until it leaves the tree', () => {
        const { alerts, connect, disconnect } = fakeReconciler();
        const view = renderHook(() => useContext(TimerAlertsContext), { wrapper: wrapperOf(alerts) });

        view.rerender();

        expect(view.result.current).toBe(alerts);
        expect(connect).toHaveBeenCalledTimes(1);
        expect(disconnect).not.toHaveBeenCalled();

        view.unmount();

        expect(disconnect).toHaveBeenCalledTimes(1);
    });

    it('connects the session of this timer store, with the cooking words of the app language', () => {
        const { alerts, connect } = fakeReconciler();
        const Wrapper = wrapperOf(alerts);
        const onEnded = vi.spyOn(store, 'onEnded');
        const listener = vi.fn();

        render(<Wrapper>{null}</Wrapper>);
        const session = connect.mock.calls[0][0];
        session.onEnded(listener);

        expect(onEnded).toHaveBeenCalledWith(listener);
        expect(session.copy().alerts.channel).toBe('Timers');
        expect(session.recipeOf('rec_1')).toBe(recipe);
    });

    it('lets go of the old timer store and connects the new one', () => {
        const { alerts, connect, disconnect } = fakeReconciler();
        const next = createTimerStore();
        const onEnded = vi.spyOn(next, 'onEnded');
        const tree = (timers: typeof store) => (
            <LocaleProvider locale="en">
                <TimerStoreContext value={timers}>
                    <TimerAlerts alerts={alerts} recipeOf={recipeOf}>
                        {null}
                    </TimerAlerts>
                </TimerStoreContext>
            </LocaleProvider>
        );

        const view = render(tree(store));
        view.rerender(tree(next));
        connect.mock.calls[1][0].onEnded(vi.fn());

        expect(disconnect).toHaveBeenCalledTimes(1);
        expect(onEnded).toHaveBeenCalledTimes(1);
    });

    it('names a timer as the cook typed it', () => {
        const { alerts, connect } = fakeReconciler();
        const Wrapper = wrapperOf(alerts);

        const id = store.start({
            recipeId: 'rec_1',
            stepIndex: 0,
            stepDigest: 's1:0000000b',
            label: { kind: 'typed', text: 'Rice' },
            origin: { kind: 'added' },
            durationMs: 60_000,
        });
        render(<Wrapper>{null}</Wrapper>);

        expect(connect.mock.calls[0][0].labelOf(id ?? '')).toEqual({ kind: 'typed', text: 'Rice' });
    });
});
