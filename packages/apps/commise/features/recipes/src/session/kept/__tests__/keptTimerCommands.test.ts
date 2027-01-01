/**
 * The kept `timer` command and the limit on `restoreSession`. The command runs the cooking-core reducer on
 * the timers as just re-read, so the limit, the ordinals and the rematch have one owner and are read inside the
 * lock (ADR-0094 section 6). `restoreSession` re-admits an End's timers through the reducer's `readmit`, refused whole
 * at the limit.
 */
import type { TimerCommand } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { applyKeptCommand, type EndedSnapshot, type KeptCommand, type KeptOutcome } from '../keptCommands.js';
import { activeTimerOf } from '../keptTimerAdapter.js';
import type { KeptDocument } from '../keptRecord.js';

import {
    HOUR,
    iso,
    makeCooking,
    makeDoc,
    makeEnded,
    makePaused,
    makeTimer,
    T0,
    timerId,
} from '../__fixtures__/keptFixtures.js';

const NOW = T0 + HOUR / 2;
const run = (doc: KeptDocument, command: KeptCommand): KeptOutcome => applyKeptCommand(doc, command, iso(NOW));

const applied = (outcome: KeptOutcome): KeptDocument => {
    if (outcome.kind !== 'applied') {
        throw new Error(`expected applied, got ${outcome.kind}`);
    }

    return outcome.doc;
};

const START = {
    kind: 'start',
    id: timerId(9),
    recipeId: 'r1',
    stepIndex: 3,
    stepDigest: 's1:0000000d',
    label: undefined,
    origin: { kind: 'offer', lineIndex: null },
    durationMs: 10 * 60_000,
    nowMs: NOW,
} as const;

