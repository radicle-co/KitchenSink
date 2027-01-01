import { describe, expect, it } from 'vitest';

import { applyKeptCommand, snapshotForEnd, type KeptCommand, type KeptOutcome } from '../keptCommands.js';
import { parseKeptDocument, serializeKeptDocument, type KeptDocument } from '../keptRecord.js';

import {
    HOUR,
    iso,
    makeCooking,
    makeDoc,
    makePage,
    makePaused,
    makeTimer,
    T0,
    timerId,
} from '../__fixtures__/keptFixtures.js';
import { TICK } from '../../../detail/__fixtures__/tickKeys.js';

const NOW = iso(T0 + HOUR);
const digestOf = (n: string): string => `s1:${n.padStart(8, '0')}`;
const STEPS = ['a', 'b', 'c', 'd', 'e'].map(digestOf);
const step = (index: number) => ({ index, digest: STEPS[index] ?? digestOf('z') });

const run = (doc: KeptDocument, command: KeptCommand, now = NOW): KeptOutcome => applyKeptCommand(doc, command, now);

const applied = (outcome: KeptOutcome): KeptDocument => {
    if (outcome.kind !== 'applied') {
        throw new Error(`expected applied, got ${outcome.kind}`);
    }

    return outcome.doc;
};

describe('absent-entry rule (ADR-0094 section 6)', () => {
    const doc = makeDoc({ entries: { other: makeCooking() } });

    it.each<KeptCommand>([
        { type: 'setStep', recipeId: 'r1', step: step(1) },
        {
            type: 'tickLine',
            recipeId: 'r1',
            line: { stepIndex: 0, stepDigest: STEPS[0] ?? '', lineIndex: 0 },
            ticked: true,
        },
        { type: 'advanceStep', recipeId: 'r1', from: step(0), mark: step(0), to: step(1) },
        { type: 'finish', recipeId: 'r1' },
    ])('$type on a recipe with no cooking entry changes nothing (mutant: applied to a stale copy)', (command) => {
        expect(run(doc, command)).toEqual({ kind: 'unchanged' });
        expect(run(makeDoc({ entries: { r1: makePage() } }), command)).toEqual({ kind: 'unchanged' });
    });

    it('tickPage on an absent entry creates a page entry; unticking nothing changes nothing', () => {
        const next = applied(run(doc, { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true }));

        expect(next.entries['r1']).toEqual({ kind: 'page', ticks: [TICK.butter], lastTouch: NOW });
        expect(next.rev).toBe(doc.rev + 1);
        expect(run(doc, { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: false })).toEqual({
            kind: 'unchanged',
        });
    });
});

describe('page ticks', () => {
    it('ticks and unticks on a page entry and on a cooking entry, idempotently', () => {
        const page = makeDoc({ entries: { r1: makePage({ ticks: [TICK.salt] }) } });
        const ticked = applied(run(page, { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true }));

        expect(ticked.entries['r1']).toMatchObject({ kind: 'page', ticks: [TICK.salt, TICK.butter] });
        expect(run(ticked, { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true })).toEqual({
            kind: 'unchanged',
        });

        const cooking = makeDoc({ entries: { r1: makeCooking({ ticks: [TICK.salt] }) } });
        const off = applied(run(cooking, { type: 'tickPage', recipeId: 'r1', line: TICK.salt, ticked: false }));

        expect(off.entries['r1']).toMatchObject({ kind: 'cooking', ticks: [] });
    });

    it('finish of another recipe leaves a page entry', () => {
        const doc = makeDoc({ entries: { r1: makePage({ ticks: [TICK.salt] }), r2: makeCooking() } });
        const next = applied(run(doc, { type: 'finish', recipeId: 'r2' }));

        expect(next.entries['r1']).toEqual(doc.entries['r1']);
        expect(next.entries['r2']).toBeUndefined();
    });
});

