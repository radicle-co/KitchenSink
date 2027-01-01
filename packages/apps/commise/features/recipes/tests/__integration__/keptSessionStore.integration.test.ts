import { cookingStepsOf, stepDigest } from '@kitchensink/cooking-core';
import { describe, expect, it, vi } from 'vitest';

import { makeFakeLocks, makeFakePort } from '../../src/session/kept/__fixtures__/fakeKeptPort.js';
import {
    HOUR,
    iso,
    makeCooking,
    makeDoc,
    makeTimer,
    T0,
    timerId,
} from '../../src/session/kept/__fixtures__/keptFixtures.js';
import { keptKeyFor, parseKeptDocument, serializeKeptDocument } from '../../src/session/kept/keptRecord.js';
import { createKeptSessionStore } from '../../src/session/kept/keptSessionStore.js';
import type { ExclusiveRunner } from '../../src/session/kept/keptPort.js';
import type { KeptCommand } from '../../src/session/kept/keptCommands.js';
import { TICK } from '../../src/detail/__fixtures__/tickKeys.js';

const KEY = keptKeyFor('A');
const NOW = iso(T0 + HOUR);
const step = (index: number) => ({ index, digest: `s1:0000000${index}` });
const line = { stepIndex: 1, stepDigest: 's1:00000001', lineIndex: 0 };

/** Two tabs: two stores over ONE port and ONE lock manager (so both queue on the same lock name). */
async function twoTabs(initial: Record<string, string> = {}, locks: ExclusiveRunner = makeFakeLocks()) {
    const fake = makeFakePort(initial);
    const make = () =>
        createKeptSessionStore({
            port: fake.port,
            exclusiveOf: () => locks,
            now: () => NOW,
            report: vi.fn(),
            warn: vi.fn(),
        });
    const [a, b] = [make(), make()];

    await a.scope('A');
    await b.scope('A');

    const stored = () => {
        const parsed = parseKeptDocument(fake.data.get(KEY) ?? null);

        if (parsed.kind !== 'ok') {
            throw new Error(`expected a stored document, got ${parsed.kind}`);
        }

        return parsed.doc;
    };

    return { ...fake, a, b, stored };
}

const withSession = serializeKeptDocument(makeDoc({ rev: 1, entries: { r1: makeCooking({ step: step(1) }) } }));
const setStep6: KeptCommand = { type: 'setStep', recipeId: 'r1', step: step(5) };
const tickButter: KeptCommand = { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true };

describe('two tabs over one record (ADR-0094 section 6)', () => {
    it('tab 1 writes step 6, then tab 2 at the older rev ticks butter: both are stored at rev 3 (mutant: last write wins)', async () => {
        const { a, b, stored } = await twoTabs({ [KEY]: withSession });

        await a.dispatch(setStep6);
        await b.dispatch(tickButter);

        expect(stored()).toMatchObject({
            rev: 3,
            entries: { r1: { kind: 'cooking', step: step(5), ticks: [TICK.butter] } },
        });
    });

    it('both tabs dispatch in the same tick and both changes survive (mutant: the write runs outside the lock)', async () => {
        const { a, b, stored } = await twoTabs({ [KEY]: withSession });

        await Promise.all([a.dispatch(setStep6), b.dispatch(tickButter)]);

        expect(stored()).toMatchObject({ rev: 3, entries: { r1: { step: step(5), ticks: [TICK.butter] } } });
    });

    it('two writes queued in the same tick on one store both survive (no queue means last write wins)', async () => {
        const { a, stored } = await twoTabs({ [KEY]: withSession });

        await Promise.all([a.dispatch(tickButter), a.dispatch({ ...tickButter, line: TICK.salt })]);

        expect(stored().entries['r1']).toMatchObject({ ticks: [TICK.butter, TICK.salt] });
    });

    it('tab 1 ends the session, then tab 2 at the older rev ticks a step line: no cooking entry exists (mutant: stale copy)', async () => {
        const { a, b, stored } = await twoTabs({ [KEY]: withSession });

        await a.dispatch({ type: 'endSession', recipeId: 'r1' });
        const outcome = await b.dispatch({ type: 'tickLine', recipeId: 'r1', line, ticked: true });

        expect(outcome).toEqual({ kind: 'unchanged' });
        expect(stored().entries['r1']).toBeUndefined();
    });

    it("startSession join: B starts, then A starts: the stored string is byte-identical after A, and A gets joined with B's step", async () => {
        const { a, b, data } = await twoTabs({
            [KEY]: serializeKeptDocument(makeDoc({ rev: 1, entries: { r1: makePageOnly() } })),
        });

        await b.dispatch({ type: 'startSession', recipeId: 'r1', step: step(3) });
        const afterB = data.get(KEY);
        const outcome = await a.dispatch({ type: 'startSession', recipeId: 'r1', step: step(0) });

        expect(outcome).toEqual({ kind: 'joined', step: step(3) });
        expect(data.get(KEY)).toBe(afterB);
    });
});