describe('the kept timer command', () => {
    it('starts a timer in the record: running, with the end, the origin and no label', () => {
        const doc = applied(run(makeDoc(), { type: 'timer', command: { ...START, limit: 1 }, undo: [] }));

        expect(doc.rev).toBe(2);
        expect(doc.timers).toEqual([
            {
                id: timerId(9),
                recipeId: 'r1',
                stepIndex: 3,
                stepDigest: 's1:0000000d',
                ordinal: 1,
                run: 1,
                durationMs: 10 * 60_000,
                origin: { kind: 'offer', lineIndex: null },
                state: 'running',
                endsAt: iso(NOW + 10 * 60_000),
            },
        ]);
    });

    // The limit is read from the document as just re-read, so a second start that finds the
    // first one stored is refused, and nothing is written for it.
    it('refuses a start at the limit, read from the document as re-read, and writes nothing', () => {
        const stored = makeDoc({ timers: [makeTimer({ id: timerId(1), endsAt: iso(NOW + HOUR) })] });
        const outcome = run(stored, { type: 'timer', command: { ...START, limit: 1 }, undo: [] });

        expect(outcome).toEqual({ kind: 'refused', reason: 'limit' });
    });

    it('allows a start up to the limit, and gives it the lowest free ordinal on its step', () => {
        const stored = makeDoc({ timers: [makeTimer({ id: timerId(1), endsAt: iso(NOW + HOUR) })] });
        const doc = applied(run(stored, { type: 'timer', command: { ...START, limit: 2 }, undo: [] }));

        expect(doc.timers.map((t) => [t.id, t.ordinal])).toEqual([
            [timerId(1), 1],
            [timerId(9), 2],
        ]);
    });

    it("counts the cook's held Undo when it numbers a start (the record does not hold the Undo)", () => {
        const held = { ...activeTimerOf(makePaused({ id: timerId(5), ordinal: 1 })) };

        if (held.kind !== 'paused') {
            throw new Error('expected a paused timer');
        }

        const doc = applied(run(makeDoc(), { type: 'timer', command: { ...START, limit: 5 }, undo: [held] }));

        expect(doc.timers[0]?.ordinal).toBe(2);
    });

    it('a pause keeps the instant the cook paused at, and pausedAt is that instant', () => {
        const stored = makeDoc({ timers: [makeTimer({ endsAt: iso(NOW + HOUR) })] });
        const doc = applied(
            run(stored, {
                type: 'timer',
                command: { kind: 'pause', id: timerId(1), run: 1, nowMs: NOW },
                undo: [],
            }),
        );

        expect(doc.timers[0]).toMatchObject({ state: 'paused', remainingMs: HOUR, pausedAt: iso(NOW) });
    });

    it('is unchanged when the command does nothing (a stale pause of a paused timer)', () => {
        const stored = makeDoc({ timers: [makePaused()] });

        expect(
            run(stored, {
                type: 'timer',
                command: { kind: 'pause', id: timerId(1), run: 1, nowMs: NOW },
                undo: [],
            }),
        ).toEqual({ kind: 'unchanged' });
    });

    it('settles first as the reducer does: a timer past its end is ringing in the record, with the event dropped', () => {
        const stored = makeDoc({ timers: [makeTimer({ endsAt: iso(NOW - 1000) })] });
        const doc = applied(run(stored, { type: 'timer', command: { kind: 'ring', nowMs: NOW }, undo: [] }));

        expect(doc.timers[0]).toMatchObject({ state: 'ringing', endedAt: iso(NOW - 1000) });
    });

    it("keeps an endedAway timer's announcedAt through a command that does not touch it", () => {
        const away = makeEnded('endedAway', { announcedAt: iso(T0 + 5) });
        const stored = makeDoc({ timers: [away, makeTimer({ id: timerId(2), endsAt: iso(NOW + HOUR), ordinal: 2 })] });
        const doc = applied(
            run(stored, {
                type: 'timer',
                command: { kind: 'pause', id: timerId(2), run: 1, nowMs: NOW },
                undo: [],
            }),
        );

        expect(doc.timers[0]).toEqual(away);
    });

    // A timer whose recipe has no steps is not moved, so it keeps its step and ordinal.
    it('a rematch with no move for a timer keeps its step and ordinal (a recipe with no steps)', () => {
        const stored = makeDoc({ timers: [makeTimer({ stepIndex: 4, ordinal: 2 })] });

        expect(run(stored, { type: 'timer', command: { kind: 'rematch', moves: [], nowMs: NOW }, undo: [] })).toEqual({
            kind: 'unchanged',
        });
    });

    it('a rematch moves a timer to the step it matched, and keeps its digest and ordinal when free', () => {
        const stored = makeDoc({ timers: [makeTimer({ stepIndex: 3 })] });
        const doc = applied(
            run(stored, {
                type: 'timer',
                command: {
                    kind: 'rematch',
                    moves: [{ id: timerId(1), stepIndex: 1, stepDigest: 's1:00000001' }],
                    nowMs: NOW,
                },
                undo: [],
            }),
        );

        expect(doc.timers[0]).toMatchObject({ stepIndex: 1, stepDigest: 's1:00000001', ordinal: 1 });
    });

    it("touches only the session's last touch, and no other recipe's timers", () => {
        const stored = makeDoc({
            entries: { r1: makeCooking() },
            timers: [makeTimer({ recipeId: 'other', endsAt: iso(NOW + HOUR) })],
        });
        const doc = applied(run(stored, { type: 'timer', command: { ...START, limit: 5 }, undo: [] }));

        expect(doc.entries).toEqual({ r1: makeCooking({ lastTouch: iso(NOW) }) });
        expect(doc.timers[0]).toEqual(stored.timers[0]);
    });
});

