/**
 * The timer model over arbitrary command sequences. The clock moves in random steps, BACKWARDS as well as forwards and by
 * more than a day (a device clock change), and commands name timers from the ones started so far, so stale and
 * misplaced commands are common. A caller mints a fresh id for every start it sends, so the generator does too.
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { isInvalidTimerDurationError } from '../errors.js';
import {
    MAX_TIMER_MS,
    MIN_TIMER_MS,
    NO_TIMER,
    reduceTimer,
    timeLeftMs,
    type ActiveTimer,
    type TimerCommand,
    type TimerEvent,
    type TimerOrigin,
    type TimerState,
} from '../timer.js';

type Template =
    | { readonly kind: 'start'; readonly durationMs: number; readonly step: number; readonly origin: TimerOrigin }
    | { readonly kind: 'pause' | 'resume' | 'cancel' | 'stop' | 'silence' | 'discardUndo'; readonly pick: number }
    | { readonly kind: 'addTime'; readonly pick: number; readonly addMs: number }
    | { readonly kind: 'rematch'; readonly picks: readonly number[]; readonly steps: readonly number[] }
    | { readonly kind: 'restore'; readonly pick: number }
    | { readonly kind: 'ring' | 'settleAway' };

/** The most timers the generated callers allow: the limit in force today (1) and the one S6.U1 brings (10). */
const LIMITS = [1, 10] as const;

interface Step {
    readonly template: Template;
    readonly advanceMs: number;
}

const templateArb: fc.Arbitrary<Template> = fc.oneof(
    fc.record({
        kind: fc.constant('start' as const),
        durationMs: fc.integer({ min: MIN_TIMER_MS, max: 3_600_000 }),
        step: fc.integer({ min: 0, max: 2 }),
        origin: fc.constantFrom(
            { kind: 'offer', lineIndex: 1 } as const,
            { kind: 'offer', lineIndex: null } as const,
            { kind: 'added' } as const,
        ),
    }),
    fc.record({
        kind: fc.constantFrom(
            'pause' as const,
            'resume' as const,
            'cancel' as const,
            'stop' as const,
            'silence' as const,
            'discardUndo' as const,
        ),
        pick: fc.nat(),
    }),
    fc.record({
        kind: fc.constant('rematch' as const),
        picks: fc.array(fc.nat(), { maxLength: 4 }),
        steps: fc.array(fc.integer({ min: 0, max: 2 }), { maxLength: 4 }),
    }),
    fc.record({
        kind: fc.constant('addTime' as const),
        pick: fc.nat(),
        addMs: fc.integer({ min: MIN_TIMER_MS, max: 600_000 }),
    }),
    fc.record({ kind: fc.constant('restore' as const), pick: fc.nat() }),
    fc.record({ kind: fc.constantFrom('ring' as const, 'settleAway' as const) }),
);

const limitArb = fc.constantFrom(...LIMITS);

const stepsArb = fc.array(
    fc.record({ template: templateArb, advanceMs: fc.integer({ min: -2 * MAX_TIMER_MS, max: 4_000_000 }) }),
    // `max`: the default size builds sequences too short to hold two Undos at once.
    { maxLength: 40, size: 'max' },
);

/**
 * Commands as a caller sends them: every start gets a fresh id, and the rest name a timer started so far and the run
 * that timer is in now, as a row on screen would (a timer that is gone, or never started, is named at run 1).
 */
function commandFor(
    template: Template,
    startedSoFar: number,
    nowMs: number,
    limit: number,
    state: TimerState,
): TimerCommand {
    const pickedId = (pick: number) => `t${pick % (startedSoFar + 1)}`;
    const runOf = (id: string) => holdersOf(state).find((t) => t.id === id)?.run ?? 1;

    switch (template.kind) {
        case 'start':
            return {
                kind: 'start',
                id: `t${startedSoFar}`,
                recipeId: 'r',
                stepIndex: template.step,
                stepDigest: `s1:${String(template.step).padStart(8, '0')}`,
                label: undefined,
                origin: template.origin,
                durationMs: template.durationMs,
                limit,
                nowMs,
            };
        case 'ring':
            return { kind: 'ring', nowMs };
        case 'restore':
            // Mostly a held timer, so two of them come back in either order; sometimes one that is not held.
            return {
                kind: 'restore',
                id: state.undo[template.pick % (state.undo.length + 1)]?.id ?? 't0',
                limit,
                nowMs,
            };
        case 'settleAway':
            return { kind: 'settleAway', heldElsewhere: nowMs % 2 === 0, nowMs };
        case 'rematch':
            return {
                kind: 'rematch',
                moves: template.picks.map((pick, i) => ({
                    id: pickedId(pick),
                    stepIndex: template.steps[i] ?? 0,
                    stepDigest: `s1:${String(template.steps[i] ?? 0).padStart(8, '0')}`,
                })),
                nowMs,
            };
        case 'addTime':
            return {
                kind: 'addTime',
                id: pickedId(template.pick),
                run: runOf(pickedId(template.pick)),
                addMs: template.addMs,
                nowMs,
            };
        case 'discardUndo':
            return { kind: 'discardUndo', id: pickedId(template.pick), nowMs };
        default:
            return { kind: template.kind, id: pickedId(template.pick), run: runOf(pickedId(template.pick)), nowMs };
    }
}

