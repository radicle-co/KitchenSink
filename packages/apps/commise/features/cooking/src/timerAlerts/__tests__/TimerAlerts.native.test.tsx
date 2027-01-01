import { LocaleProvider } from '@commise/i18n/react';
import { cleanup, render, renderHook } from '@testing-library/react';
import { useContext, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TimerStoreContext } from '../../timer/timerContext.js';
import { createTimerStore } from '../../timer/timerStore.js';
import type { AlertSession, TimerAlerts as Reconciler } from '../createTimerAlerts.js';
import { TimerAlerts } from '../TimerAlerts.native.js';
import { TimerAlertsContext } from '../timerAlertsContext.js';

function fakeReconciler() {
    const disconnect = vi.fn();
    const connect = vi.fn((_session: AlertSession) => disconnect);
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
const recipeOf = () => undefined;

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
        const session = connect.mock.calls[0]?.[0];
        session?.onEnded(listener);

        expect(onEnded).toHaveBeenCalledWith(listener);
        expect(session?.copy().alerts.channel).toBe('Timers');
    });
});
