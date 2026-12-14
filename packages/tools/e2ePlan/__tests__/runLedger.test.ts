import { describe, expect, it } from 'vitest';

import {
    LEDGER_VERSION,
    encodeLedgerLine,
    evidenceVerdict,
    parseLedger,
    summarizeRun,
    type LedgerEvent,
} from '../src/runLedger.js';

const AT = '2026-12-14T10:00:00.000Z';

const start = (over: Record<string, unknown> = {}): LedgerEvent =>
    ({
        v: LEDGER_VERSION,
        ev: 'start',
        runId: 'r1',
        host: 'mac',
        platform: 'android',
        head: 'h1',
        at: AT,
        runKind: 'tier',
        selected: 2,
        reasons: ['a file the graph cannot place'],
        base: { kind: 'mergeBase', commit: 'mb1' },
        ...over,
    }) as LedgerEvent;

const flow = (id: string, over: Record<string, unknown> = {}): LedgerEvent =>
    ({
        v: LEDGER_VERSION,
        ev: 'flow',
        runId: 'r1',
        flow: id,
        outcome: 'passed',
        seconds: 61,
        phases: { build: 3, boot: 20, run: 38 },
        at: AT,
        ...over,
    }) as LedgerEvent;

const end = (over: Record<string, unknown> = {}): LedgerEvent =>
    ({
        v: LEDGER_VERSION,
        ev: 'end',
        runId: 'r1',
        at: AT,
        selected: 2,
        passed: 2,
        failed: 0,
        skipped: 0,
        ...over,
    }) as LedgerEvent;

const ctx = { mergeBaseWithFetchedBase: 'mb1', ownPassRecordOn: false, tierInventory: 2 };

describe('encodeLedgerLine', () => {
    it('writes one JSON line carrying the version', () => {
        const line = encodeLedgerLine(start());
        expect(line.endsWith('\n')).toBe(true);
        expect(JSON.parse(line)).toMatchObject({ v: 1, ev: 'start', runId: 'r1' });
    });

    it('refuses an event that does not fit the schema (a dropped field)', () => {
        const { host: _host, ...withoutHost } = start() as unknown as Record<string, unknown>;
        expect(() => encodeLedgerLine(withoutHost as unknown as LedgerEvent)).toThrow();
    });

    it('refuses a line over 4 KB, so no event grows past what the file promises', () => {
        const big = start({ reasons: Array.from({ length: 200 }, (_, i) => `reason number ${i} `.repeat(4)) });
        expect(() => encodeLedgerLine(big)).toThrow(/4096/u);
    });

    it('keeps the largest real flow line well under 4 KB', () => {
        const worst = flow('recipes/some/long/flow/name/for/the/worst/case', {
            firstFailedStep: 'x'.repeat(300),
            failureClass: 'app',
            outcome: 'failed',
        });
        expect(Buffer.byteLength(encodeLedgerLine(worst))).toBeLessThan(4096);
    });
});

describe('parseLedger', () => {
    it('round-trips every event of an 87-flow whole tier, each line under 4 KB', () => {
        const events = [
            start({ selected: 87 }),
            ...Array.from({ length: 87 }, (_, i) => flow(`f${i}`)),
            end({ selected: 87, passed: 87 }),
        ];
        const text = events.map(encodeLedgerLine).join('');
        expect(parseLedger(text)).toEqual(events);
        expect(
            text
                .split('\n')
                .filter(Boolean)
                .every((l) => Buffer.byteLength(l) < 4096),
        ).toBe(true);
    });

    it('refuses a line of an unknown major version', () => {
        expect(() => parseLedger(`${JSON.stringify({ ...start(), v: 2 })}\n`)).toThrow(/version/u);
    });

    it('accepts a field it does not know within the same version (fields are only added)', () => {
        expect(parseLedger(`${JSON.stringify({ ...start(), later: 'x' })}\n`)).toHaveLength(1);
    });
});