interface Trace {
    readonly command: TimerCommand;
    readonly before: TimerState;
    readonly after: TimerState;
    readonly events: readonly TimerEvent[];
    readonly nowMs: number;
}

/** Run the steps, treating only the typed duration refusal as "no change". Any other error fails the property. */
function trace(steps: readonly Step[], limit: number): readonly Trace[] {
    const out: Trace[] = [];
    let state = NO_TIMER;
    let nowMs = 1_000_000;
    let startedSoFar = 0;

    for (const step of steps) {
        nowMs += step.advanceMs;
        const command = commandFor(step.template, startedSoFar, nowMs, limit, state);
        let next = { state, events: [] as readonly TimerEvent[] };

        try {
            next = reduceTimer(state, command);

            if (command.kind === 'start') {
                startedSoFar += 1;
            }
        } catch (error) {
            if (!isInvalidTimerDurationError(error)) {
                throw error;
            }
        }

        out.push({ command, before: state, after: next.state, events: next.events, nowMs });
        state = next.state;
    }

    return out;
}

const stepsWithLimit = fc.tuple(stepsArb, limitArb);

/** Every timer that holds a number: the list and the held Undos. */
const holdersOf = (state: TimerState): readonly ActiveTimer[] => [...state.timers, ...state.undo];

const idsOf = (timers: readonly ActiveTimer[]): readonly string[] => timers.map((t) => t.id);