/** The digests the cook screen hands `rebind`: the real splitter skips blank steps, the real digest hashes each one. */
const digestsOfRecipe = (instructions: readonly string[]): string[] => {
    const steps = instructions.map((instruction, index) => ({ stepNumber: index + 1, instruction }));

    return cookingStepsOf(steps).map(({ stepNumber }) => stepDigest(instructions[stepNumber - 1] ?? ''));
};

describe('a recipe edited under a kept session (ADR-0094 section 9)', () => {
    const before = ['Cream the butter.', 'Beat in the eggs.', '   ', 'Fold in the flour.', 'Bake until golden.'];
    const beforeDigests = digestsOfRecipe(before);

    it('rebinds the kept step, a mark and a line tick onto the steps of the edited recipe, through the stored record', async () => {
        const kept = makeCooking({
            step: { index: 2, digest: beforeDigests[2] ?? '' },
            marks: [{ index: 1, digest: beforeDigests[1] ?? '' }],
            lineTicks: [{ stepIndex: 2, stepDigest: beforeDigests[2] ?? '', lineIndex: 0 }],
        });
        const { a, stored } = await twoTabs({
            [KEY]: serializeKeptDocument(makeDoc({ rev: 1, entries: { r1: kept } })),
        });

        await a.dispatch({
            type: 'rebind',
            recipeId: 'r1',
            stepDigests: digestsOfRecipe(['Heat the oven.', ...before]),
        });

        expect(stored().entries['r1']).toMatchObject({
            step: { index: 3, digest: beforeDigests[2] },
            marks: [{ index: 2, digest: beforeDigests[1] }],
            lineTicks: [{ stepIndex: 3, stepDigest: beforeDigests[2], lineIndex: 0 }],
        });
    });

    it('drops a mark and a line tick whose step was edited, and keeps the kept step at its clamped index', async () => {
        const kept = makeCooking({
            step: { index: 1, digest: beforeDigests[1] ?? '' },
            marks: [{ index: 1, digest: beforeDigests[1] ?? '' }],
            lineTicks: [{ stepIndex: 1, stepDigest: beforeDigests[1] ?? '', lineIndex: 0 }],
        });
        const { a, stored } = await twoTabs({
            [KEY]: serializeKeptDocument(makeDoc({ rev: 1, entries: { r1: kept } })),
        });

        await a.dispatch({
            type: 'rebind',
            recipeId: 'r1',
            stepDigests: digestsOfRecipe(before.map((text, i) => (i === 1 ? `${text} Add vanilla.` : text))),
        });

        expect(stored().entries['r1']).toMatchObject({ step: { index: 1 }, marks: [], lineTicks: [] });
    });
});

describe('a write never brings back a cleared or newer record (ADR-0094 sections 3, 4 and 6)', () => {
    it('B clears, then A, still holding the old session in memory, ticks: nothing from before the clear returns (mutant: base is memory when the key is absent)', async () => {
        const { a, b, stored } = await twoTabs({ [KEY]: withSession });

        await b.clear('A');
        await a.dispatch(tickButter);

        expect(stored().entries['r1']).toEqual({ kind: 'page', ticks: [TICK.butter], lastTouch: NOW });
    });

    it("A's write fails, then B writes, then A dispatches: A builds on B's stored document (mutant: base is A's memory)", async () => {
        const { a, b, stored, state } = await twoTabs({ [KEY]: withSession });

        state.failWrites = true;
        await a.dispatch(tickButter);
        state.failWrites = false;
        await b.dispatch({ ...tickButter, line: TICK.salt });
        await a.dispatch({ ...tickButter, line: TICK.pepper });

        expect(stored().entries['r1']).toMatchObject({ ticks: [TICK.salt, TICK.pepper] });
    });
});

describe('sign-out while a write waits (ADR-0094 section 4)', () => {
    it('leaves no cook.v2.* key (mutant: the clear outside the lock, or no generation check)', async () => {
        const base = makeFakeLocks();
        const door: { gate: Promise<void>; open: () => void } = { gate: Promise.resolve(), open: () => undefined };
        // Every section waits at the gate, so the dispatch is inside the lock, waiting, when the clear is asked for.
        const gated: ExclusiveRunner = (name, work) =>
            base(name, async () => {
                await door.gate;

                return work();
            });
        const { a, data } = await twoTabs({ [KEY]: withSession }, gated);
        door.gate = new Promise<void>((resolve) => {
            door.open = resolve;
        });
        const waiting = a.dispatch(tickButter);
        const clearing = a.clear('A');

        door.open();
        await Promise.all([waiting, clearing]);

        expect([...data.keys()].filter((k) => k.startsWith('cook.v2.'))).toEqual([]);
        expect(a.getSnapshot()).toEqual({ status: 'loading' });
    });
});

