import { describe, expect, it, vi } from 'vitest';

import { makeFakeLocks, makeFakePort } from '../__fixtures__/fakeKeptPort.js';
import {
    HOUR,
    iso,
    makeCooking,
    makeDoc,
    makePage,
    makeTimer,
    T0,
    timerId,
    writtenDocument,
} from '../__fixtures__/keptFixtures.js';
import { isKeptTimersDroppedError } from '../keptErrors.js';
import { keptKeyFor, serializeKeptDocument, type KeptDocument } from '../keptRecord.js';
import { createKeptSessionStore, type KeptSnapshot } from '../keptSessionStore.js';
import type { ExclusiveRunner } from '../keptPort.js';
import { TICK } from '../../../detail/__fixtures__/tickKeys.js';

const KEY_A = keptKeyFor('A');
const NOW = iso(T0 + HOUR);
const tick = { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true } as const;

function setup(initial: Record<string, string> = {}, locks: ExclusiveRunner | null = makeFakeLocks()) {
    const fake = makeFakePort(initial);
    const report = vi.fn();
    const warn = vi.fn();
    const store = createKeptSessionStore({
        port: fake.port,
        exclusiveOf: () => locks ?? undefined,
        now: () => NOW,
        report,
        warn,
    });

    return { ...fake, store, report, warn };
}

const docOf = (snapshot: KeptSnapshot): KeptDocument => {
    if (snapshot.status !== 'ready') {
        throw new Error(`expected ready, got ${snapshot.status}`);
    }

    return snapshot.doc;
};

describe('scope and hydrate', () => {
    it('a document that fails to parse is removed and reads as no record (mutant: kept)', async () => {
        const { store, data } = setup({ [KEY_A]: '{broken' });

        await store.scope('A');

        expect(data.has(KEY_A)).toBe(false);
        expect(docOf(store.getSnapshot()).entries).toEqual({});
    });

    it('undefined removes nothing; null removes all; A then undefined then A keeps A (mutant: removal while loading)', async () => {
        const stored = serializeKeptDocument(makeDoc({ entries: { r1: makeCooking() } }));
        const { store, data } = setup({ [KEY_A]: stored, [keptKeyFor('B')]: stored });

        await store.scope(undefined);
        expect(data.size).toBe(2);
        expect(store.getSnapshot().status).toBe('loading');
        await store.scope('A');
        await store.scope(undefined);
        await store.scope('A');
        expect(data.has(KEY_A)).toBe(true);
        expect(data.has(keptKeyFor('B'))).toBe(false);

        await store.scope(null);
        expect(data.size).toBe(0);
        expect(store.getSnapshot()).toEqual({ status: 'signedOut' });
    });

    it("cook B removes cook A's key", async () => {
        const stored = serializeKeptDocument(makeDoc());
        const { store, data } = setup({ [KEY_A]: stored });

        await store.scope('B');

        expect(data.has(KEY_A)).toBe(false);
    });

    it("sign-out removes every cook's key, including one another tab wrote after sign-in", async () => {
        const stored = serializeKeptDocument(makeDoc({ entries: { r1: makeCooking() } }));
        const { store, data } = setup({ [KEY_A]: stored });

        await store.scope('A');
        data.set(keptKeyFor('B'), stored);
        await store.scope(null);

        expect([...data.keys()]).toEqual([]);
    });

    it('ended session, live session and a stale page entry leave only the live one, in one write', async () => {
        const old = iso(T0 - 25 * HOUR);
        const stored = serializeKeptDocument(
            makeDoc({
                entries: {
                    ended: makeCooking({ lastTouch: old }),
                    live: makeCooking(),
                    page: makePage({ lastTouch: old }),
                },
            }),
        );
        const { store, calls } = setup({ [KEY_A]: stored });

        await store.scope('A');

        expect(Object.keys(docOf(store.getSnapshot()).entries)).toEqual(['live']);
        expect(calls.write).toBe(1);
    });

    it('a hydrate with nothing to prune makes zero writes', async () => {
        const { store, calls } = setup({
            [KEY_A]: serializeKeptDocument(makeDoc({ entries: { live: makeCooking() } })),
        });

        await store.scope('A');

        expect(calls.write).toBe(0);
    });

    it('reports one KeptTimersDroppedError per hydrate with two bad timers', async () => {
        const bad = { ...makeTimer(), label: 'x' };
        const stored = JSON.stringify({ ...makeDoc(), timers: [bad, { ...bad, id: timerId(2) }] });
        const { store, report } = setup({ [KEY_A]: stored });

        await store.scope('A');

        expect(report).toHaveBeenCalledTimes(1);
        expect(isKeptTimersDroppedError(report.mock.calls[0]?.[0])).toBe(true);
    });
});

