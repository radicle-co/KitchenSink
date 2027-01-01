/**
 * The v2 record is a one-way door (ADR 0094 section 2, ADR 0099 for v2), so its bytes are frozen here by a literal
 * written by hand. A rename that the writer and the reader share would pass a round trip, and only this test catches
 * it. A second test classifies every timer field by where its value comes from (ADR-0094 section 2), so a new field
 * fails until someone decides.
 */
import { describe, expect, it } from 'vitest';

import type {
    ActiveTimer,
    EndedAwayTimer,
    PausedTimer,
    RingingTimer,
    RunningTimer,
    TimerBase,
} from '@kitchensink/cooking-core';

import { keptTimerSchema, parseKeptDocument, serializeKeptDocument, type KeptDocument } from '../keptRecord.js';

import { tickKeyOf } from '../../../detail/__fixtures__/tickKeys.js';
import { makeEnded, makePaused, makeTimer, timerId } from '../__fixtures__/keptFixtures.js';

const GOLDEN_V2 =
    '{"v":2,"rev":7,"entries":{"r1":{"kind":"cooking","step":{"index":2,"digest":"s1:0000000c"},' +
    '"marks":[{"index":0,"digest":"s1:0000000a"}],"lineTicks":[{"stepIndex":1,"stepDigest":"s1:0000000b","lineIndex":3}],' +
    '"ticks":["l1:00000002#0"],"servings":4,"lastTouch":"2026-06-01T12:00:00.123Z"},' +
    '"r2":{"kind":"page","ticks":["l1:00000003#0"],"lastTouch":"2026-06-01T12:00:00.000Z"}},' +
    '"timers":[' +
    '{"id":"01890a5d-ac96-774b-8cb9-b22e1d4a0001","recipeId":"r1","stepIndex":2,"stepDigest":"s1:0000000c",' +
    '"ordinal":1,"run":1,"durationMs":5400000,"origin":{"kind":"offer","lineIndex":1},"state":"running","endsAt":"2026-06-01T13:30:00.250Z"},' +
    '{"id":"01890a5d-ac96-774b-8cb9-b22e1d4a0002","recipeId":"r1","stepIndex":2,"stepDigest":"s1:0000000c",' +
    '"ordinal":2,"run":3,"durationMs":600000,"origin":{"kind":"added"},"state":"paused","remainingMs":123456,' +
    '"pausedAt":"2026-06-01T12:05:00.500Z"},' +
    '{"id":"01890a5d-ac96-774b-8cb9-b22e1d4a0003","recipeId":"r2","stepIndex":0,"stepDigest":"s1:0000000a",' +
    '"ordinal":1,"run":2,"durationMs":5000,"origin":{"kind":"offer","lineIndex":null},"state":"ringing","endedAt":"2026-06-01T12:00:05.001Z"},' +
    '{"id":"01890a5d-ac96-774b-8cb9-b22e1d4a0004","recipeId":"r2","stepIndex":1,"stepDigest":"s1:0000000b",' +
    '"ordinal":2,"run":1,"durationMs":86400000,"origin":{"kind":"added"},"state":"endedAway","endedAt":"2026-06-02T12:00:00.000Z",' +
    '"announcedAt":"2026-06-02T12:30:00.999Z"}]}';

const EXPECTED_V2: KeptDocument = {
    v: 2,
    rev: 7,
    entries: {
        r1: {
            kind: 'cooking',
            step: { index: 2, digest: 's1:0000000c' },
            marks: [{ index: 0, digest: 's1:0000000a' }],
            lineTicks: [{ stepIndex: 1, stepDigest: 's1:0000000b', lineIndex: 3 }],
            ticks: [tickKeyOf(2)],
            servings: 4,
            lastTouch: '2026-06-01T12:00:00.123Z',
        },
        r2: { kind: 'page', ticks: [tickKeyOf(3)], lastTouch: '2026-06-01T12:00:00.000Z' },
    },
    timers: [
        {
            id: timerId(1),
            recipeId: 'r1',
            stepIndex: 2,
            stepDigest: 's1:0000000c',
            ordinal: 1,
            run: 1,
            durationMs: 5_400_000,
            origin: { kind: 'offer', lineIndex: 1 },
            state: 'running',
            endsAt: '2026-06-01T13:30:00.250Z',
        },
        {
            id: timerId(2),
            recipeId: 'r1',
            stepIndex: 2,
            stepDigest: 's1:0000000c',
            ordinal: 2,
            run: 3,
            durationMs: 600_000,
            origin: { kind: 'added' },
            state: 'paused',
            remainingMs: 123_456,
            pausedAt: '2026-06-01T12:05:00.500Z',
        },
        {
            id: timerId(3),
            recipeId: 'r2',
            stepIndex: 0,
            stepDigest: 's1:0000000a',
            ordinal: 1,
            run: 2,
            durationMs: 5_000,
            origin: { kind: 'offer', lineIndex: null },
            state: 'ringing',
            endedAt: '2026-06-01T12:00:05.001Z',
        },
        {
            id: timerId(4),
            recipeId: 'r2',
            stepIndex: 1,
            stepDigest: 's1:0000000b',
            ordinal: 2,
            run: 1,
            durationMs: 86_400_000,
            origin: { kind: 'added' },
            state: 'endedAway',
            endedAt: '2026-06-02T12:00:00.000Z',
            announcedAt: '2026-06-02T12:30:00.999Z',
        },
    ],
};

