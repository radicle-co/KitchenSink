import type { KeptDocument } from '@commise/features-recipes/session';
import { describe, expect, it } from 'vitest';

import { HOUR, T0, iso, makeCooking, makeEnded, makeTimer, timerId } from '@commise/features-recipes/testing/session';
import { homeSessionsOf, reconcileOrder } from '../homeSessions.js';

const MINUTE = 60_000;
const running = (recipeId: string, endsAt: number, n = 1) =>
    makeTimer({ id: timerId(n), ordinal: n, recipeId, endsAt: iso(endsAt) });

const docOf = (entries: KeptDocument['entries'], timers: KeptDocument['timers'] = []): KeptDocument => ({
    v: 2,
    rev: 1,
    entries,
    timers,
});

const idsOf = (doc: KeptDocument, now = T0): readonly string[] =>
    homeSessionsOf(doc, iso(now)).map((session) => session.recipeId);

describe('homeSessionsOf (R1, R3, AE1, AE4)', () => {
    it('draws only cooking sessions, never a ticks-only page entry', () => {
        const doc = docOf({ page: { kind: 'page', ticks: [], lastTouch: iso(T0) }, cook: makeCooking() });

        expect(idsOf(doc)).toEqual(['cook']);
    });

    it('drops a session that is 24 h idle, and keeps it one ms before', () => {
        const doc = docOf({ a: makeCooking() });

        expect(idsOf(doc, T0 + 24 * HOUR)).toEqual([]);
        expect(idsOf(doc, T0 + 24 * HOUR - 1)).toEqual(['a']);
    });

    it('orders by last touch, newest first, then by recipe id', () => {
        const doc = docOf({
            c: makeCooking({ lastTouch: iso(T0 - MINUTE) }),
            b: makeCooking(),
            a: makeCooking({ lastTouch: iso(T0 - MINUTE) }),
        });

        expect(idsOf(doc)).toEqual(['b', 'a', 'c']);
    });

    it('compares instants, not their text, across offsets', () => {
        const doc = docOf({
            older: makeCooking({ lastTouch: '2026-06-01T13:30:00.000+02:00' }),
            newer: makeCooking({ lastTouch: '2026-06-01T12:00:00.000Z' }),
        });

        expect(idsOf(doc)).toEqual(['newer', 'older']);
    });

    it.each([
        ['ringing', makeEnded('ringing', { recipeId: 'old', endedAt: iso(T0 - MINUTE) })],
        ['silenced or ended while away', makeEnded('endedAway', { recipeId: 'old', endedAt: iso(T0 - MINUTE) })],
        ['running past its end and not yet rung', running('old', T0)],
    ])('puts a session with a %s timer first', (_name, timer) => {
        const doc = docOf({ new: makeCooking(), old: makeCooking({ lastTouch: iso(T0 - HOUR) }) }, [timer]);

        expect(idsOf(doc)).toEqual(['old', 'new']);
    });

    it('does not move a session up for a timer still running', () => {
        const doc = docOf({ new: makeCooking(), old: makeCooking({ lastTouch: iso(T0 - HOUR) }) }, [
            running('old', T0 + 1),
        ]);

        expect(idsOf(doc)).toEqual(['new', 'old']);
    });

    it('keeps a session 24 h past its timer’s end, not past its last touch', () => {
        const doc = docOf({ a: makeCooking() }, [running('a', T0 + 2 * HOUR)]);

        expect(idsOf(doc, T0 + 25 * HOUR)).toEqual(['a']);
        expect(idsOf(doc, T0 + 26 * HOUR)).toEqual([]);
    });

    it('puts a session first when any of its timers is done, not only the first one', () => {
        const doc = docOf({ new: makeCooking(), old: makeCooking({ lastTouch: iso(T0 - HOUR) }) }, [
            running('old', T0 + HOUR, 1),
            makeEnded('ringing', { id: timerId(2), recipeId: 'old', endedAt: iso(T0) }),
        ]);

        expect(idsOf(doc)).toEqual(['old', 'new']);
    });

    it('hands each session its own entry and timers', () => {
        const timer = running('a', T0 + HOUR);
        const doc = docOf({ a: makeCooking(), b: makeCooking() }, [timer]);

        expect(homeSessionsOf(doc, iso(T0))).toEqual([
            { recipeId: 'a', entry: doc.entries['a'], timers: [timer] },
            { recipeId: 'b', entry: doc.entries['b'], timers: [] },
        ]);
    });
});

/** The shown ids after each change in turn, starting from a visit that saw `start`. */
const shownAfter = (start: readonly string[], ...changes: readonly (readonly string[])[]): readonly string[] =>
    changes.reduce((order, live) => reconcileOrder(order.seen, live), { seen: start, shown: start }).shown;

describe('reconcileOrder (R3, KTD4)', () => {
    it('keeps the card order when the live order changes, and appends a new session at the end', () => {
        expect(shownAfter(['a', 'b'], ['c', 'b', 'a'])).toEqual(['a', 'b', 'c']);
        expect(shownAfter([], ['a', 'b'])).toEqual(['a', 'b']);
    });

    it('returns an ended session to its place on Undo (mutant: append)', () => {
        expect(shownAfter(['a', 'b', 'c'], ['a', 'c'])).toEqual(['a', 'c']);
        expect(shownAfter(['a', 'b', 'c'], ['a', 'c'], ['a', 'c', 'b'])).toEqual(['a', 'b', 'c']);
    });

    it('returns a card to its place while another is still away', () => {
        expect(shownAfter(['a', 'b', 'c'], ['a', 'c'], ['c'], ['c', 'b'])).toEqual(['b', 'c']);
        expect(shownAfter(['a', 'b', 'c'], ['a', 'c'], ['c'], ['c', 'b', 'a'])).toEqual(['a', 'b', 'c']);
    });

    it('over every sequence of live sets: shows exactly the live ids, in the order of the visit', () => {
        const liveSets = [[], ['a'], ['b'], ['c'], ['a', 'b'], ['a', 'c'], ['b', 'c'], ['a', 'b', 'c']];
        let seen: (readonly string[])[] = [['a', 'b', 'c']];

        for (let round = 0; round < 3; round += 1) {
            seen = seen.flatMap((before) =>
                liveSets.map((live) => {
                    const next = reconcileOrder(before, live);

                    expect(next.shown).toEqual(live);

                    return next.seen;
                }),
            );
        }
    });
});