describe('a storage that throws on read, remove or keys (blocked storage)', () => {
    const stored = serializeKeptDocument(makeDoc({ rev: 3, entries: { r1: makeCooking() } }));

    it('scope still ends ready with an empty record, reports once, and writes and removes nothing', async () => {
        const { store, data, calls, state, report } = setup({ [KEY_A]: stored });

        state.failReads = true;
        await store.scope('A');

        expect(docOf(store.getSnapshot()).entries).toEqual({});
        expect(report).toHaveBeenCalledTimes(1);
        expect(calls.write).toBe(0);
        expect(data.get(KEY_A)).toBe(stored);
    });

    it('a dispatch after it applies in memory, writes nothing over the unreadable record, and reports no second time', async () => {
        const { store, data, calls, state, report } = setup({ [KEY_A]: stored });

        state.failReads = true;
        await store.scope('A');

        expect((await store.dispatch(tick)).kind).toBe('applied');
        expect(docOf(store.getSnapshot()).entries['r1']).toMatchObject({ ticks: [TICK.butter] });
        expect(calls.write).toBe(0);
        expect(data.get(KEY_A)).toBe(stored);
        expect(report).toHaveBeenCalledTimes(1);
    });

    it('a change made while reads fail is kept and joins the record once reads recover (ADR-0094 section 3)', async () => {
        const { store, data, state } = setup({ [KEY_A]: stored });

        state.failReads = true;
        await store.scope('A');
        await store.dispatch(tick);
        state.failReads = false;
        await store.dispatch({ ...tick, line: TICK.salt });

        const written = writtenDocument(data.get(KEY_A));

        expect(Object.keys(written.entries)).toEqual(['r1']);
        expect(written.entries.r1.ticks).toEqual(expect.arrayContaining([TICK.butter, TICK.salt]));
    });

    it('a re-read after reads recover keeps the unsaved change on screen, and the next write sends it', async () => {
        const { store, data, state } = setup({ [KEY_A]: stored });

        state.failReads = true;
        await store.scope('A');
        await store.dispatch(tick);
        state.failReads = false;
        data.set(KEY_A, serializeKeptDocument(makeDoc({ rev: 2, entries: { r1: makeCooking() } })));
        await store.reread();

        expect(docOf(store.getSnapshot()).entries['r1']?.ticks).toContain(TICK.butter);

        await store.dispatch({ ...tick, line: TICK.salt });

        expect(writtenDocument(data.get(KEY_A)).entries.r1.ticks).toEqual(
            expect.arrayContaining([TICK.butter, TICK.salt]),
        );
    });

    it('a direct switch of cook drops the old cook`s unsaved changes: they never replay into the new record', async () => {
        const { store, data, state } = setup({ [KEY_A]: stored, [keptKeyFor('B')]: serializeKeptDocument(makeDoc()) });

        state.failReads = true;
        await store.scope('A');
        await store.dispatch(tick);
        await store.scope('B');
        state.failReads = false;
        await store.dispatch({ ...tick, line: TICK.salt });

        const written = writtenDocument(data.get(keptKeyFor('B')));

        expect(written.entries.r1.ticks).toEqual([TICK.salt]);
    });

    it('a change made while reads fail is replayed with the instant the cook made it, not the replay instant', async () => {
        const fake = makeFakePort({ [KEY_A]: stored });
        let clock = T0;
        const store = createKeptSessionStore({
            port: fake.port,
            exclusiveOf: () => makeFakeLocks(),
            now: () => iso(clock),
            report: vi.fn(),
            warn: vi.fn(),
        });

        fake.state.failReads = true;
        await store.scope('A');
        await store.dispatch({ ...tick, recipeId: 'r2' });
        clock = T0 + 2 * 60_000;
        fake.state.failReads = false;
        await store.dispatch(tick);

        const written = writtenDocument(fake.data.get(KEY_A));

        expect(written.entries.r2.lastTouch).toBe(iso(T0));
        expect(written.entries.r1.lastTouch).toBe(iso(T0 + 2 * 60_000));
    });

    it('a change made while reads fail is dropped when the cook signs out, and never joins the next cook', async () => {
        const { store, data, state } = setup({ [KEY_A]: stored });

        state.failReads = true;
        await store.scope('A');
        await store.dispatch(tick);
        state.failReads = false;
        await store.scope(null);
        await store.scope('A');
        await store.dispatch({ ...tick, line: TICK.salt });

        expect(writtenDocument(data.get(KEY_A)).entries.r1.ticks).toEqual([TICK.salt]);
    });

    it('a re-read that throws leaves the session as it was', async () => {
        const { store, state } = setup({ [KEY_A]: stored });

        await store.scope('A');
        const before = store.getSnapshot();

        state.failReads = true;
        await store.reread();

        expect(store.getSnapshot()).toBe(before);
    });

    it('sign-out with a throwing remove and keys still ends signed out', async () => {
        const { store, state } = setup({ [KEY_A]: stored });

        await store.scope('A');
        state.failReads = true;
        await store.scope(null);

        expect(store.getSnapshot()).toEqual({ status: 'signedOut' });
    });
});

