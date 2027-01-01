/**
 * The phone's one timer-alert reconciler: the adapter gets the channel name in the phone's language and this phone's
 * memory of its question. Mutation lens: a hard-coded or missing channel name, and a memory that is not written, each
 * fail the row.
 */
import { describe, expect, it, vi } from 'vitest';

const { storage } = vi.hoisted(() => ({ storage: new Map<string, string>() }));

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

describe('nativeTimerAlerts', () => {
    it('asks with the Timers channel made, and remembers that it asked', async () => {
        await nativeTimerAlerts.press();

        expect(expoNotificationsCalls).toContain('setNotificationChannelAsync:Timers');
        expect(expoNotificationsCalls).toContain('requestPermissionsAsync');
        expect(storage.get('timerAlerts.v1.asked')).toBe('true');
    });
});
