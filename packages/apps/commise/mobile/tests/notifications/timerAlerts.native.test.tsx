/**
 * The phone's one timer-alert reconciler: the adapter gets the channel name in the phone's language and this phone's
 * memory of its question. Mutation lens: a hard-coded or missing channel name, and a memory that is not written, each
 * fail the row.
 */
import { describe, expect, it, vi } from 'vitest';

import { cookingMessages } from '@commise/features-cooking/mobile';

const { storage, app } = vi.hoisted(() => ({
    storage: new Map<string, string>(),
    app: { state: 'active', listeners: new Set<(state: string) => void>() },
}));

vi.mock('react-native', async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    AppState: {
        get currentState() {
            return app.state;
        },
        addEventListener: (_type: string, listener: (state: string) => void) => {
            app.listeners.add(listener);

            return {
                remove: () => {
                    app.listeners.delete(listener);
                },
            };
        },
    },
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: (key: string) => Promise.resolve(storage.get(key) ?? null),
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
vi.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'GB' }] }));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));

const { expoNotificationsCalls } = await import('@commise/features-cooking/testing/expo-notifications');
const { nativeTimerAlerts } = await import('../../src/notifications/timerAlerts.js');
const { nativeKeptSessionStore } = await import('../../src/storage/keptSessionStore.js');

describe('nativeTimerAlerts', () => {
    it('asks with the Timers channel made, and remembers that it asked', async () => {
        await nativeTimerAlerts.press();

        expect(expoNotificationsCalls).toContain('setNotificationChannelAsync:Timers');
        expect(expoNotificationsCalls).toContain('requestPermissionsAsync');
        expect(storage.get('timerAlerts.v1.asked')).toBe('true');
    });

    it("follows the app's real away state, as it is now and when it changes", async () => {
        const dismissed = (): boolean => expoNotificationsCalls.includes('dismissAllNotificationsAsync');

        app.state = 'background';
        nativeTimerAlerts.connect({
            onEnded: () => () => undefined,
            labelOf: () => undefined,
            recipeOf: () => undefined,
            copy: () => cookingMessages.en,
            alerted: () => undefined,
            alertMissed: () => undefined,
        });
        await nativeKeptSessionStore.scope('user_1');
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(dismissed()).toBe(false);

        app.state = 'active';
        app.listeners.forEach((listener) => {
            listener('active');
        });

        await vi.waitFor(() => {
            expect(dismissed()).toBe(true);
        });
    });
});