describe('clear', () => {
    it('clearing another cook removes only their key and leaves the scoped cook ready (mutant: resets the store)', async () => {
        const stored = serializeKeptDocument(makeDoc({ entries: { r1: makeCooking() } }));
        const { store, data } = setup({ [KEY_A]: stored });

        await store.scope('A');
        data.set(keptKeyFor('B'), stored);
        await store.clear('B');

        expect(data.has(keptKeyFor('B'))).toBe(false);
        expect(data.has(KEY_A)).toBe(true);
        expect(store.getSnapshot().status).toBe('ready');
    });

    it('clearing the scoped cook removes their key and holds readers until the next scope', async () => {
        const { store, data } = setup({ [KEY_A]: serializeKeptDocument(makeDoc()) });

        await store.scope('A');
        await store.clear('A');

        expect(data.has(KEY_A)).toBe(false);
        expect(store.getSnapshot()).toEqual({ status: 'loading' });
    });

    it('clearing nobody (undefined) leaves readers signed out', async () => {
        const { store } = setup();

        await store.clear(undefined);

        expect(store.getSnapshot()).toEqual({ status: 'signedOut' });
    });
});

describe('clear before the cook is known', () => {
    it('keeps a press made after a clear that came before the first scope (mutant: the clear drops it)', async () => {
        const { store } = setup();

        const clearing = store.clear('A');
        const pressed = store.dispatch(tick);
        await store.scope('A');
        await Promise.all([clearing, pressed]);

        expect(docOf(store.getSnapshot()).entries['r1']).toMatchObject({ ticks: [TICK.butter] });
    });

    it('never writes a press made after a clear of a loading cook into the next cook (mutant: still held)', async () => {
        const locks = makeFakeLocks();
        const { store, data } = setup({}, locks);
        let free: () => void = () => undefined;
        const holding = locks(KEY_A, () => new Promise<void>((resolve) => (free = resolve)));
        await store.scope('Z');

        const first = store.scope('A');
        const clearing = store.clear('A');
        const pressed = store.dispatch(tick);
        const second = store.scope('B');
        free();
        await Promise.all([holding, first, clearing, pressed, second]);

        expect(data.get(keptKeyFor('B')) ?? '').not.toContain('r1');
    });

    it('clearing nobody while a cook is scoped signs out (mutant: ignored)', async () => {
        const { store } = setup();
        await store.scope('A');

        await store.clear(undefined);

        expect(store.getSnapshot()).toEqual({ status: 'signedOut' });
    });
});