describe('silence, in the record', () => {
    const silence = (over: { id?: string; run?: number } = {}) =>
        ({
            type: 'timer',
            command: { kind: 'silence', id: timerId(1), run: 1, nowMs: NOW, ...over },
            undo: [],
        }) as const;
    const ringing = makeDoc({ timers: [makeEnded('ringing')] });

    it('stamps announcedAt with the clock of the command, since the cook heard this timer', () => {
        expect(applied(run(ringing, silence())).timers).toEqual([makeEnded('endedAway', { announcedAt: iso(NOW) })]);
    });

    it('stamps a timer the record still held as running, which the same command rang first', () => {
        const due = makeDoc({ timers: [makeTimer({ endsAt: iso(NOW - 1000) })] });

        expect(applied(run(due, silence())).timers[0]).toMatchObject({ state: 'endedAway', announcedAt: iso(NOW) });
    });

    it('marks the named timer alone as heard: another that ended unheard stays so', () => {
        const unheard = makeEnded('endedAway', { id: timerId(2), ordinal: 2 });
        const after = applied(run(makeDoc({ timers: [makeEnded('ringing'), unheard] }), silence()));

        expect(after.timers[0]).toEqual(makeEnded('endedAway', { announcedAt: iso(NOW) }));
        expect(after.timers[1]).toEqual(unheard);
    });

    it.each([
        ['the timer was already ended away, unheard', makeEnded('endedAway'), {}],
        ['the command names another run', makeEnded('ringing'), { run: 2 }],
    ])('stamps nothing when %s, while another timer falls due in the same command', (_name, target, over) => {
        const doc = makeDoc({
            timers: [target, makeTimer({ id: timerId(2), endsAt: iso(NOW - 1000), ordinal: 2 })],
        });
        const after = applied(run(doc, silence(over)));

        expect(after.timers[1]).toMatchObject({ state: 'ringing' });
        expect(after.timers.filter((t) => 'announcedAt' in t)).toEqual([]);
    });

    it('does not carry the stamp into the run that added time starts', () => {
        const silenced = applied(run(ringing, silence()));
        const added = applied(
            run(silenced, {
                type: 'timer',
                command: { kind: 'addTime', id: timerId(1), run: 1, addMs: 60_000, nowMs: NOW },
                undo: [],
            }),
        );

        expect(added.timers[0]).not.toHaveProperty('announcedAt');
    });

    it('leaves no stamp on a ringing timer that only the restore rule turned', () => {
        const settled = applied(
            run(ringing, {
                type: 'timer',
                command: { kind: 'settleAway', heldElsewhere: false, nowMs: NOW },
                undo: [],
            }),
        );

        expect(settled.timers[0]).toMatchObject({ state: 'endedAway' });
        expect(settled.timers[0]).not.toHaveProperty('announcedAt');
    });
});

describe('two Undos against the record, limit 10', () => {
    const heldOf = (n: number) => {
        const held = activeTimerOf(makePaused({ id: timerId(n), ordinal: n }));

        if (held.kind !== 'paused') {
            throw new Error('expected a paused timer');
        }

        return held;
    };

    const nine = makeDoc({
        timers: Array.from({ length: 9 }, (_, i) =>
            makeTimer({ id: timerId(i + 1), endsAt: iso(NOW + HOUR), ordinal: i + 1 }),
        ),
    });
    const restore = (id: string) => ({ kind: 'restore', id, limit: 10, nowMs: NOW }) as const;

    it('takes the first of two quick restores, refuses the second, and a start at ten', () => {
        const first = applied(
            run(nine, { type: 'timer', command: restore(timerId(11)), undo: [heldOf(11), heldOf(12)] }),
        );

        expect(first.timers.map((t) => t.id)).toEqual([...nine.timers.map((t) => t.id), timerId(11)]);
        expect(run(first, { type: 'timer', command: restore(timerId(12)), undo: [heldOf(12)] })).toEqual({
            kind: 'refused',
            reason: 'limit',
        });
        expect(run(first, { type: 'timer', command: { ...START, id: timerId(13), limit: 10 }, undo: [] })).toEqual({
            kind: 'refused',
            reason: 'limit',
        });
    });

    it('numbers a start 1 when the only holder of the step is the Undo of the same offer', () => {
        const offered = activeTimerOf(makePaused({ id: timerId(5), origin: { kind: 'offer', lineIndex: 0 } }));

        if (offered.kind !== 'paused') {
            throw new Error('expected a paused timer');
        }

        const doc = applied(run(makeDoc(), { type: 'timer', command: { ...START, limit: 10 }, undo: [offered] }));

        expect(doc.timers[0]?.ordinal).toBe(1);
    });
});

