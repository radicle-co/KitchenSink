/** `cookAtTimer` (plan 0004-r2 D4): the record is brought to a timer's step, over the REAL kept store. */
import { describe, expect, it, vi } from 'vitest';

import { makeFakeLocks, makeFakePort } from '../__fixtures__/fakeKeptPort.js';
import { HOUR, iso, makeCooking, makeDoc, makeTimer, T0, timerId } from '../__fixtures__/keptFixtures.js';
import { cookAtTimer } from '../cookAtTimer.js';
import { keptKeyFor, serializeKeptDocument, type KeptDocument } from '../keptRecord.js';
import { createKeptSessionStore, type KeptSessionStore } from '../keptSessionStore.js';

const AT = { stepIndex: 2, stepDigest: 's1:0000000b' } as const;
const MARK = { index: 2, digest: 's1:0000000b' } as const;

function storeOf(doc: KeptDocument, now = () => iso(T0 + HOUR / 2)): KeptSessionStore {
    const fake = makeFakePort({ [keptKeyFor('A')]: serializeKeptDocument(doc) });
    const locks = makeFakeLocks();

    return createKeptSessionStore({
        port: fake.port,
        exclusiveOf: () => locks,
        now,
        report: vi.fn(),
        warn: vi.fn(),
    });
}

const docOf = (store: KeptSessionStore): KeptDocument => {
    const snapshot = store.getSnapshot();

    if (snapshot.status !== 'ready') {
        throw new Error(snapshot.status);
    }

    return snapshot.doc;
};

describe('cookAtTimer', () => {
    it("moves the session that exists to the timer's step and gives the recipe", async () => {
        const store = storeOf(makeDoc({ entries: { r1: makeCooking() }, timers: [makeTimer(AT)] }));
        await store.scope('A');

        expect(await cookAtTimer(store, timerId(1))).toBe('r1');
        expect(docOf(store).entries['r1']).toMatchObject({ kind: 'cooking', step: MARK });
        expect(docOf(store).timers[0]?.state).toBe('running');
    });

    it('starts a session at that step when the recipe has none', async () => {
        const store = storeOf(makeDoc({ timers: [makeTimer(AT)] }));
        await store.scope('A');

        expect(await cookAtTimer(store, timerId(1))).toBe('r1');
        expect(docOf(store).entries['r1']).toMatchObject({ kind: 'cooking', step: MARK });
    });

    it('silences the timer it was asked for when it rings, and leaves another ringing', async () => {
        const other = makeTimer({ ...AT, id: timerId(2), ordinal: 2 });
        const store = storeOf(makeDoc({ entries: { r1: makeCooking() }, timers: [makeTimer(AT), other] }));
        await store.scope('A');
        // Both ring after the read: a record read again would show them as ended while away.
        await store.dispatch({ type: 'timer', command: { kind: 'ring', nowMs: T0 + 2 * HOUR }, undo: [] });

        await cookAtTimer(store, timerId(1));

        expect(docOf(store).timers.map((timer) => timer.state)).toEqual(['endedAway', 'ringing']);
    });

    it('waits for the record to be ready', async () => {
        const store = storeOf(makeDoc({ timers: [makeTimer(AT)] }));
        const asked = cookAtTimer(store, timerId(1));

        await store.scope('A');

        expect(await asked).toBe('r1');
    });

    it('gives nothing and writes nothing for a timer the record does not hold', async () => {
        const store = storeOf(makeDoc({ timers: [makeTimer(AT)] }));
        await store.scope('A');

        expect(await cookAtTimer(store, timerId(7))).toBeUndefined();
        expect(docOf(store).rev).toBe(1);
    });

    it('gives nothing for a session that ended while the record was held, which it prunes first', async () => {
        let time = T0 + HOUR / 2;
        const store = storeOf(makeDoc({ entries: { r1: makeCooking() }, timers: [makeTimer(AT)] }), () => iso(time));
        await store.scope('A');
        time = T0 + 48 * HOUR;

        expect(await cookAtTimer(store, timerId(1))).toBeUndefined();
    });

    it('gives nothing when signed out, also when the sign-out ends the wait', async () => {
        const store = storeOf(makeDoc({ timers: [makeTimer(AT)] }));
        const asked = cookAtTimer(store, timerId(1));

        await store.scope(null);

        expect(await asked).toBeUndefined();
    });
});