describe('sign-out during a write (ADR-0094 section 4)', () => {
    it("does not publish the signed-out cook's document as ready (mutant: no generation check after the write)", async () => {
        const fake = makeFakePort({ [KEY]: withSession });
        const door: { gate: Promise<void>; open: () => void; writing: boolean } = {
            gate: Promise.resolve(),
            open: () => undefined,
            writing: false,
        };
        const slowPort = {
            ...fake.port,
            write: async (key: string, value: string) => {
                door.writing = true;
                await door.gate;

                return fake.port.write(key, value);
            },
        };
        const locks = makeFakeLocks();
        const store = createKeptSessionStore({
            port: slowPort,
            exclusiveOf: () => locks,
            now: () => NOW,
            report: vi.fn(),
            warn: vi.fn(),
        });

        await store.scope('A');
        door.gate = new Promise<void>((resolve) => {
            door.open = resolve;
        });
        const writing = store.dispatch(tickButter);

        await vi.waitFor(() => expect(door.writing).toBe(true));
        const clearing = store.clear('A');

        door.open();
        await Promise.all([writing, clearing]);

        expect(store.getSnapshot()).toEqual({ status: 'loading' });
        expect(fake.data.has(KEY)).toBe(false);
    });

    it('answers unchanged for a write that ends after its cook has gone (mutant: applied is handed over)', async () => {
        const fake = makeFakePort({ [KEY]: withSession });
        const door = makeDoor();
        const write = vi.fn(async (key: string, value: string) => {
            await door.shut;

            return fake.port.write(key, value);
        });
        const locks = makeFakeLocks();
        const store = createKeptSessionStore({
            port: { ...fake.port, write },
            exclusiveOf: () => locks,
            now: () => NOW,
            report: vi.fn(),
            warn: vi.fn(),
        });

        await store.scope('A');
        const ending = store.dispatch({ type: 'endSession', recipeId: 'r1' });

        await vi.waitFor(() => {
            expect(write).toHaveBeenCalled();
        });
        const clearing = store.clear('A');

        door.open();
        await clearing;

        await expect(ending).resolves.toEqual({ kind: 'unchanged' });
    });

    it('answers unchanged, not refused, for a command whose cook has gone while it waited at the lock', async () => {
        const fake = makeFakePort({
            [KEY]: serializeKeptDocument(makeDoc({ timers: [makeTimer({ endsAt: iso(T0 + 2 * HOUR) })] })),
        });
        const door = makeDoor();
        let shut = Promise.resolve();
        const locks = makeFakeLocks();
        const asked = vi.fn();

        const lock: ExclusiveRunner = (name, work) => {
            asked();

            return shut.then(() => locks(name, work));
        };

        const store = createKeptSessionStore({
            port: fake.port,
            exclusiveOf: () => lock,
            now: () => NOW,
            report: vi.fn(),
            warn: vi.fn(),
        });

        await store.scope('A');
        asked.mockClear();
        shut = door.shut;
        const starting = store.dispatch({
            type: 'timer',
            undo: [],
            command: {
                kind: 'start',
                id: timerId(2),
                recipeId: 'r2',
                stepIndex: 0,
                stepDigest: 's1:00000001',
                durationMs: HOUR,
                label: undefined,
                origin: { kind: 'added' },
                limit: 1,
                nowMs: Date.parse(NOW),
            },
        });
        // Only now is the command past the store's first look at who is cooking.
        await vi.waitFor(() => {
            expect(asked).toHaveBeenCalled();
        });
        const clearing = store.clear('A');

        door.open();
        await clearing;

        await expect(starting).resolves.toEqual({ kind: 'unchanged' });
    });
});

describe('a write that fails after its cook has gone', () => {
    it("keeps nothing of that cook for the next one's first write (mutant: pending set for a cook who has gone)", async () => {
        const fake = makeFakePort({});
        const door = makeDoor();
        const write = vi.fn(async (key: string, value: string) => fake.port.write(key, value));
        write.mockImplementationOnce(async () => {
            await door.shut;

            return { ok: false, error: new Error('quota') };
        });
        const locks = makeFakeLocks();
        const report = vi.fn();
        const store = createKeptSessionStore({
            port: { ...fake.port, write },
            exclusiveOf: () => locks,
            now: () => NOW,
            report,
            warn: vi.fn(),
        });

        await store.scope('A');
        const writing = store.dispatch(tickButter);

        await vi.waitFor(() => {
            expect(write).toHaveBeenCalled();
        });
        const changing = store.scope('B');

        door.open();
        await Promise.all([writing, changing]);
        await store.dispatch({ type: 'tickPage', recipeId: 'r2', line: TICK.salt, ticked: true });

        const stored = parseKeptDocument(fake.data.get(keptKeyFor('B')) ?? null);

        expect(stored.kind === 'ok' && Object.keys(stored.doc.entries)).toEqual(['r2']);
        expect(report).toHaveBeenCalledTimes(1);
    });
});

/** A promise a test opens when it wants. */
function makeDoor(): { readonly shut: Promise<void>; readonly open: () => void } {
    let open = (): void => undefined;
    const shut = new Promise<void>((resolve) => {
        open = resolve;
    });

    return {
        shut,
        open: () => {
            open();
        },
    };
}

function makePageOnly() {
    return { kind: 'page' as const, ticks: [], lastTouch: iso(T0) };
}