describe('restoreSession, re-admitted through the reducer', () => {
    const entry = makeCooking();

    /** The copy `endSession` answers for the session with these timers, which Undo hands back. */
    const snapshotOf = (timers: KeptDocument['timers']): EndedSnapshot => {
        const outcome = run(makeDoc({ entries: { r1: entry }, timers }), { type: 'endSession', recipeId: 'r1' });

        if (outcome.kind !== 'applied' || outcome.ended === undefined) {
            throw new Error('no copy');
        }

        return outcome.ended;
    };

    it('is refused whole past the limit: the entry does not come back either, and nothing is written', () => {
        const snapshot = snapshotOf([
            makeTimer({ id: timerId(1), endsAt: iso(NOW + HOUR) }),
            makePaused({ id: timerId(2), ordinal: 2 }),
        ]);
        const other = makeDoc({ timers: [makeTimer({ id: timerId(3), recipeId: 'other', endsAt: iso(NOW + HOUR) })] });

        expect(run(other, { type: 'restoreSession', snapshot, limit: 2 })).toEqual({
            kind: 'refused',
            reason: 'limit',
        });
    });

    it('is allowed exactly at the limit', () => {
        const snapshot = snapshotOf([makeTimer({ id: timerId(1), endsAt: iso(NOW + HOUR) })]);
        const other = makeDoc({
            timers: [makeTimer({ id: timerId(3), recipeId: 'other', stepIndex: 0, endsAt: iso(NOW + HOUR) })],
        });
        const back = applied(run(other, { type: 'restoreSession', snapshot, limit: 2 }));

        expect(back.entries['r1']).toEqual(entry);
        expect(back.timers.map((t) => t.id)).toEqual([timerId(3), timerId(1)]);
    });

    it('a timer past its end comes back ringing, at its own end', () => {
        const snapshot = snapshotOf([makeTimer({ id: timerId(1), endsAt: iso(NOW - 1000) })]);
        const back = applied(run(makeDoc(), { type: 'restoreSession', snapshot, limit: 10 }));

        expect(back.timers[0]).toMatchObject({ state: 'ringing', endedAt: iso(NOW - 1000) });
    });

    it('an ordinal that another timer now holds on the step is renumbered to the lowest free one', () => {
        const snapshot = snapshotOf([makeTimer({ id: timerId(1), ordinal: 1, endsAt: iso(NOW + HOUR) })]);
        const held = makeDoc({ timers: [makeTimer({ id: timerId(4), ordinal: 1, endsAt: iso(NOW + HOUR) })] });
        const back = applied(run(held, { type: 'restoreSession', snapshot, limit: 10 }));

        expect(back.timers.find((t) => t.id === timerId(1))?.ordinal).toBe(2);
    });

    it('keeps announcedAt of an endedAway timer it brings back', () => {
        const away = makeEnded('endedAway', { announcedAt: iso(T0 + 5) });
        const back = applied(run(makeDoc(), { type: 'restoreSession', snapshot: snapshotOf([away]), limit: 10 }));

        expect(back.timers[0]).toEqual(away);
    });
});

describe('a timer the cook touches keeps the session alive (S4a R5)', () => {
    const touched = iso(T0);
    const other = makeCooking({ lastTouch: touched });
    const withTimer = (timer: KeptDocument['timers'][number]): KeptDocument =>
        makeDoc({ entries: { r1: makeCooking({ lastTouch: touched }), other }, timers: [timer] });
    const by = (kind: 'pause' | 'resume' | 'cancel' | 'stop') =>
        ({ kind, id: timerId(1), run: 1, nowMs: NOW }) as const;
    const due = makeTimer({ endsAt: iso(T0 + 1000) });

    it.each<[string, KeptDocument, TimerCommand]>([
        ['start', makeDoc({ entries: { r1: other, other } }), { ...START, limit: 10 }],
        ['pause', withTimer(makeTimer()), by('pause')],
        ['resume', withTimer(makePaused()), by('resume')],
        ['cancel', withTimer(makeTimer()), by('cancel')],
        ['stop', withTimer(makeEnded('ringing')), by('stop')],
        ['addTime', withTimer(makeTimer()), { kind: 'addTime', id: timerId(1), run: 1, addMs: 60_000, nowMs: NOW }],
        ['silence', withTimer(makeEnded('ringing')), { kind: 'silence', id: timerId(1), run: 1, nowMs: NOW }],
    ])("%s stamps its recipe's entry and no other", (_kind, doc, command) => {
        const next = applied(run(doc, { type: 'timer', command, undo: [] }));

        expect(next.entries['r1'].lastTouch).toBe(iso(NOW));
        expect(next.entries['other']).toEqual(other);
    });

    it.each<[string, KeptDocument, TimerCommand]>([
        ['ring', withTimer(due), { kind: 'ring', nowMs: NOW }],
        ['settleAway', withTimer(due), { kind: 'settleAway', heldElsewhere: false, nowMs: NOW }],
        [
            'rematch',
            withTimer(makeTimer()),
            { kind: 'rematch', moves: [{ id: timerId(1), stepIndex: 1, stepDigest: 's1:00000001' }], nowMs: NOW },
        ],
    ])('%s is not the cook: it writes the timer and stamps nothing', (_kind, doc, command) => {
        const next = applied(run(doc, { type: 'timer', command, undo: [] }));

        expect(next.entries).toEqual(doc.entries);
    });

    it('makes no entry for a recipe with no session', () => {
        const next = applied(run(makeDoc(), { type: 'timer', command: { ...START, limit: 10 }, undo: [] }));

        expect(next.entries).toEqual({});
    });
});