describe('startSession', () => {
    it('makes a session at the page step with the page ticks and servings (mutant: the start resets ticks)', () => {
        const doc = makeDoc({ entries: { r1: makePage({ ticks: [TICK.salt], servings: 6, pageStep: step(3) }) } });
        const next = applied(run(doc, { type: 'startSession', recipeId: 'r1', step: step(3) }));

        expect(next.entries['r1']).toEqual({
            kind: 'cooking',
            step: step(3),
            marks: [],
            lineTicks: [],
            ticks: [TICK.salt],
            servings: 6,
            lastTouch: NOW,
        });
    });

    it('makes a session at the given step from nothing', () => {
        const next = applied(run(makeDoc(), { type: 'startSession', recipeId: 'r1', step: step(0) }));

        expect(next.entries['r1']).toMatchObject({ kind: 'cooking', step: step(0), ticks: [] });
    });

    it.each([
        { name: 'nothing stored, 6 given', given: 6, expected: 6 },
        { name: 'a page with 8, 6 given', page: 8, given: 6, expected: 6 },
        { name: 'a page with 8, nothing given', page: 8, expected: 8 },
    ])('the given count wins, and without one the page count stays: $name', ({ page, given, expected }) => {
        const doc = makeDoc(page === undefined ? {} : { entries: { r1: makePage({ servings: page }) } });
        const next = applied(run(doc, { type: 'startSession', recipeId: 'r1', step: step(0), servings: given }));

        expect(next.entries['r1']).toMatchObject({ servings: expected });
    });

    it('leaves the count out when none is stored or given', () => {
        const next = applied(run(makeDoc(), { type: 'startSession', recipeId: 'r1', step: step(0) }));

        expect(next.entries['r1']).not.toHaveProperty('servings');
    });

    it('over a cooking entry joins it, writes nothing, and returns that entry step (mutant: overwrites)', () => {
        const doc = makeDoc({ entries: { r1: makeCooking({ step: step(3), ticks: [TICK.butter] }) } });
        const outcome = run(doc, { type: 'startSession', recipeId: 'r1', step: step(0) });

        expect(outcome).toEqual({ kind: 'joined', step: step(3) });
    });

    it('over a cooking entry keeps its own count when another is given (mutant: a join writes the count)', () => {
        const doc = makeDoc({ entries: { r1: makeCooking({ step: step(3), servings: 8 }) } });

        expect(run(doc, { type: 'startSession', recipeId: 'r1', step: step(0), servings: 6 })).toEqual({
            kind: 'joined',
            step: step(3),
        });
    });
});

describe('the two "Start from step 1" commands', () => {
    const doc = makeDoc({
        entries: { r1: makeCooking({ step: step(3), ticks: [TICK.butter], marks: [step(1)] }) },
        timers: [makeTimer({ recipeId: 'r1' })],
    });

    it('Resume reset: a new entry at step 1 with no marks or ticks, and the recipe timers end', () => {
        const next = applied(run(doc, { type: 'resetSession', recipeId: 'r1', step: step(0) }));

        expect(next.entries['r1']).toEqual({
            kind: 'cooking',
            step: step(0),
            marks: [],
            lineTicks: [],
            ticks: [],
            lastTouch: NOW,
        });
        expect(next.timers).toEqual([]);
    });

    it('Before you start: startSession at step 1 leaves the record as it was and returns step 4', () => {
        expect(run(doc, { type: 'startSession', recipeId: 'r1', step: step(0) })).toEqual({
            kind: 'joined',
            step: step(3),
        });
    });
});

