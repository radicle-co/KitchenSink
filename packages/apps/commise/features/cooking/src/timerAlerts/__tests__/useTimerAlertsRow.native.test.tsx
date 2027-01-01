import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { Platform } from 'react-native';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AlertPermission } from '../alertPhone.js';
import type { TimerAlerts } from '../createTimerAlerts.js';
import { TimerAlertsContext } from '../timerAlertsContext.js';
import { useTimerAlertsRow } from '../useTimerAlertsRow.native.js';

function rowFor(permission: AlertPermission | undefined) {
    const press = vi.fn(() => Promise.resolve());
    const alerts: TimerAlerts = {
        connect: () => () => undefined,
        getSnapshot: () => permission,
        subscribe: () => () => undefined,
        press,
        tapped: () => undefined,
    };
    const { result } = renderHook(() => useTimerAlertsRow(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <TimerAlertsContext value={alerts}>{children}</TimerAlertsContext>
        ),
    });

    return { row: result.current, press };
}

afterEach(() => {
    Platform.OS = 'web';
});

describe('useTimerAlertsRow', () => {
    it.each([
        { permission: 'on' as const, value: 'On', spokenHint: 'Opens Settings.' },
        { permission: 'off' as const, value: 'Off', spokenHint: 'Opens Settings.' },
        { permission: 'neverAsked' as const, value: 'Off', spokenHint: undefined },
        { permission: undefined, value: undefined, spokenHint: undefined },
    ])('says $value when the phone answers $permission', ({ permission, value, spokenHint }) => {
        const { row } = rowFor(permission);

        expect(row).toMatchObject({ label: 'Timer alerts', value, spokenHint });
    });

    it.each([
        { os: 'ios' as const, words: 'mute or in Focus.' },
        { os: 'android' as const, words: 'mute or Do Not Disturb.' },
    ])('names the quiet modes of $os', ({ os, words }) => {
        Platform.OS = os;

        expect(rowFor('on').row?.hint).toContain(words);
    });

    it('follows the phone after it was drawn', () => {
        let permission: AlertPermission = 'off';
        const listeners = new Set<() => void>();
        const alerts: TimerAlerts = {
            connect: () => () => undefined,
            getSnapshot: () => permission,
            subscribe: (listener) => {
                listeners.add(listener);

                return () => {
                    listeners.delete(listener);
                };
            },
            press: () => Promise.resolve(),
            tapped: () => undefined,
        };
        const { result } = renderHook(() => useTimerAlertsRow(), {
            wrapper: ({ children }: { children: ReactNode }) => (
                <TimerAlertsContext value={alerts}>{children}</TimerAlertsContext>
            ),
        });

        act(() => {
            permission = 'on';
            listeners.forEach((listener) => {
                listener();
            });
        });

        expect(result.current?.value).toBe('On');
    });

    it('presses through to the reconciler', () => {
        const { row, press } = rowFor('neverAsked');

        row?.onPress();

        expect(press).toHaveBeenCalledOnce();
    });

    it('gives no row where the app has no timer alerts', () => {
        expect(renderHook(() => useTimerAlertsRow()).result.current).toBeUndefined();
    });
});
