import type { KeptDocument } from '@commise/features-recipes/session';
import { describe, expect, it } from 'vitest';

import { HOUR, MINUTE, T0, iso, makeCookingEntry, makeRinging, makeRunning } from '../../__fixtures__/makeKept.js';
import { homeSessionsOf, reconcileOrder, type HomeOrder } from '../homeSessions.js';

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
        const doc = docOf({ page: { kind: 'page', ticks: [], lastTouch: iso(T0) }, cook: makeCookingEntry() });

        expect(idsOf(doc)).toEqual(['cook']);
    });

    it('drops a session that is 24 h idle, and keeps it one ms before', () => {
        const doc = docOf({ a: makeCookingEntry() });

        expect(idsOf(doc, T0 + 24 * HOUR)).toEqual([]);
        expect(idsOf(doc, T0 + 24 * HOUR - 1)).toEqual(['a']);
    });

    it('orders by last touch, newest first, then by recipe id', () => {
        const doc = docOf({
            c: makeCookingEntry({ lastTouch: iso(T0 - MINUTE) }),
            b: makeCookingEntry(),
            a: makeCookingEntry({ lastTouch: iso(T0 - MINUTE) }),
        });

        expect(idsOf(doc)).toEqual(['b', 'a', 'c']);
    });

    it('compares instants, not their text, across offsets', () => {
        const doc = docOf({
            older: makeCookingEntry({ lastTouch: '2026-06-01T13:30:00.000+02:00' }),
            newer: makeCookingEntry({ lastTouch: '2026-06-01T12:00:00.000Z' }),
        });

        expect(idsOf(doc)).toEqual(['newer', 'older']);
    });

    it.each([
        ['ringing', makeRinging(1, T0 - MINUTE, 'old')],
        ['running past its end and not yet rung', makeRunning(1, T0, 'old')],
    ])('puts a session with a %s timer first', (_name, timer) => {
        const doc = docOf({ new: makeCookingEntry(), old: makeCookingEntry({ lastTouch: iso(T0 - HOUR) }) }, [timer]);

        expect(idsOf(doc)).toEqual(['old', 'new']);
    });

    it('does not move a session up for a timer still running', () => {
        const doc = docOf({ new: makeCookingEntry(), old: makeCookingEntry({ lastTouch: iso(T0 - HOUR) }) }, [
            makeRunning(1, T0 + 1, 'old'),
        ]);

        expect(idsOf(doc)).toEqual(['new', 'old']);
    });

    it('hands each session its own entry and timers', () => {
        const timer = makeRunning(1, T0 + HOUR, 'a');
        const doc = docOf({ a: makeCookingEntry(), b: makeCookingEntry() }, [timer]);

        expect(homeSessionsOf(doc, iso(T0))).toEqual([
            { recipeId: 'a', entry: doc.entries['a'], timers: [timer] },
            { recipeId: 'b', entry: doc.entries['b'], timers: [] },
        ]);
    });
});

const EMPTY: HomeOrder = { order: [], removed: {} };
const start = (...order: readonly string[]): HomeOrder => ({ order, removed: {} });

describe('reconcileOrder (R3, KTD4)', () => {
    it('keeps the shown order when the live order changes, and appends a new session at the end', () => {
        expect(reconcileOrder(start('a', 'b'), ['c', 'b', 'a']).order).toEqual(['a', 'b', 'c']);
        expect(reconcileOrder(EMPTY, ['a', 'b']).order).toEqual(['a', 'b']);
    });

    it('returns an ended session to its old index on Undo (mutant: append)', () => {
        const ended = reconcileOrder(start('a', 'b', 'c'), ['a', 'c']);

        expect(ended.order).toEqual(['a', 'c']);
        expect(reconcileOrder(ended, ['a', 'c', 'b']).order).toEqual(['a', 'b', 'c']);
    });

    it('End A, End B, Undo B restores B, whether the ends arrive one by one or together', () => {
        const apart = reconcileOrder(reconcileOrder(start('a', 'b', 'c'), ['b', 'c']), ['c']);
        const together = reconcileOrder(start('a', 'b', 'c'), ['c']);

        expect(apart).toEqual(together);
        expect(reconcileOrder(apart, ['c', 'b']).order).toEqual(['b', 'c']);
    });

    it('clamps a recorded index past the end of a shorter list', () => {
        const ended = reconcileOrder(start('a', 'b', 'c'), ['a', 'b']);

        expect(reconcileOrder(ended, ['c']).order).toEqual(['c']);
    });

    it('forgets a recorded index once the id is back', () => {
        const back = reconcileOrder(reconcileOrder(start('a', 'b'), ['b']), ['b', 'a']);

        expect(back.removed).toEqual({});
    });

    it('over every sequence of live sets: holds exactly the live ids, and never reorders survivors', () => {
        const liveSets = [[], ['a'], ['b'], ['c'], ['a', 'b'], ['a', 'c'], ['b', 'c'], ['a', 'b', 'c']];
        let states = [start('a', 'b', 'c')];

        for (let round = 0; round < 3; round += 1) {
            states = states.flatMap((state) =>
                liveSets.map((live) => {
                    const next = reconcileOrder(state, live);
                    const kept = state.order.filter((id) => live.includes(id));

                    expect([...next.order].sort()).toEqual(live);
                    expect(next.order.filter((id) => kept.includes(id))).toEqual(kept);

                    return next;
                }),
            );
        }
    });
});