describe('session commands', () => {
    const doc = makeDoc({ entries: { r1: makeCooking({ step: step(1) }) }, timers: [makeTimer({ recipeId: 'r1' })] });

    it('setStep moves the step and touches the entry; rev goes up by one', () => {
        const next = applied(run(doc, { type: 'setStep', recipeId: 'r1', step: step(2) }));

        expect(next.entries['r1']).toMatchObject({ step: step(2), lastTouch: NOW });
        expect(next.rev).toBe(doc.rev + 1);
    });

    it('tickLine ticks and unticks one line, idempotently', () => {
        const line = { stepIndex: 1, stepDigest: step(1).digest, lineIndex: 0 };
        const on = applied(run(doc, { type: 'tickLine', recipeId: 'r1', line, ticked: true }));

        expect(on.entries['r1']).toMatchObject({ lineTicks: [line] });
        expect(run(on, { type: 'tickLine', recipeId: 'r1', line, ticked: true })).toEqual({ kind: 'unchanged' });
        expect(applied(run(on, { type: 'tickLine', recipeId: 'r1', line, ticked: false })).entries['r1']).toMatchObject(
            {
                lineTicks: [],
            },
        );
    });

    it('finish removes the entry and keeps the timers (ADR-0094 section 2)', () => {
        const next = applied(run(doc, { type: 'finish', recipeId: 'r1' }));

        expect(next.entries['r1']).toBeUndefined();
        expect(next.timers).toEqual(doc.timers);
    });

    it("endSession removes the entry and its timers, not another recipe's", () => {
        const other = makeTimer({ id: timerId(2), recipeId: 'r2' });
        const next = applied(run({ ...doc, timers: [...doc.timers, other] }, { type: 'endSession', recipeId: 'r1' }));

        expect(next.entries['r1']).toBeUndefined();
        expect(next.timers).toEqual([other]);
    });
});

describe('rebind (ADR-0094 section 9)', () => {
    const stepsNow = ['a', 'c', 'd', 'e'].map(digestOf);

    it('with no steps (gone or noSteps) it changes nothing', () => {
        const doc = makeDoc({ entries: { r1: makeCooking({ step: { index: 4, digest: digestOf('c') } }) } });

        expect(run(doc, { type: 'rebind', recipeId: 'r1', stepDigests: [] })).toEqual({ kind: 'unchanged' });
    });

    it('marks and line ticks move with their single step; one with no single match is dropped (ADR-0094 section 9)', () => {
        const entry = makeCooking({
            step: { index: 2, digest: digestOf('c') },
            marks: [
                { index: 2, digest: digestOf('c') },
                { index: 1, digest: digestOf('b') },
            ],
            lineTicks: [
                { stepIndex: 3, stepDigest: digestOf('d'), lineIndex: 1 },
                { stepIndex: 1, stepDigest: digestOf('b'), lineIndex: 0 },
            ],
        });
        const next = applied(
            run(makeDoc({ entries: { r1: entry } }), { type: 'rebind', recipeId: 'r1', stepDigests: stepsNow }),
        );

        expect(next.entries['r1']).toMatchObject({
            step: { index: 1, digest: digestOf('c') },
            marks: [{ index: 1, digest: digestOf('c') }],
            lineTicks: [{ stepIndex: 2, stepDigest: digestOf('d'), lineIndex: 1 }],
        });
    });
});

describe('rebind of two steps with the same words', () => {
    it('keeps each tick and each mark once when both land on the step that is left', () => {
        const stir = digestOf('a');
        const entry = makeCooking({
            step: { index: 1, digest: digestOf('b') },
            marks: [
                { index: 0, digest: stir },
                { index: 2, digest: stir },
            ],
            lineTicks: [
                { stepIndex: 0, stepDigest: stir, lineIndex: 0 },
                { stepIndex: 2, stepDigest: stir, lineIndex: 0 },
            ],
        });

        const next = applied(
            run(makeDoc({ entries: { r1: entry } }), {
                type: 'rebind',
                recipeId: 'r1',
                stepDigests: [digestOf('b'), stir],
            }),
        );

        expect(next.entries['r1']).toMatchObject({
            marks: [{ index: 1, digest: stir }],
            lineTicks: [{ stepIndex: 1, stepDigest: stir, lineIndex: 0 }],
        });
    });
});

