/**
 * The tap that started the app, over the real reconciler, timer store, kept store and hook: the phone hands it over as
 * the hook subscribes, while the record is still loading. Mutation lens: `tapped` before the session is connected (it
 * then does nothing), a move that no navigator handles, and a second cooking screen each fail the row.
 */
import { TimerAlerts, TimerProvider } from '@commise/features-cooking/mobile';
import { LocaleProvider } from '@commise/i18n/react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { render } from '@commise/ui/testing/tamagui';
import { act, cleanup, waitFor } from '@testing-library/react';
import { useState, type JSX } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RootStackParamList } from '../../src/navigation/routes.js';

const TIMER = '01890a5d-ac96-774b-8cb9-b22e1d4a0001';
const { storage, reads } = vi.hoisted(() => ({
    storage: new Map<string, string>(),
    reads: { held: Promise.resolve() },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (key: string) => {
            await reads.held;

            return storage.get(key) ?? null;
        },
        setItem: (key: string, value: string) => {
            storage.set(key, value);

            return Promise.resolve();
        },
        removeItem: (key: string) => {
            storage.delete(key);

            return Promise.resolve();
        },
        getAllKeys: () => Promise.resolve([...storage.keys()]),
    },
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));
vi.mock('expo-notifications', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    getLastNotificationResponse: () => ({
        notification: {
            date: 1,
            request: {
                identifier: '01890a5d-ac96-774b-8cb9-b22e1d4a0001',
                content: { title: 'Done', body: 'Rice', data: { run: 1, endsAt: 1 } },
            },
        },
    }),
}));

const { navigationRef } = await import('../../src/navigation/navigationRef.js');
const { useTimerAlertTap } = await import('../../src/navigation/useTimerAlertTap.js');
const { nativeTimerAlerts } = await import('../../src/notifications/timerAlerts.js');
const { nativeKeptSessionStore } = await import('../../src/storage/keptSessionStore.js');

const Stack = createNativeStackNavigator<RootStackParamList>();
const Blank = (): null => null;
/** The app's real shape: at a start, a stack inside `Tabs` has the focus. */
const Inner = createNativeStackNavigator();
const Tabs = (): JSX.Element => (
    <Inner.Navigator>
        <Inner.Screen name="home" component={Blank} />
    </Inner.Navigator>
);
const sound = { prime: vi.fn(), play: vi.fn(), stop: vi.fn() };

function Navigator(): JSX.Element {
    const [ready, setReady] = useState(false);

    useTimerAlertTap(ready);

    return (
        <NavigationContainer
            ref={navigationRef}
            onReady={() => {
                setReady(true);
            }}
        >
            <Stack.Navigator>
                <Stack.Screen name="Tabs" component={Tabs} />
                <Stack.Screen name="CookingMode" component={Blank} />
            </Stack.Navigator>
        </NavigationContainer>
    );
}

afterEach(cleanup);

describe('the tap that started the app', () => {
    it('waits for the record, ends the timer, and opens cooking once', async () => {
        await nativeKeptSessionStore.scope('user_1');
        await nativeKeptSessionStore.dispatch({
            type: 'timer',
            command: {
                kind: 'start',
                id: TIMER,
                recipeId: 'rec_1',
                stepIndex: 2,
                stepDigest: 's1:0000000b',
                label: undefined,
                origin: { kind: 'added' },
                durationMs: 60_000,
                limit: 10,
                nowMs: Date.now() - 120_000,
            },
            undo: [],
        });
        const kept = new Map(storage);
        await nativeKeptSessionStore.scope(null);
        kept.forEach((value, key) => {
            storage.set(key, value);
        });
        let release = (): void => undefined;
        reads.held = new Promise((resolve) => (release = resolve));
        const ready = nativeKeptSessionStore.scope('user_1');
        const connect = vi.spyOn(nativeTimerAlerts, 'connect');
        const tapped = vi.spyOn(nativeTimerAlerts, 'tapped');

        render(
            <LocaleProvider locale="en">
                <TimerProvider subject="user_1" kept={nativeKeptSessionStore} sound={sound}>
                    <TimerAlerts alerts={nativeTimerAlerts} recipeOf={() => undefined}>
                        <Navigator />
                    </TimerAlerts>
                </TimerProvider>
            </LocaleProvider>,
        );
        await waitFor(() => {
            expect(connect).toHaveBeenCalled();
        });
        expect(tapped).not.toHaveBeenCalled();

        await act(async () => {
            release();
            await ready;
        });

        await waitFor(() => {
            expect(navigationRef.getRootState()?.routes.map(({ name }) => name)).toEqual(['Tabs', 'CookingMode']);
        });
        expect(tapped).toHaveBeenCalledWith(TIMER, 1);
        expect(connect.mock.invocationCallOrder[0]).toBeLessThan(tapped.mock.invocationCallOrder[0]);
        const snapshot = nativeKeptSessionStore.getSnapshot();
        expect(snapshot.status === 'ready' && snapshot.doc.timers.map((timer) => timer.state)).toEqual(['endedAway']);
    });
});
