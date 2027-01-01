/**
 * The mobile kept cooking-session store (ADR-0094 sections 3 and 6): AsyncStorage behind the store's port, and one
 * serial queue per lock name as its exclusion. AsyncStorage is swapped for an in-memory double.
 */
import { describe, expect, it, vi } from 'vitest';

import { ingredientTickKeysSchema } from '@commise/features-recipes/session';

const { asyncStorage } = vi.hoisted(() => ({ asyncStorage: { store: new Map<string, string>(), failSets: false } }));

vi.mock('@react-native-async-storage/async-storage', () => ({
    default: {
        getItem: async (key: string) => asyncStorage.store.get(key) ?? null,
        setItem: async (key: string, value: string) => {
            if (asyncStorage.failSets) {
                throw new Error('disk full');
            }

            // A real write yields to the event loop, which is what makes an unqueued pair of writes interleave.
            await new Promise((resolve) => setTimeout(resolve, 0));
            asyncStorage.store.set(key, value);
        },
        removeItem: async (key: string) => {
            asyncStorage.store.delete(key);
        },
        getAllKeys: async () => [...asyncStorage.store.keys()],
    },
}));
vi.mock('../../src/observability/sentryErrorReporter.js', () => ({ reportErrorToSentry: vi.fn() }));

const { nativeKeptPort } = await import('../../src/storage/deviceStorage.js');
const { nativeKeptSessionStore } = await import('../../src/storage/keptSessionStore.js');

describe('nativeKeptPort', () => {
    it('lists only the keys with the prefix', async () => {
        asyncStorage.store.clear();
        asyncStorage.store.set('cook.v2.a', '1');
        asyncStorage.store.set('other', '1');

        expect(await nativeKeptPort.keys('cook.v2.')).toEqual(['cook.v2.a']);
    });

    it('returns a failed outcome, not a throw, when a write fails', async () => {
        asyncStorage.failSets = true;
        const outcome = await nativeKeptPort.write('cook.v2.a', 'x');
        asyncStorage.failSets = false;

        expect(outcome.ok).toBe(false);
    });

    it('has no external-change subscription: a phone has one process', () => {
        expect(nativeKeptPort.subscribeExternal).toBeUndefined();
    });
});

// Content keys (ADR-0096), through the parse boundary the store's own reads use.
const [BUTTER, SALT] = ingredientTickKeysSchema.parse(['l1:00000001#0', 'l1:00000002#0']);

describe('nativeKeptSessionStore', () => {
    it('⛔ two dispatches in the same tick on the real native runner both survive (mutant: no queue)', async () => {
        asyncStorage.store.clear();
        await nativeKeptSessionStore.scope('user_a');

        await Promise.all([
            nativeKeptSessionStore.dispatch({ type: 'tickPage', recipeId: 'r1', line: BUTTER, ticked: true }),
            nativeKeptSessionStore.dispatch({ type: 'tickPage', recipeId: 'r1', line: SALT, ticked: true }),
        ]);

        const stored: unknown = JSON.parse(asyncStorage.store.get('cook.v2.user_a') ?? '{}');

        expect(stored).toMatchObject({ entries: { r1: { ticks: [BUTTER, SALT] } } });
    });

    it('reads a timer that ended while the app was closed as ended away (mutant: the phone says another holds it)', async () => {
        asyncStorage.store.clear();
        const timer = {
            id: '01890a5d-ac96-774b-8cb9-b22e1d4a0001',
            recipeId: 'r1',
            stepIndex: 0,
            stepDigest: 's1:0000000d',
            ordinal: 1,
            run: 1,
            durationMs: 60_000,
            origin: { kind: 'added' },
            state: 'running',
            endsAt: new Date(Date.now() - 1000).toISOString(),
        };
        asyncStorage.store.set('cook.v2.user_b', JSON.stringify({ v: 2, rev: 1, entries: {}, timers: [timer] }));

        await nativeKeptSessionStore.scope('user_b');

        const snapshot = nativeKeptSessionStore.getSnapshot();
        expect(snapshot).toMatchObject({ status: 'ready', doc: { timers: [{ state: 'endedAway' }] } });
    });
});