describe('ingredient ticks are content keys (ADR-0096)', () => {
    const NEWER = 'l2:deadbeef#0';

    it('ticking the second of two identical lines keeps the first, and unticking the first leaves the second', () => {
        const { twinFirst, twinSecond } = TICK;
        const page = makeDoc({ entries: { r1: makePage({ ticks: [twinFirst] }) } });
        const both = applied(run(page, { type: 'tickPage', recipeId: 'r1', line: twinSecond, ticked: true }));

        expect(both.entries['r1']).toMatchObject({ ticks: [twinFirst, twinSecond] });

        const off = applied(run(both, { type: 'tickPage', recipeId: 'r1', line: twinFirst, ticked: false }));

        expect(off.entries['r1']).toMatchObject({ ticks: [twinSecond] });
    });

    it('a newer version’s key survives a tick and an untick of another line (mutant: filter to l1)', () => {
        const raw = JSON.stringify(makeDoc({ entries: { r1: makePage({ ticks: [] }) } })).replace(
            '"ticks":[]',
            `"ticks":["${NEWER}"]`,
        );
        const parsed = parseKeptDocument(raw);

        if (parsed.kind !== 'ok') {
            throw new Error('the record with a newer key must parse');
        }

        const ticked = applied(run(parsed.doc, { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: true }));
        const unticked = applied(run(ticked, { type: 'tickPage', recipeId: 'r1', line: TICK.butter, ticked: false }));
        const reread = parseKeptDocument(serializeKeptDocument(unticked));

        expect(reread.kind === 'ok' ? reread.doc.entries['r1'] : undefined).toMatchObject({ ticks: [NEWER] });
    });

    it('rebind leaves page and cooking ticks exactly as they were: an ingredient tick is not a step mark', () => {
        const entry = makeCooking({
            step: { index: 2, digest: digestOf('c') },
            ticks: [TICK.butter, TICK.salt],
        });
        const next = applied(
            run(makeDoc({ entries: { r1: entry } }), {
                type: 'rebind',
                recipeId: 'r1',
                stepDigests: ['a', 'c', 'd', 'e'].map(digestOf),
            }),
        );

        // The step moved (the rebind did something), and the ingredient ticks did not.
        expect(next.entries['r1']).toMatchObject({ step: { index: 1 }, ticks: [TICK.butter, TICK.salt] });
    });

    it('rebind leaves a page entry and its ticks exactly as they were (mutant: rebind clears page ticks)', () => {
        const doc = makeDoc({ entries: { r1: makePage({ ticks: [TICK.butter, TICK.salt] }) } });
        const outcome = run(doc, { type: 'rebind', recipeId: 'r1', stepDigests: ['a', 'c'].map(digestOf) });
        const after = outcome.kind === 'unchanged' ? doc : applied(outcome);

        expect(after.entries['r1']).toEqual(doc.entries['r1']);
    });
});