describe('summarizeRun', () => {
    it('is complete with one start, one end and flow events equal to the selected count', () => {
        const run = summarizeRun([start(), flow('a'), flow('b'), end()]);
        expect(run.complete).toBe(true);
    });

    it('is incomplete when one flow event is missing, though the end line says all passed', () => {
        // mutant: completeness judged from `end` only
        const run = summarizeRun([start(), flow('a'), end()]);
        expect(run.complete).toBe(false);
    });

    it('is incomplete with no end (a lane crashed)', () => {
        expect(summarizeRun([start(), flow('a'), flow('b')]).complete).toBe(false);
    });

    it('counts a duplicate flow event once, so a repeated line cannot fill a gap', () => {
        expect(summarizeRun([start(), flow('a'), flow('a'), end()]).complete).toBe(false);
    });

    it('is incomplete with two start lines, so a second start cannot hide the first', () => {
        expect(summarizeRun([start(), start({ selected: 1 }), flow('a'), end({ selected: 1 })]).complete).toBe(false);
    });

    it('is incomplete when the end line disagrees with the start on the selected count', () => {
        expect(summarizeRun([start(), flow('a'), flow('b'), end({ selected: 3 })]).complete).toBe(false);
    });
});

describe('evidenceVerdict', () => {
    const green = [start(), flow('a'), flow('b'), end()];

    it('is yes for a complete green run on the merge base with the fetched base', () => {
        expect(evidenceVerdict(summarizeRun(green), ctx)).toBe('yes');
    });

    it('is no when the run is incomplete', () => {
        expect(evidenceVerdict(summarizeRun([start(), flow('a'), end()]), ctx)).toBe('no');
    });

    it('is no when a flow failed or was skipped', () => {
        const failed = [start(), flow('a'), flow('b', { outcome: 'failed' }), end({ passed: 1, failed: 1 })];
        expect(evidenceVerdict(summarizeRun(failed), ctx)).toBe('no');
        const skipped = [start(), flow('a'), flow('b', { outcome: 'skipped' }), end({ passed: 1, skipped: 1 })];
        expect(evidenceVerdict(summarizeRun(skipped), ctx)).toBe('no');
    });

    it('E2: is no when the start names another base commit', () => {
        const other = [start({ base: { kind: 'mergeBase', commit: 'HEAD~1' } }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(summarizeRun(other), ctx)).toBe('no');
    });

    it('is yes on this branch own pass record, and no on a pass record that is not its own', () => {
        const record = [start({ base: { kind: 'passRecord', commit: 'p1' } }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(summarizeRun(record), { ...ctx, ownPassRecordOn: true })).toBe('yes');
        expect(evidenceVerdict(summarizeRun(record), ctx)).toBe('no');
    });

    it('is yes for a whole-tier run with no base (A1 before merge-base selection)', () => {
        const none = [
            start({ base: { kind: 'none', reason: 'no green run is recorded' } }),
            flow('a'),
            flow('b'),
            end(),
        ];
        expect(evidenceVerdict(summarizeRun(none), ctx)).toBe('yes');
    });

    it('is no for a run with no base that selected only part of the tier', () => {
        // mutant: `none` counted as evidence whatever it selected
        const partial = [
            start({ selected: 1, base: { kind: 'none', reason: 'no green run is recorded' } }),
            flow('a'),
            end({ selected: 1, passed: 1 }),
        ];
        expect(evidenceVerdict(summarizeRun(partial), ctx)).toBe('no');
    });

    it('cannot write a base of none that carries a commit, or a mergeBase without one', () => {
        expect(() => encodeLedgerLine(start({ base: { kind: 'mergeBase' } }))).toThrow();
        expect(() => encodeLedgerLine(start({ base: { kind: 'none' } }))).toThrow();
    });

    it('is no for a diagnosis run, however green and complete', () => {
        // D4: a diagnosis run is never evidence
        const diagnosis = [start({ runKind: 'diagnosis', diagnosisReason: 'bisect' }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(summarizeRun(diagnosis), ctx)).toBe('no');
    });

    it('is no for a one-off run', () => {
        const oneOff = [start({ runKind: 'oneOff' }), flow('a'), flow('b'), end()];
        expect(evidenceVerdict(summarizeRun(oneOff), ctx)).toBe('no');
    });

    it('is no for a ledger with only story events (a story event is not a run)', () => {
        const stories = [{ v: 1, ev: 'story', runId: 'r1', story: 's', result: 'caught', at: AT } as LedgerEvent];
        expect(evidenceVerdict(summarizeRun(stories), ctx)).toBe('no');
    });
});
