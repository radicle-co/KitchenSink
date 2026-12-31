/**
 * The phone's memory that its notification question was shown (plan 0020), over its one device storage: AsyncStorage is
 * swapped for a memory double. It belongs to the phone, so the plain sign-out's clear must not reach it.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/storage/outboxStore.js', async () => ({
    createNativeOutboxStore: (await vi.importActual<typeof import('@kitchensink/sync')>('@kitchensink/sync'))
        .createMemoryOutboxStore,
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));

const { asyncStorage } = vi.hoisted(() => ({ asyncStorage: { store: new Map<string, string>(), full: false } }));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: (key: string) => Promise.resolve(asyncStorage.store.get(key) ?? null),
        setItem: (key: string, value: string) => {
            if (asyncStorage.full) {
                return Promise.reject(new Error('full'));
            }

            asyncStorage.store.set(key, value);

            return Promise.resolve();
        },
        removeItem: (key: string) => {
            asyncStorage.store.delete(key);

            return Promise.resolve();
        },
        getAllKeys: () => Promise.resolve([...asyncStorage.store.keys()]),
    },
}));

const { endDeviceSession } = await import('../../src/storage/deviceSession.js');
const { nativeTimerAlertsAsked } = await import('../../src/storage/timerAlertsAsked.js');

describe('the memory of the notification question', () => {
    it('is empty on a new phone', async () => {
        await expect(nativeTimerAlertsAsked.wasShown()).resolves.toBe(false);
    });

    it('rejects when it cannot be written', async () => {
        asyncStorage.full = true;

        await expect(nativeTimerAlertsAsked.markShown()).rejects.toThrow('full');

        asyncStorage.full = false;
    });

    it('is kept under its own key, also over a sign-out', async () => {
        await nativeTimerAlertsAsked.markShown();
        await endDeviceSession('user_a');

        expect([...asyncStorage.store.keys()]).toContain('timerAlerts.v1.asked');
        await expect(nativeTimerAlertsAsked.wasShown()).resolves.toBe(true);
    });
});