describe('End then Undo (ADR-0094 section 2)', () => {
    const entry = makeCooking({ step: step(2), ticks: [TICK.butter], lastTouch: iso(T0) });
    const timer = makeTimer({ recipeId: 'r1', stepIndex: 2, stepDigest: step(2).digest, ordinal: 2 });
    const before = makeDoc({ entries: { r1: entry }, timers: [timer] });

    it('snapshotForEnd captures the entry and its timers, or nothing', () => {
        expect(snapshotForEnd(before, 'r1')).toEqual({ recipeId: 'r1', entry, timers: [timer] });
        expect(snapshotForEnd(before, 'nope')).toBeUndefined();
        expect(snapshotForEnd(makeDoc({ entries: { r1: makePage() } }), 'r1')).toBeUndefined();
    });

    it('brings the entry and its timers back unchanged in one write', () => {
        const ended = applied(run(before, { type: 'endSession', recipeId: 'r1' }));
        const snapshot = snapshotForEnd(before, 'r1');

        if (snapshot === undefined) {
            throw new Error('no snapshot');
        }

        // Before the timer's end: one that ended meanwhile comes back ringing (keptTimerCommands.test.ts).
        const back = applied(run(ended, { type: 'restoreSession', snapshot, limit: 10 }, iso(T0)));

        expect(back.entries).toEqual(before.entries);
        expect(back.timers).toEqual(before.timers);
        expect(back.rev).toBe(ended.rev + 1);
    });

    it('is dropped when a cooking entry for the recipe now exists', () => {
        const snapshot = snapshotForEnd(before, 'r1');

        if (snapshot === undefined) {
            throw new Error('no snapshot');
        }

        expect(run(before, { type: 'restoreSession', snapshot, limit: 10 })).toEqual({ kind: 'unchanged' });
    });

    it('ticks made on the page entry in the window are merged, not overwritten', () => {
        const snapshot = snapshotForEnd(before, 'r1');
        const ended = applied(run(before, { type: 'endSession', recipeId: 'r1' }));
        const withPage = applied(run(ended, { type: 'tickPage', recipeId: 'r1', line: TICK.salt, ticked: true }));

        if (snapshot === undefined) {
            throw new Error('no snapshot');
        }

        const back = applied(run(withPage, { type: 'restoreSession', snapshot, limit: 10 }));

        expect(back.entries['r1']).toMatchObject({ kind: 'cooking', ticks: [TICK.butter, TICK.salt] });
    });

    it.each([
        ['the page entry is newer, so its servings win', iso(T0 + HOUR), 6],
        ['the snapshot is newer, so its servings win', iso(T0 - HOUR), 4],
    ])('%s', (_name, pageTouch, expected) => {
        const snapshot = snapshotForEnd(
            makeDoc({ entries: { r1: makeCooking({ servings: 4, lastTouch: iso(T0) }) } }),
            'r1',
        );

        if (snapshot === undefined) {
            throw new Error('no snapshot');
        }

        const withPage = makeDoc({ entries: { r1: makePage({ servings: 6, lastTouch: pageTouch }) } });
        const back = applied(run(withPage, { type: 'restoreSession', snapshot, limit: 10 }));

        expect(back.entries['r1']).toMatchObject({ kind: 'cooking', servings: expected });
    });
});

describe('prune', () => {
    const old = iso(T0 - 25 * HOUR);

    it('removes an ended session with its timers and a 24 h-old page entry, keeps a live session, in one result', () => {
        const doc = makeDoc({
            entries: {
                ended: makeCooking({ lastTouch: old }),
                live: makeCooking(),
                stalePage: makePage({ lastTouch: old }),
            },
            timers: [
                makePaused({ id: timerId(1), recipeId: 'ended', remainingMs: 1, pausedAt: old }),
                makeTimer({ id: timerId(2), recipeId: 'live', endsAt: iso(T0 + 5 * HOUR) }),
            ],
        });
        const next = applied(run(doc, { type: 'prune' }, iso(T0)));

        expect(Object.keys(next.entries)).toEqual(['live']);
        expect(next.timers.map((t) => t.id)).toEqual([timerId(2)]);
        expect(next.rev).toBe(doc.rev + 1);
    });

    it('removes a session-less timer 24 h after its end and nothing else; no change gives unchanged', () => {
        const gone = makeTimer({ recipeId: 'x', endsAt: old });
        const doc = makeDoc({ timers: [gone] });

        expect(applied(run(doc, { type: 'prune' }, iso(T0))).timers).toEqual([]);
        expect(run(makeDoc({ entries: { live: makeCooking() } }), { type: 'prune' }, iso(T0))).toEqual({
            kind: 'unchanged',
        });
    });
});