describe('dispatch', () => {
    it('signed out: a dispatch makes zero writes', async () => {
        const { store, calls } = setup();

        await store.scope(null);

        expect(await store.dispatch(tick)).toEqual({ kind: 'unchanged' });
        expect(calls.write).toBe(0);
    });

    it('applies a command, writes it, and notifies', async () => {
        const { store, data } = setup();
        const listener = vi.fn();

        await store.scope('A');
        store.subscribe(listener);
        const outcome = await store.dispatch(tick);

        expect(outcome.kind).toBe('applied');
        expect(listener).toHaveBeenCalledTimes(1);
        expect(writtenDocument(data.get(KEY_A))).toMatchObject({ rev: 1, entries: { r1: { ticks: [TICK.butter] } } });
    });

    it('a tick dispatched while loading is applied after the hydrate (mutant: dropped)', async () => {
        const { store, data } = setup({ [KEY_A]: serializeKeptDocument(makeDoc({ rev: 4 })) });
        const scoping = store.scope('A');
        const dispatching = store.dispatch(tick);

        await Promise.all([scoping, dispatching]);

        expect(writtenDocument(data.get(KEY_A))).toMatchObject({ rev: 5, entries: { r1: { ticks: [TICK.butter] } } });
    });

    it('write failure: the snapshot keeps the change and one report is made across two failures', async () => {
        const { store, state, report } = setup();

        await store.scope('A');
        state.failWrites = true;
        await store.dispatch(tick);
        await store.dispatch({ ...tick, line: TICK.salt });

        expect(docOf(store.getSnapshot()).entries['r1']).toMatchObject({ ticks: [TICK.butter, TICK.salt] });
        expect(report).toHaveBeenCalledTimes(1);
    });

    it('a press before auth has loaded is kept and written once the cook is known (mutant: answered at once)', async () => {
        const { store, data } = setup();

        const pressed = store.dispatch(tick);
        await store.scope(undefined);
        await store.scope('A');

        await expect(pressed).resolves.toMatchObject({ kind: 'applied' });
        expect(data.get(KEY_A)).toContain(TICK.butter);
    });

    it('a press before auth has loaded writes nothing when nobody is signed in', async () => {
        const { store, calls } = setup();

        const pressed = store.dispatch(tick);
        await store.scope(null);

        await expect(pressed).resolves.toEqual({ kind: 'unchanged' });
        expect(calls.write).toBe(0);
    });

    it('a press made before one cook signed out never lands in the next cook`s record', async () => {
        const { store, data } = setup();

        const pressed = store.dispatch(tick);
        await store.scope(null);
        await store.scope('B');

        await expect(pressed).resolves.toEqual({ kind: 'unchanged' });
        expect(data.get(keptKeyFor('B')) ?? '').not.toContain(TICK.butter);
    });

    it('presses before and after the first scope are written in the order pressed (mutant: two waiting lines)', async () => {
        const { store, data } = setup();
        const servings = (count: number) => ({ type: 'setServings', recipeId: 'r1', servings: count }) as const;

        const early = store.dispatch(servings(5));
        const scoped = store.scope('A');
        const late = store.dispatch(servings(6));
        await Promise.all([early, scoped, late]);

        expect(data.get(KEY_A)).toContain('"servings":6');
    });

    it('a sign-out that waits for the lock leaves the next cook`s record (mutant: removes every key late)', async () => {
        const stored = serializeKeptDocument(makeDoc({ entries: { r1: makeCooking() } }));
        const locks = makeFakeLocks();
        const { store, data } = setup({ [keptKeyFor('B')]: stored }, locks);
        let free: () => void = () => undefined;
        await store.scope('A');
        data.set(keptKeyFor('B'), stored);
        const holding = locks(KEY_A, () => new Promise<void>((resolve) => (free = resolve)));

        await new Promise((resolve) => setTimeout(resolve, 0));

        const signingOut = store.scope(null);
        const next = store.scope('B');
        await new Promise((resolve) => setTimeout(resolve, 0));
        free();
        await Promise.all([holding, signingOut, next]);

        expect(data.has(keptKeyFor('B'))).toBe(true);
        expect(store.getSnapshot().status).toBe('ready');
    });

    it('a clear while the sign-out waits still leaves no key (mutant: the clear drops the sign-out`s removal)', async () => {
        const stored = serializeKeptDocument(makeDoc({ entries: { r1: makeCooking() } }));
        const locks = makeFakeLocks();
        const { store, data } = setup({}, locks);
        let free: () => void = () => undefined;
        await store.scope('A');
        data.set(KEY_A, stored);
        data.set(keptKeyFor('B'), stored);
        const holding = locks(KEY_A, () => new Promise<void>((resolve) => (free = resolve)));
        await new Promise((resolve) => setTimeout(resolve, 0));

        const signingOut = store.scope(null);
        const clearing = store.clear('A');
        await new Promise((resolve) => setTimeout(resolve, 0));
        free();
        await Promise.all([holding, signingOut, clearing]);

        expect(data.size).toBe(0);
        expect(store.getSnapshot().status).toBe('signedOut');
    });

    it('a clear after the sign-out leaves the store signed out (mutant: back to loading)', async () => {
        const { store } = setup();
        await store.scope('A');
        await store.scope(null);

        await store.clear('A');

        expect(store.getSnapshot().status).toBe('signedOut');
    });

    it('no locks: the snapshot changes, nothing is written, and warn is called once across two dispatches', async () => {
        const { store, calls, warn } = setup({}, null);

        await store.scope('A');
        await store.dispatch(tick);
        await store.dispatch({ ...tick, line: TICK.salt });

        expect(docOf(store.getSnapshot()).entries['r1']).toMatchObject({ ticks: [TICK.butter, TICK.salt] });
        expect(calls.write).toBe(0);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    it('no locks: a serving count stays in memory and storage gets no write (a reader whose ticks never persist)', async () => {
        const { store, calls, data } = setup({}, null);

        await store.scope('A');
        await store.dispatch({ type: 'setServings', recipeId: 'r1', servings: 6 });

        expect(docOf(store.getSnapshot()).entries['r1']).toMatchObject({ servings: 6 });
        expect(calls.write).toBe(0);
        expect(data.size).toBe(0);
    });

    it('a dispatch waiting on the lock when the cook signs out writes nothing and changes nothing', async () => {
        const base = makeFakeLocks();
        let held: Promise<void> | undefined = undefined;
        let release: () => void = () => undefined;
        let entered: () => void = () => undefined;
        const inLock = new Promise<void>((resolve) => {
            entered = resolve;
        });
        const locks: ExclusiveRunner = (name, work) =>
            base(name, async () => {
                if (held !== undefined) {
                    entered();
                    await held;
                }

                return work();
            });
        const { store, calls, data } = setup({}, locks);

        await store.scope('A');
        held = new Promise<void>((resolve) => {
            release = resolve;
        });
        const writesBefore = calls.write;
        const waiting = store.dispatch(tick);

        await inLock;

        const signingOut = store.scope(null);

        release();
        await signingOut;

        expect(await waiting).toEqual({ kind: 'unchanged' });
        expect(calls.write).toBe(writesBefore);
        expect(data.has(KEY_A)).toBe(false);
    });

    it('joined writes nothing and leave the snapshot as it is', async () => {
        const stored = serializeKeptDocument(makeDoc({ entries: { r1: makeCooking() } }));
        const { store, calls } = setup({ [KEY_A]: stored });

        await store.scope('A');
        const before = store.getSnapshot();
        const outcome = await store.dispatch({ type: 'startSession', recipeId: 'r1', step: { index: 0, digest: 'd' } });

        expect(outcome.kind).toBe('joined');
        expect(calls.write).toBe(0);
        expect(store.getSnapshot()).toBe(before);
    });
});

describe('reread and snapshot identity', () => {
    it('a re-read with a newer stored rev notifies and makes zero writes (mutant: a re-read that writes)', async () => {
        const { store, data, calls } = setup({ [KEY_A]: serializeKeptDocument(makeDoc({ rev: 1 })) });
        const listener = vi.fn();

        await store.scope('A');
        store.subscribe(listener);
        data.set(KEY_A, serializeKeptDocument(makeDoc({ rev: 7, entries: { r1: makeCooking() } })));
        await store.reread();

        expect(docOf(store.getSnapshot()).rev).toBe(7);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(calls.write).toBe(0);
    });

    it('an external change (storage event) triggers a re-read', async () => {
        const { store, data, fire } = setup({ [KEY_A]: serializeKeptDocument(makeDoc({ rev: 1 })) });

        await store.scope('A');
        data.set(KEY_A, serializeKeptDocument(makeDoc({ rev: 3 })));
        fire();
        await vi.waitFor(() => expect(docOf(store.getSnapshot()).rev).toBe(3));
    });

    it('a re-read of a key another tab cleared shows no session', async () => {
        const { store, data } = setup({
            [KEY_A]: serializeKeptDocument(makeDoc({ rev: 2, entries: { r1: makeCooking() } })),
        });

        await store.scope('A');
        data.delete(KEY_A);
        await store.reread();

        expect(docOf(store.getSnapshot()).entries).toEqual({});
    });

    it('a record recreated at the same rev with other content is a change (mutant: compares revs)', async () => {
        const { store, data } = setup({ [KEY_A]: serializeKeptDocument(makeDoc({ rev: 2 })) });
        const listener = vi.fn();

        await store.scope('A');
        store.subscribe(listener);
        data.set(KEY_A, serializeKeptDocument(makeDoc({ rev: 2, entries: { r1: makeCooking() } })));
        await store.reread();

        expect(listener).toHaveBeenCalledTimes(1);
        expect(docOf(store.getSnapshot()).entries['r1']).toBeDefined();
    });

    it('a re-read of an unreadable value keeps the open session (left for the next locked write)', async () => {
        const entry = makeCooking();
        const { store, data } = setup({ [KEY_A]: serializeKeptDocument(makeDoc({ rev: 2, entries: { r1: entry } })) });

        await store.scope('A');
        data.set(KEY_A, '{');
        await store.reread();

        expect(docOf(store.getSnapshot()).entries['r1']).toEqual(entry);
    });

    it('getSnapshot returns the same object until something changes', async () => {
        const { store } = setup();

        await store.scope('A');

        expect(store.getSnapshot()).toBe(store.getSnapshot());
    });
});