describe('the v2 kept record, frozen', () => {
    it('reads the hand-written literal as the expected document, with nothing dropped', () => {
        expect(parseKeptDocument(GOLDEN_V2)).toEqual({ kind: 'ok', doc: EXPECTED_V2, droppedTimerIds: [] });
    });

    it('writes the expected document as the literal, byte for byte (field names and order)', () => {
        expect(serializeKeptDocument(EXPECTED_V2)).toBe(GOLDEN_V2);
    });
});

/** Where a stored timer field gets its value (ADR-0094 section 2): the reducer, the record alone, or nowhere. */
const COMMON = [
    'id',
    'recipeId',
    'stepIndex',
    'stepDigest',
    'ordinal',
    'run',
    'durationMs',
    'origin',
    'state',
] as const;

const FIELD_SOURCES = {
    running: { reducer: [...COMMON, 'endsAt'], recordOnly: [] },
    paused: { reducer: [...COMMON, 'remainingMs', 'pausedAt'], recordOnly: [] },
    ringing: { reducer: [...COMMON, 'endedAt'], recordOnly: [] },
    endedAway: { reducer: [...COMMON, 'endedAt'], recordOnly: ['announcedAt'] },
} as const;

/**
 * The reducer holds these and the record does not: `label` is not stored (ADR-0094 section 2) and `undo` is held
 * in memory.
 */
const NOT_STORED = ['label', 'undo'] as const;

/** The four states of a timer, in the order the record lists them. */
const STATES = ['running', 'paused', 'ringing', 'endedAway'] as const;

/** Where one reducer field lands in the v2 record: stored (`kind` is stored as `state`), or held only in memory. */
type FieldHome = 'stored' | 'notStored';

const BASE_HOMES = {
    id: 'stored',
    run: 'stored',
    recipeId: 'stored',
    stepIndex: 'stored',
    stepDigest: 'stored',
    ordinal: 'stored',
    durationMs: 'stored',
    origin: 'stored',
    label: 'notStored',
} as const satisfies Record<keyof TimerBase, FieldHome>;

/**
 * Every field of each cooking-core timer kind, classified. `satisfies Record<keyof ...>` makes a field added to the
 * reducer with no entry here fail `tsc`, and so does a new timer kind with no entry, and not only this test.
 */
const REDUCER_HOMES = {
    running: { ...BASE_HOMES, kind: 'stored', endsAt: 'stored' } satisfies Record<keyof RunningTimer, FieldHome>,
    paused: { ...BASE_HOMES, kind: 'stored', remainingMs: 'stored', pausedAt: 'stored' } satisfies Record<
        keyof PausedTimer,
        FieldHome
    >,
    ringing: { ...BASE_HOMES, kind: 'stored', endedAt: 'stored' } satisfies Record<keyof RingingTimer, FieldHome>,
    endedAway: { ...BASE_HOMES, kind: 'stored', endedAt: 'stored' } satisfies Record<keyof EndedAwayTimer, FieldHome>,
} satisfies Record<ActiveTimer['kind'], Readonly<Record<string, FieldHome>>>;

describe('every v2 timer field has a classified source', () => {
    const everyField = {
        running: makeTimer(),
        paused: makePaused(),
        ringing: makeEnded('ringing'),
        endedAway: makeEnded('endedAway', { announcedAt: '2026-06-01T12:30:00.000Z' }),
    };

    it.each(STATES)('%s: its stored fields are exactly the classified ones', (state) => {
        const sources = FIELD_SOURCES[state];

        expect(Object.keys(everyField[state]).sort()).toEqual([...sources.reducer, ...sources.recordOnly].sort());
    });

    it('the schema holds exactly the classified fields for each state, so an unclassified field fails here', () => {
        const fromSchema = Object.fromEntries(
            keptTimerSchema.options.map((option) => [option.shape.state.value, Object.keys(option.shape).sort()]),
        );
        const classified = Object.fromEntries(
            STATES.map((state) => [
                state,
                [...FIELD_SOURCES[state].reducer, ...FIELD_SOURCES[state].recordOnly].sort(),
            ]),
        );

        expect(fromSchema).toEqual(classified);
    });

    it('a field the reducer holds and the record does not is listed as not stored', () => {
        const stored = new Set<string>(
            STATES.flatMap((s) => [...FIELD_SOURCES[s].reducer, ...FIELD_SOURCES[s].recordOnly]),
        );

        for (const name of NOT_STORED) {
            expect(stored.has(name)).toBe(false);
        }
    });

    it.each(STATES)('%s: the reducer fields the record stores are exactly the classified reducer fields', (state) => {
        const homes: Readonly<Record<string, FieldHome>> = REDUCER_HOMES[state];
        const storedByReducer = Object.keys(homes)
            .filter((field) => homes[field] === 'stored')
            .map((field) => (field === 'kind' ? 'state' : field));

        expect(storedByReducer.sort()).toEqual([...FIELD_SOURCES[state].reducer].sort());
    });
});