describe('a timer action of the cook touches the session of that timer only', () => {
    const touched = iso(T0);

    it("a pause of the second recipe's timer leaves the first recipe's entry as it was", () => {
        const first = makeCooking({ lastTouch: touched });
        const doc = makeDoc({
            entries: { a: first, b: makeCooking({ lastTouch: touched }) },
            timers: [makeTimer({ recipeId: 'a' }), makeTimer({ id: timerId(2), ordinal: 2, recipeId: 'b' })],
        });

        const next = applied(
            run(doc, { type: 'timer', command: { kind: 'pause', id: timerId(2), run: 1, nowMs: NOW }, undo: [] }),
        );

        expect(next.entries['a']).toEqual(first);
        expect(next.entries['b'].lastTouch).toBe(iso(NOW));
    });

    it('a silence stamps announcedAt and touches the session in one write', () => {
        const doc = makeDoc({
            entries: { r1: makeCooking({ lastTouch: touched }) },
            timers: [makeEnded('ringing')],
        });

        const next = applied(
            run(doc, { type: 'timer', command: { kind: 'silence', id: timerId(1), run: 1, nowMs: NOW }, undo: [] }),
        );

        expect(next.entries['r1'].lastTouch).toBe(iso(NOW));
        expect(next.timers).toEqual([makeEnded('endedAway', { announcedAt: iso(NOW) })]);
        expect(next.rev).toBe(doc.rev + 1);
    });
});

describe('alerted and alertMissed, in the record', () => {
    const command = (kind: 'alerted' | 'alertMissed') =>
        ({ type: 'timer', command: { kind, id: timerId(1), run: 1, nowMs: NOW }, undo: [] }) as const;
    // The store tells `onEnded` before it writes `ring`, so `alerted` meets a record that still says running.
    const due = makeDoc({
        entries: { r1: makeCooking() },
        timers: [makeTimer({ endsAt: iso(NOW - 1000) })],
    });

    it('ends a due timer silently, and the late ring writes nothing over it', () => {
        const heard = applied(run(due, command('alerted')));

        expect(heard.timers).toEqual([expect.objectContaining({ state: 'endedAway' })]);
        expect(heard.timers[0]).not.toHaveProperty('announcedAt');
        expect(run(heard, { type: 'timer', command: { kind: 'ring', nowMs: NOW + 1 }, undo: [] }).kind).toBe(
            'unchanged',
        );
    });

    it('is no act of the cook: the session is not touched', () => {
        const heard = applied(run(due, command('alerted')));

        expect(heard.entries).toEqual(due.entries);
        expect(applied(run(heard, command('alertMissed'))).entries).toEqual(due.entries);
    });

    it('rings again after a missed alert', () => {
        const back = applied(run(applied(run(due, command('alerted'))), command('alertMissed')));

        expect(back.timers).toEqual([expect.objectContaining({ state: 'ringing' })]);
    });
});
