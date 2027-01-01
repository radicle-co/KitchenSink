/**
 * The phone's cooking hint record over its one device storage: AsyncStorage is swapped for a memory double, and the real
 * record and the real kept port run over it. The plain sign-out does not reach it: it is about the device, not a cook.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/storage/outboxStore.js', async () => ({
    createNativeOutboxStore: (await vi.importActual<typeof import('@kitchensink/sync')>('@kitchensink/sync'))
        .createMemoryOutboxStore,
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));

const { asyncStorage } = vi.hoisted(() => ({ asyncStorage: { store: new Map<string, string>() } }));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: (key: string) => Promise.resolve(asyncStorage.store.get(key) ?? null),
        setItem: (key: string, value: string) => {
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
const { nativeCookingHintRecord } = await import('../../src/storage/cookingHintRecord.js');

describe('the phone`s cooking hint record', () => {
    it('answers no on a new phone, and yes under its one key after it is marked and after a sign-out', async () => {
        expect(await nativeCookingHintRecord.wasShown()).toBe(false);

        await nativeCookingHintRecord.markShown();
        await endDeviceSession('user_a');

        // The key is a contract: a rename would show the hint again.
        expect(asyncStorage.store.has('commise.cookingHint.v1')).toBe(true);
        expect(await nativeCookingHintRecord.wasShown()).toBe(true);
    });
});
