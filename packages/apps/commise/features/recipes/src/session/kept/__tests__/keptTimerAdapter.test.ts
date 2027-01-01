/**
 * The adapter between the kept record's timer (ISO instants, `state`) and the reducer's timer (ms, `kind`). The label
 * is never stored (ADR-0094 section 2), so it is dropped on the way out and absent on the way in.
 */
import type { ActiveTimer } from '@kitchensink/cooking-core';
import { describe, expect, it } from 'vitest';

import { HOUR, iso, makeEnded, makePaused, makeTimer, T0, timerId } from '../__fixtures__/keptFixtures.js';
import { activeTimerOf, keptTimerOf } from '../keptTimerAdapter.js';
import { keptTimerSchema } from '../keptRecord.js';

const SHARED = {
    id: timerId(1),
    recipeId: 'r1',
    stepIndex: 3,
    stepDigest: 's1:0000000d',
    ordinal: 1,
    run: 1,
    durationMs: HOUR,
    origin: { kind: 'added' },
} as const;

describe('activeTimerOf', () => {
    it('reads a running timer: the end becomes ms, and there is no label', () => {
        expect(activeTimerOf(makeTimer())).toEqual({
            ...SHARED,
            kind: 'running',
            endsAt: T0 + HOUR,
            label: undefined,
        });
    });

    it('reads a paused timer with the time left and the instant of the pause', () => {
        expect(activeTimerOf(makePaused({ remainingMs: 1234, pausedAt: iso(T0 + 3) }))).toEqual({
            ...SHARED,
            kind: 'paused',
            remainingMs: 1234,
            pausedAt: T0 + 3,
            label: undefined,
        });
    });

    it('reads a ringing and an endedAway timer at the instant each ended', () => {
        expect(activeTimerOf(makeEnded('ringing', { endedAt: iso(T0 + 5) }))).toEqual({
            ...SHARED,
            kind: 'ringing',
            endedAt: T0 + 5,
            label: undefined,
        });
        expect(activeTimerOf(makeEnded('endedAway', { endedAt: iso(T0 + 7), announcedAt: iso(T0 + 9) }))).toEqual({
            ...SHARED,
            kind: 'endedAway',
            endedAt: T0 + 7,
            label: undefined,
        });
    });
});

describe('keptTimerOf', () => {
    const base = { ...SHARED, label: { kind: 'typed', text: 'secret roast' } } as const;

    it('writes each state as the record holds it, with the instants as ISO strings and no label', () => {
        const all: readonly ActiveTimer[] = [
            { ...base, kind: 'running', endsAt: T0 + HOUR },
            { ...base, kind: 'paused', remainingMs: 4321, pausedAt: T0 + 2 },
            { ...base, kind: 'ringing', endedAt: T0 + 5 },
            { ...base, kind: 'endedAway', endedAt: T0 + 7 },
        ];

        for (const timer of all) {
            const written = keptTimerOf(timer, undefined);

            expect(keptTimerSchema.safeParse(written).success).toBe(true);
            expect(JSON.stringify(written)).not.toContain('secret roast');
        }

        expect(keptTimerOf(all[0], undefined)).toMatchObject({
            state: 'running',
            endsAt: iso(T0 + HOUR),
        });
        expect(keptTimerOf(all[3], undefined)).toMatchObject({
            state: 'endedAway',
            endedAt: iso(T0 + 7),
        });
    });

    it("writes the engine's pausedAt, never the clock of the write and never the prior's", () => {
        const paused: ActiveTimer = { ...base, kind: 'paused', remainingMs: 4321, pausedAt: T0 + 2 };

        for (const prior of [makePaused({ pausedAt: iso(T0 + 3) }), makeTimer(), undefined]) {
            expect(keptTimerOf(paused, prior)).toMatchObject({ pausedAt: iso(T0 + 2) });
        }
    });

    it('announcedAt carries only from an endedAway prior of the same run', () => {
        const away: ActiveTimer = { ...base, kind: 'endedAway', endedAt: T0 + 7 };
        const prior = makeEnded('endedAway', { announcedAt: iso(T0 + 9) });

        expect(keptTimerOf(away, prior)).toMatchObject({ announcedAt: iso(T0 + 9) });
        expect(keptTimerOf({ ...away, run: 2 }, prior)).not.toHaveProperty('announcedAt');
        expect(keptTimerOf(away, makeEnded('ringing'))).not.toHaveProperty('announcedAt');
        expect(keptTimerOf(away, undefined)).not.toHaveProperty('announcedAt');
    });

    it('carries the origin both ways, so an offered timer is still offered after a round trip', () => {
        const offered = makeTimer({ origin: { kind: 'offer', lineIndex: null } });

        expect(activeTimerOf(offered)).toMatchObject({ origin: { kind: 'offer', lineIndex: null } });
        expect(keptTimerOf(activeTimerOf(offered), offered)).toMatchObject({
            origin: { kind: 'offer', lineIndex: null },
        });
    });

    it('round-trips a stored timer of each state', () => {
        const stored = [
            makeTimer(),
            makePaused({ pausedAt: iso(T0 + 3) }),
            makeEnded('ringing'),
            makeEnded('endedAway', { announcedAt: iso(T0 + 9) }),
        ];

        for (const timer of stored) {
            expect(keptTimerOf(activeTimerOf(timer), timer)).toEqual(timer);
        }
    });
});