describe('the recipe page’s commands', () => {
    const both = [
        ['a page entry', makePage({ ticks: [TICK.butter], servings: 6 })],
        ['a cooking entry', makeCooking({ ticks: [TICK.butter], servings: 6 })],
    ] as const;

    it.each(both)('clearPageTicks empties the ticks of %s and keeps the rest (mutant: entry removed)', (_, entry) => {
        const doc = applied(run(makeDoc({ entries: { r1: entry } }), { type: 'clearPageTicks', recipeId: 'r1' }));

        expect(doc.entries['r1']).toEqual({ ...entry, ticks: [], lastTouch: NOW });
    });

    it('clearPageTicks writes nothing with no tick to clear', () => {
        const doc = makeDoc({ entries: { r1: makePage() } });

        expect(run(doc, { type: 'clearPageTicks', recipeId: 'r1' }).kind).toBe('unchanged');
        expect(run(doc, { type: 'clearPageTicks', recipeId: 'gone' }).kind).toBe('unchanged');
    });

    it('clearPageMarks removes the ticks and the page step of a page entry in one change', () => {
        const entry = makePage({ ticks: [TICK.butter], pageStep: step(2), servings: 6 });
        const doc = applied(run(makeDoc({ entries: { r1: entry } }), { type: 'clearPageMarks', recipeId: 'r1' }));

        expect(doc.entries['r1']).toEqual({ kind: 'page', ticks: [], servings: 6, lastTouch: NOW });
    });

    it('clearPageMarks keeps a session its step, and writes nothing with no mark', () => {
        const entry = makeCooking({ ticks: [TICK.butter] });
        const doc = applied(run(makeDoc({ entries: { r1: entry } }), { type: 'clearPageMarks', recipeId: 'r1' }));

        expect(doc.entries['r1']).toEqual({ ...entry, ticks: [], lastTouch: NOW });
        expect(run(doc, { type: 'clearPageMarks', recipeId: 'r1' }).kind).toBe('unchanged');
        expect(run(makeDoc(), { type: 'clearPageMarks', recipeId: 'r1' }).kind).toBe('unchanged');
    });

    it('clearPageMarks removes a step mark from a page with no ticks (mutant: writes only when there are ticks)', () => {
        const entry = makePage({ ticks: [], pageStep: step(0) });
        const doc = applied(run(makeDoc({ entries: { r1: entry } }), { type: 'clearPageMarks', recipeId: 'r1' }));

        expect(doc.entries['r1']).toEqual({ kind: 'page', ticks: [], lastTouch: NOW });
    });

    it.each(both)('restoreTicks adds ticks back to %s and removes none', (_, entry) => {
        const doc = applied(
            run(makeDoc({ entries: { r1: entry } }), {
                type: 'restoreTicks',
                recipeId: 'r1',
                lines: [TICK.butter, TICK.salt],
            }),
        );

        expect(doc.entries).toMatchObject({ r1: { ticks: [TICK.butter, TICK.salt] } });
    });

    it('restoreTicks makes a page entry where the clear left none, and writes nothing when all are there', () => {
        const command = { type: 'restoreTicks', recipeId: 'r1', lines: [TICK.butter] } as const;
        const doc = applied(run(makeDoc(), command));

        expect(doc.entries['r1']).toEqual({ kind: 'page', ticks: [TICK.butter], lastTouch: NOW });
        expect(run(doc, command).kind).toBe('unchanged');
    });

    it('setServings keeps the count on a new page entry and on a cooking entry', () => {
        const page = applied(run(makeDoc(), { type: 'setServings', recipeId: 'r1', servings: 6 }));

        expect(page.entries['r1']).toEqual({ kind: 'page', ticks: [], servings: 6, lastTouch: NOW });

        const entry = makeCooking({ servings: 2 });
        const cooking = applied(
            run(makeDoc({ entries: { r1: entry } }), { type: 'setServings', recipeId: 'r1', servings: 6 }),
        );

        expect(cooking.entries['r1']).toEqual({ ...entry, servings: 6, lastTouch: NOW });
    });

    it('setServings writes nothing for the count already kept', () => {
        const doc = makeDoc({ entries: { r1: makePage({ servings: 6 }) } });

        expect(run(doc, { type: 'setServings', recipeId: 'r1', servings: 6 }).kind).toBe('unchanged');
    });

    it('setPageStep sets and removes the mark of a page entry', () => {
        const marked = applied(run(makeDoc(), { type: 'setPageStep', recipeId: 'r1', step: step(2) }));

        expect(marked.entries['r1']).toEqual({ kind: 'page', ticks: [], pageStep: step(2), lastTouch: NOW });

        const cleared = applied(run(marked, { type: 'setPageStep', recipeId: 'r1', step: undefined }));

        expect(cleared.entries['r1']).toEqual({ kind: 'page', ticks: [], lastTouch: NOW });
    });

    it('setPageStep on a session moves its step and keeps its marks, ticks and line ticks', () => {
        const entry = makeCooking({ step: step(1), marks: [step(0)], ticks: [TICK.butter] });
        const moved = applied(
            run(makeDoc({ entries: { r1: entry } }), { type: 'setPageStep', recipeId: 'r1', step: step(2) }),
        );

        expect(moved.entries['r1']).toEqual({ ...entry, step: step(2), lastTouch: NOW });
    });

    it('a step tap on the step the session is on writes nothing (mutant: a stale tab extends the 24 h)', () => {
        const doc = makeDoc({ entries: { r1: makeCooking({ step: step(1) }) } });

        expect(run(doc, { type: 'setPageStep', recipeId: 'r1', step: step(1) })).toEqual({ kind: 'unchanged' });
    });

    it('removing a mark from a session, or one that is not there, writes nothing', () => {
        const session = makeDoc({ entries: { r1: makeCooking() } });

        expect(run(session, { type: 'setPageStep', recipeId: 'r1', step: undefined }).kind).toBe('unchanged');
        expect(run(makeDoc(), { type: 'setPageStep', recipeId: 'r1', step: undefined }).kind).toBe('unchanged');
    });
});

