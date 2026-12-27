/**
 * The run recorder turns the lane run's `start` and `end` calls into the ledger's events: one run per platform, a flow
 * event for every planned flow, and an end line that agrees with them.
 */
import { describe, expect, it } from 'vitest';

import {
    encodeLedgerLine,
    parseLedger,
    selectionDigest,
    summarizeRuns,
    type LedgerEvent,
    type RunSummary,
} from '@kitchensink/e2e-plan/runLedger';

import type { FlowDetail } from '../phaseRecord.js';
import { createRunRecorder, type RunRecorderFacts } from '../runRecorder.js';

/** One run's summary, folded the way the reader folds a file. */
const summaryOf = (events: readonly LedgerEvent[]): RunSummary => {
    const summary = summarizeRuns({ events, tornTail: false, unreadable: [] }).get(events[0]?.runId ?? '');

    if (summary === undefined) {
        throw new Error('no run in the events');
    }

    return summary;
};

const HEAD = 'a'.repeat(40);
const STAMP_HEAD = 'b'.repeat(40);
const AT = '2026-12-14T10:00:00.000Z';

const PROVED = new Set(['android', 'ios'] as const);

const make = (over: Partial<RunRecorderFacts> = {}) => {
    const written: LedgerEvent[] = [];
    const recorder = createRunRecorder({
        append: (event) => {
            written.push(event);
        },
        now: () => AT,
        runId: 'run1',
        host: 'mac',
        head: HEAD,
        runKind: 'tier',
        baseOf: () => ({ kind: 'none', reason: 'no green run is recorded' }),
        reasonsOf: () => ['a file the graph cannot place'],
        detailOf: () => undefined,
        ...over,
    });

    return { written, recorder };
};