describe('the timer model over any command sequence', () => {
    it('emits ended at most once per (id, run), only on an edge into ringing', () => {
        fc.assert(
            fc.property(stepsWithLimit, ([steps, limit]) => {
                const seen = new Set<string>();

                for (const { before, events, nowMs } of trace(steps, limit)) {
                    for (const event of events) {
                        const key = `${event.id}:${event.run}`;

                        expect(seen.has(key)).toBe(false);
                        seen.add(key);
                        // TEST-CHANGE (S3a.U3 C1 item 3, AR2; qse 0075): a command settles first, so the timer
                        // that rang may be stopped or restarted by that same command. The check reads the state
                        // before the command: the timer was running in that run and its end had passed.
                        const was = holdersOf(before).find((t) => t.id === event.id);

                        expect(was?.kind === 'running' && was.run === event.run && was.endsAt <= nowMs).toBe(true);
                        expect(before.timers.find((t) => t.id === event.id)?.kind).not.toBe('ringing');
                    }
                }
            }),
            { numRuns: 500 },
        );
    });

    it('changes the held Undos only as each command may', () => {
        fc.assert(
            fc.property(stepsWithLimit, ([steps, limit]) => {
                for (const { command, before, after } of trace(steps, limit)) {
                    const held = idsOf(before.undo);
                    const now = idsOf(after.undo);

                    switch (command.kind) {
                        case 'cancel':
                            // A refused or stale cancel adds nothing; a real one adds exactly its id, last.
                            expect(now).toEqual(now.length === held.length ? held : [...held, command.id]);
                            break;

                        case 'restore':
                        case 'discardUndo':
                            expect(now).toEqual(
                                now.length === held.length ? held : held.filter((id) => id !== command.id),
                            );
                            break;

                        case 'start':
                            for (const gone of before.undo.filter((t) => !now.includes(t.id))) {
                                expect([gone.recipeId, gone.stepIndex, gone.origin.kind, command.origin.kind]).toEqual([
                                    command.recipeId,
                                    command.stepIndex,
                                    'offer',
                                    'offer',
                                ]);
                            }

                            expect(now.every((id) => held.includes(id))).toBe(true);
                            break;

                        case 'rematch':
                            expect(now).toEqual(held);
                            break;

                        default:
                            expect(after.undo).toBe(before.undo);
                    }
                }
            }),
            { numRuns: 500 },
        );
    });

    it('reaches two held Undos, so the rules above are not true only of an empty list', () => {
        const sampled = fc.sample(stepsWithLimit, { numRuns: 500, seed: 1 });

        expect(sampled.some(([steps, limit]) => trace(steps, limit).some(({ after }) => after.undo.length > 1))).toBe(
            true,
        );
    });

    it('never holds two timers with one id, the Undo id beside a live timer of it, or more timers than the limit', () => {
        fc.assert(
            fc.property(stepsWithLimit, ([steps, limit]) => {
                for (const { after } of trace(steps, limit)) {
                    const ids = holdersOf(after).map((t) => t.id);

                    expect(new Set(ids).size).toBe(ids.length);
                    expect(after.timers.length).toBeLessThanOrEqual(limit);
                }
            }),
            { numRuns: 500 },
        );
    });

    it('numbers the timers and the held Undo on one recipe and step without a repeat', () => {
        fc.assert(
            fc.property(stepsWithLimit, ([steps, limit]) => {
                for (const { after } of trace(steps, limit)) {
                    const keys = holdersOf(after).map((t) => `${t.recipeId}/${t.stepIndex}/${t.ordinal}`);

                    expect(new Set(keys).size).toBe(keys.length);
                    expect(holdersOf(after).every((t) => Number.isInteger(t.ordinal) && t.ordinal >= 1)).toBe(true);
                }
            }),
            { numRuns: 500 },
        );
    });

    it('keeps a paused timer at the same time left until something resumes, cancels or stops it', () => {
        fc.assert(
            fc.property(stepsWithLimit, ([steps, limit]) => {
                const pausedLeft = new Map<string, number>();

                for (const { after } of trace(steps, limit)) {
                    const pausedNow = new Set<string>();

                    for (const timer of after.timers) {
                        if (timer.kind !== 'paused') {
                            continue;
                        }

                        expect(timer.remainingMs).toBeLessThanOrEqual(timer.durationMs);
                        expect(timer.remainingMs).toBeGreaterThan(0);

                        const before = pausedLeft.get(timer.id);

                        if (before !== undefined) {
                            expect(timer.remainingMs).toBe(before);
                        }

                        pausedLeft.set(timer.id, timer.remainingMs);
                        pausedNow.add(timer.id);
                    }

                    for (const id of [...pausedLeft.keys()]) {
                        if (!pausedNow.has(id)) {
                            pausedLeft.delete(id);
                        }
                    }
                }
            }),
        );
    });

    it('measures a running timer against the clock: the time it loses is exactly the time that passed', () => {
        fc.assert(
            fc.property(
                stepsWithLimit,
                fc.integer({ min: -2 * MAX_TIMER_MS, max: 2 * MAX_TIMER_MS }),
                ([steps, limit], probe) => {
                    for (const { after } of trace(steps, limit)) {
                        for (const timer of after.timers) {
                            if (timer.kind !== 'running') {
                                continue;
                            }

                            const first = Math.min(probe, timer.endsAt);
                            const second = Math.min(probe + 1_000, timer.endsAt);

                            expect(timeLeftMs(timer, first) - timeLeftMs(timer, second)).toBe(second - first);
                            expect(timeLeftMs(timer, timer.endsAt + 1)).toBe(0);
                        }
                    }
                },
            ),
        );
    });

    /**
     * A timer keeps the origin it started with through every command, so the row keeps its name after "+ time", a
     * ring, an Undo or a reload's settle. The one change allowed is a rematch that moved the timer off its step text:
     * an offer then forgets its line (`lineIndex: null`) and nothing else. Mutant: one command resets the origin.
     */
    it('keeps the origin a timer started with, in every command sequence', () => {
        fc.assert(
            fc.property(stepsWithLimit, ([steps, limit]) => {
                const startedAs = new Map<string, TimerOrigin>();

                for (const { command, after } of trace(steps, limit)) {
                    if (command.kind === 'start' && !startedAs.has(command.id)) {
                        startedAs.set(command.id, command.origin);
                    }

                    for (const timer of holdersOf(after)) {
                        const expected = startedAs.get(timer.id);

                        if (expected !== undefined && timer.origin.kind === 'offer' && expected.kind === 'offer') {
                            if (command.kind === 'rematch' && timer.origin.lineIndex === null) {
                                startedAs.set(timer.id, timer.origin);
                            }
                        }

                        expect(timer.origin).toEqual(startedAs.get(timer.id));
                    }
                }
            }),
            { numRuns: 500 },
        );
    });
});