describe('advanceStep (Next): the step and its mark in one write', () => {
    const doc = makeDoc({ entries: { r1: makeCooking({ step: step(1), marks: [step(0)] }) } });
    const next: KeptCommand = { type: 'advanceStep', recipeId: 'r1', from: step(1), mark: step(1), to: step(2) };

    it('moves to the next step, marks the one left, and touches the entry', () => {
        const after = applied(run(doc, next));

        expect(after.entries['r1']).toMatchObject({ step: step(2), marks: [step(0), step(1)], lastTouch: NOW });
    });

    it('does nothing when the session has left the step it was drawn for (mutant: no precondition)', () => {
        expect(run(applied(run(doc, next)), next)).toEqual({ kind: 'unchanged' });
    });

    it('does nothing when the stored step has other words than the one it was drawn from', () => {
        expect(run(doc, { ...next, from: { ...step(1), digest: step(3).digest } })).toEqual({ kind: 'unchanged' });
    });

    it('records the mark it is given, which need not be the stored step', () => {
        const after = applied(run(doc, { ...next, mark: step(3) }));

        expect(after.entries['r1']).toMatchObject({ step: step(2), marks: [step(0), step(3)] });
    });

    it('marks a step once when the cook passes it again', () => {
        const back = applied(run(applied(run(doc, next)), { type: 'setStep', recipeId: 'r1', step: step(1) }));

        expect(applied(run(back, next)).entries['r1']).toMatchObject({ marks: [step(0), step(1)] });
    });

    it('setStep keeps the marks', () => {
        const after = applied(run(doc, { type: 'setStep', recipeId: 'r1', step: step(3) }));

        expect(after.entries['r1']).toMatchObject({ marks: [step(0)] });
    });
});

describe('advanceStep with two steps of the same words', () => {
    const stir = digestOf('a');
    const chop = digestOf('b');

    it('refuses a Next drawn on the first of them when the record is on the second', () => {
        const doc = makeDoc({ entries: { r1: makeCooking({ step: { index: 2, digest: stir } }) } });

        expect(
            run(doc, {
                type: 'advanceStep',
                recipeId: 'r1',
                from: { index: 0, digest: stir },
                mark: { index: 0, digest: stir },
                to: { index: 1, digest: chop },
            }),
        ).toEqual({ kind: 'unchanged' });
    });

    it.each([
        ['the same words at another index', { index: 0, digest: stir }, { index: 2, digest: stir }],
        ['other words at the same index', { index: 1, digest: chop }, { index: 1, digest: stir }],
    ])('keeps the mark of %s', (_name, kept, left) => {
        const doc = makeDoc({ entries: { r1: makeCooking({ step: left, marks: [kept] }) } });

        const next = applied(
            run(doc, { type: 'advanceStep', recipeId: 'r1', from: left, mark: left, to: { index: 3, digest: chop } }),
        );

        expect(next.entries['r1']).toMatchObject({ marks: [kept, left] });
    });
});