describe('createRunRecorder', () => {
    it('writes one start per platform, with its own run id, the selection digest and the base', () => {
        const { written, recorder } = make({
            baseOf: (platform) =>
                platform === 'android'
                    ? { kind: 'passRecord', commit: STAMP_HEAD }
                    : { kind: 'none', reason: 'no green run is recorded' },
        });
        recorder.start([
            { platform: 'android', flows: ['b', 'a', 'a'], laneDirs: [] },
            { platform: 'ios', flows: ['a'], laneDirs: [] },
        ]);

        expect(written).toEqual([
            expect.objectContaining({
                ev: 'start',
                runId: 'run1.android',
                platform: 'android',
                selected: 2,
                selection: selectionDigest(['a', 'b']),
                head: HEAD,
                host: 'mac',
                runKind: 'tier',
                base: { kind: 'passRecord', commit: STAMP_HEAD },
            }),
            expect.objectContaining({ ev: 'start', runId: 'run1.ios', platform: 'ios', selected: 1 }),
        ]);
    });

    it('writes a flow event for each planned flow and then an end whose counts agree with them', () => {
        const { written, recorder } = make();
        recorder.start([{ platform: 'android', flows: ['a', 'b', 'c'], laneDirs: [] }]);
        recorder.end(
            [
                { platform: 'android', flow: 'a', outcome: 'passed' },
                { platform: 'android', flow: 'b', outcome: 'failed' },
                { platform: 'android', flow: 'c', outcome: 'skipped' },
            ],
            PROVED,
        );

        expect(written.map((event) => event.ev)).toEqual(['start', 'flow', 'flow', 'flow', 'end']);
        expect(written.at(-1)).toMatchObject({ ev: 'end', selected: 3, passed: 1, failed: 1, skipped: 1 });
        const run = summaryOf(written);
        expect(run.complete).toBe(true);
    });

    it('records a failed flow with class unknown and no step or text unless the details say more', () => {
        const { written, recorder } = make();
        recorder.start([{ platform: 'android', flows: ['a'], laneDirs: [] }]);
        recorder.end([{ platform: 'android', flow: 'a', outcome: 'failed' }], PROVED);
        const failed = written.find((event) => event.ev === 'flow');
        expect(failed).toMatchObject({ outcome: 'failed', failureClass: 'unknown' });
        expect(failed).not.toHaveProperty('firstFailedStep');
        expect(failed).not.toHaveProperty('errorText');
    });

    it('carries the runner detail of a flow: its time, its phases and, when it failed, the step and text', () => {
        const { written, recorder } = make({
            detailOf: (_laneDirs, flow): FlowDetail =>
                flow === 'a'
                    ? { seconds: 61, phases: { run: 40 } }
                    : { seconds: 20, phases: {}, firstFailedStep: 'tapOn: Save', errorText: 'Element not found' },
        });
        recorder.start([{ platform: 'android', flows: ['a', 'b'], laneDirs: [] }]);
        recorder.end(
            [
                { platform: 'android', flow: 'a', outcome: 'passed' },
                { platform: 'android', flow: 'b', outcome: 'failed' },
            ],
            PROVED,
        );
        expect(written.filter((event) => event.ev === 'flow')).toEqual([
            expect.objectContaining({ flow: 'a', seconds: 61, phases: { run: 40 } }),
            expect.objectContaining({
                flow: 'b',
                seconds: 20,
                failureClass: 'unknown',
                firstFailedStep: 'tapOn: Save',
                errorText: 'Element not found',
            }),
        ]);
    });

    it('reads each platform’s flow from that platform’s lanes, so the same flow id keeps two details', () => {
        const { written, recorder } = make({
            detailOf: (laneDirs): FlowDetail => ({
                seconds: 1,
                phases: {},
                firstFailedStep: laneDirs.join(','),
            }),
        });
        recorder.start([
            { platform: 'android', flows: ['a'], laneDirs: ['android-1'] },
            { platform: 'ios', flows: ['a'], laneDirs: ['ios-1'] },
        ]);
        recorder.end(
            [
                { platform: 'ios', flow: 'a', outcome: 'failed' },
                { platform: 'android', flow: 'a', outcome: 'failed' },
            ],
            PROVED,
        );

        expect(written.filter((event) => event.ev === 'flow')).toEqual([
            expect.objectContaining({ runId: 'run1.android', firstFailedStep: 'android-1' }),
            expect.objectContaining({ runId: 'run1.ios', firstFailedStep: 'ios-1' }),
        ]);
    });

    it('writes each platform as its own complete run when both ran', () => {
        const { written, recorder } = make();
        recorder.start([
            { platform: 'android', flows: ['a'], laneDirs: [] },
            { platform: 'ios', flows: ['a'], laneDirs: [] },
        ]);
        recorder.end(
            [
                { platform: 'android', flow: 'a', outcome: 'passed' },
                { platform: 'ios', flow: 'a', outcome: 'failed' },
            ],
            PROVED,
        );
        const runs = ['run1.android', 'run1.ios'].map((id) => summaryOf(written.filter((event) => event.runId === id)));
        expect(runs.map((run) => run.complete)).toEqual([true, true]);
        expect(runs[0]?.end).toMatchObject({ passed: 1, failed: 0 });
        expect(runs[1]?.end).toMatchObject({ passed: 0, failed: 1 });
    });

    it('records the diagnosis reason on a diagnosis run, and the reasons the selection gave', () => {
        const { written, recorder } = make({
            runKind: 'diagnosis',
            diagnosisReason: 'bisect main',
            reasonsOf: () => ['x'],
        });
        recorder.start([{ platform: 'android', flows: ['a'], laneDirs: [] }]);
        expect(written[0]).toMatchObject({ runKind: 'diagnosis', diagnosisReason: 'bisect main', reasons: ['x'] });
    });

    it('names the pull request on the start line when the door knows it, and no field when it does not', () => {
        const named = make({ pr: 692 });
        named.recorder.start([{ platform: 'android', flows: ['a'], laneDirs: [] }]);
        expect(named.written[0]).toMatchObject({ ev: 'start', pr: 692 });

        const unnamed = make();
        unnamed.recorder.start([{ platform: 'android', flows: ['a'], laneDirs: [] }]);
        expect(unnamed.written[0]).not.toHaveProperty('pr');
    });

    it('keeps every line under 4 KB for an 87-flow tier, however long the reasons are', () => {
        const flows = Array.from({ length: 87 }, (_, i) => `recipes/flow${String(i)}`);
        const { written, recorder } = make({ reasonsOf: () => ['a'.repeat(300)] });
        recorder.start([{ platform: 'android', flows, laneDirs: [] }]);
        recorder.end(
            flows.map((flow) => ({ platform: 'android' as const, flow, outcome: 'passed' as const })),
            PROVED,
        );
        expect(written).toHaveLength(89);
        expect(() => {
            written.forEach(encodeLedgerLine);
        }).not.toThrow();
    });

    it('hands every reason on; the encoder keeps eight and flags the cut, so a long list cannot fail a run', () => {
        const { written, recorder } = make({
            reasonsOf: () => Array.from({ length: 300 }, (_, i) => `reason ${String(i)}`.repeat(5)),
        });
        recorder.start([{ platform: 'android', flows: ['a'], laneDirs: [] }]);
        const start = written[0];
        const read = parseLedger(encodeLedgerLine(start)).events.at(0);

        expect(read?.ev === 'start' && read.reasons).toHaveLength(8);
        expect(read?.ev === 'start' && read.reasonsTruncated).toBe(true);
    });

    it('writes an end for a platform that was never started as nothing: the lane run never does that', () => {
        const { written, recorder } = make();
        recorder.end([{ platform: 'ios', flow: 'a', outcome: 'passed' }], PROVED);
        expect(written).toEqual([]);
    });
});

describe('createRunRecorder: a platform that did not prove its head', () => {
    it('writes its flow lines and no end, and ends the other platform', () => {
        const { written, recorder } = make();

        recorder.start([
            { platform: 'android', flows: ['a'], laneDirs: [] },
            { platform: 'ios', flows: ['a'], laneDirs: [] },
        ]);
        recorder.end(
            [
                { platform: 'android', flow: 'a', outcome: 'passed' },
                { platform: 'ios', flow: 'a', outcome: 'passed' },
            ],
            new Set(['ios']),
        );

        expect(written.filter((event) => event.ev === 'flow')).toHaveLength(2);
        expect(written.filter((event) => event.ev === 'end').map((event) => event.runId)).toEqual(['run1.ios']);
    });
});
