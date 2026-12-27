/**
 * The report a run ends with: per platform, what the ledger says. A flow that did not run is "not run", never "passed",
 * and the evidence line says no unless the ledger's own verdict says yes (901-A1, MPOLICY R6).
 */
import { describe, expect, it } from 'vitest';

import {
    encodeLedgerLine,
    selectionDigest,
    summarizeRuns,
    type LedgerEvent,
    type RunSummary,
} from '@kitchensink/e2e-plan/runLedger';

import { reportLines, runsOf } from '../runReport.js';

/** One run's summary, folded the way the reader folds a file. */
const summaryOf = (events: readonly LedgerEvent[]): RunSummary => {
    const summary = summarizeRuns({ events, tornTail: false, unreadable: [] }).get(events[0]?.runId ?? '');

    if (summary === undefined) {
        throw new Error('no run in the events');
    }

    return summary;
};

const HEAD = 'a'.repeat(40);
const AT = '2026-12-14T10:00:00.000Z';

const run = (
    platform: 'android' | 'ios',
    flows: Record<string, 'passed' | 'failed' | 'skipped'>,
    runKind: 'tier' | 'oneOff' | 'diagnosis' = 'tier',
) => {
    const ids = Object.keys(flows);
    const count = (outcome: string): number => Object.values(flows).filter((value) => value === outcome).length;
    const events: LedgerEvent[] = [
        {
            v: 1,
            ev: 'start',
            runId: `r.${platform}`,
            at: AT,
            host: 'h',
            platform,
            head: HEAD,
            selected: ids.length,
            selection: selectionDigest(ids),
            reasons: [],
            base: { kind: 'none', reason: 'no base' },
            ...(runKind === 'diagnosis' ? { runKind, diagnosisReason: 'why' } : { runKind }),
        } as LedgerEvent,
        ...ids.map((flow): LedgerEvent =>
            flows[flow] === 'failed'
                ? {
                      v: 1,
                      ev: 'flow',
                      runId: `r.${platform}`,
                      at: AT,
                      flow,
                      seconds: 1,
                      phases: {},
                      outcome: 'failed',
                      failureClass: 'unknown',
                  }
                : {
                      v: 1,
                      ev: 'flow',
                      runId: `r.${platform}`,
                      at: AT,
                      flow,
                      seconds: 1,
                      phases: {},
                      outcome: flows[flow] as 'passed' | 'skipped',
                  },
        ),
        {
            v: 1,
            ev: 'end',
            runId: `r.${platform}`,
            at: AT,
            selected: ids.length,
            passed: count('passed'),
            failed: count('failed'),
            skipped: count('skipped'),
        },
    ];

    return summaryOf(events);
};

const text = (lines: readonly string[]): string => lines.join('\n');

describe('reportLines', () => {
    it('says evidence yes for a complete tier run that passed every flow', () => {
        const lines = reportLines([
            {
                platform: 'android',
                run: run('android', { a: 'passed', b: 'passed' }),
                evidence: 'yes',
                owed: [],
                pairedWithMain: [],
            },
        ]);
        expect(text(lines)).toMatch(/android: 2 of 2 passed/u);
        expect(text(lines)).toMatch(/android: evidence yes/u);
    });

    it('calls a skipped flow not run, never passed, and never counts it as passed', () => {
        const lines = text(
            reportLines([
                {
                    platform: 'ios',
                    run: run('ios', { a: 'passed', b: 'skipped' }),
                    evidence: 'no',
                    owed: [],
                    pairedWithMain: [],
                },
            ]),
        );
        expect(lines).toMatch(/ios: 1 of 2 passed, 1 not run/u);
        expect(lines).toMatch(/not run: b/u);
        expect(lines).toMatch(/ios: evidence no/u);
    });

    it('names a flow this host leaves out as not run on this host, never as passed or skipped', () => {
        const lines = text(
            reportLines([
                {
                    platform: 'ios',
                    run: run('ios', { a: 'passed', b: 'passed' }),
                    evidence: 'yes',
                    owed: ['sandbox1'],
                    pairedWithMain: [],
                },
            ]),
        );

        expect(lines).toMatch(/ios: not run on this host: sandbox1/u);
        expect(lines).toMatch(/ios: 2 of 2 passed$/mu);
        expect(lines).not.toMatch(/not run: sandbox1/u);
    });

    it('names each failed flow with the step it failed at, or says none was recorded', () => {
        const lines = text(
            reportLines([
                {
                    platform: 'android',
                    run: run('android', { a: 'failed', b: 'passed' }),
                    evidence: 'no',
                    owed: [],
                    pairedWithMain: [],
                },
            ]),
        );
        expect(lines).toMatch(/failed: a \(no step recorded\)$/mu);
    });

    it('shows the failed step beside the note that the flow fails on main too', () => {
        // SELECT-R6: the report shows the same step failing at the merge base
        const failed = run('android', { a: 'failed' });
        const flows = new Map(failed.flows);
        const event = flows.get('a');

        if (event?.outcome === 'failed') {
            flows.set('a', { ...event, firstFailedStep: 'Tap on "Save"' });
        }

        const lines = text(
            reportLines([
                {
                    platform: 'android',
                    run: { ...failed, flows },
                    evidence: 'no',
                    owed: [],
                    pairedWithMain: ['a'],
                },
            ]),
        );

        expect(lines).toMatch(/failed: a \(step: Tap on "Save"\), fails on main too$/mu);
    });

    it('says a failure that also fails on main fails on main too, and never calls it passed', () => {
        const lines = text(
            reportLines([
                {
                    platform: 'android',
                    run: run('android', { a: 'failed', b: 'failed' }),
                    evidence: 'yes',
                    owed: [],
                    pairedWithMain: ['a'],
                },
            ]),
        );

        expect(lines).toMatch(/failed: a \(no step recorded\), fails on main too/u);
        expect(lines).toMatch(/failed: b \(no step recorded\)$/mu);
        expect(lines).toMatch(/android: 0 of 2 passed, 2 failed/u);
    });

    it('gives the reason a one-off or diagnosis run is never evidence', () => {
        expect(
            text(
                reportLines([
                    {
                        platform: 'ios',
                        run: run('ios', { a: 'passed' }, 'oneOff'),
                        evidence: 'no',
                        owed: [],
                        pairedWithMain: [],
                    },
                ]),
            ),
        ).toMatch(/evidence no \(a one-off run is never evidence\)/u);
        expect(
            text(
                reportLines([
                    {
                        platform: 'ios',
                        run: run('ios', { a: 'passed' }, 'diagnosis'),
                        evidence: 'no',
                        owed: [],
                        pairedWithMain: [],
                    },
                ]),
            ),
        ).toMatch(/evidence no \(a diagnosis run is never evidence\)/u);
    });

    it('reports a platform that left no complete run as not recorded, with evidence no', () => {
        const lines = text(
            reportLines([
                {
                    platform: 'android',
                    run: { start: undefined, end: undefined, flows: new Map(), duplicated: false, complete: false },
                    evidence: 'no',
                    owed: [],
                    pairedWithMain: [],
                },
            ]),
        );
        expect(lines).toMatch(/android: the run left no complete record/u);
        expect(lines).toMatch(/android: evidence no/u);
    });
});

describe('runsOf', () => {
    const line = (event: LedgerEvent): string => encodeLedgerLine(event);
    const start = (runId: string): LedgerEvent => ({
        v: 1,
        ev: 'start',
        runId,
        at: AT,
        host: 'h',
        platform: runId.endsWith('ios') ? 'ios' : 'android',
        head: HEAD,
        selected: 0,
        selection: selectionDigest([]),
        reasons: [],
        base: { kind: 'none', reason: 'x' },
        runKind: 'tier',
    });

    it('keeps only this run per platform, and ignores another run and a loadWait line', () => {
        const content = [
            start('r1.android'),
            start('r1.ios'),
            start('r0.android'),
            { v: 1, ev: 'loadWait', runId: 'r1', at: AT, from: 'door', seconds: 3, host: 'h' } as LedgerEvent,
        ]
            .map(line)
            .join('');
        const runs = runsOf(content, 'r1');
        expect([...runs.keys()].sort()).toEqual(['android', 'ios']);
        expect(runs.get('android')?.start?.runId).toBe('r1.android');
    });

    it('reads nothing from an empty ledger', () => {
        expect(runsOf('', 'r1').size).toBe(0);
    });
});

describe('reportLines: what is left out of a report', () => {
    const complete = run('android', { a: 'passed' });
    const lines = (given: RunSummary) =>
        reportLines([{ platform: 'android', run: given, evidence: 'no', owed: [], pairedWithMain: [] }]);

    it('prints no line for flows not run when there are none', () => {
        expect(lines(complete)).toEqual(['android: 1 of 1 passed', 'android: evidence no']);
    });

    it('says a run with no end left no complete record', () => {
        // mutant: a record needing both its ends gone before it counts as missing
        expect(lines({ ...complete, end: undefined })).toEqual([
            'android: the run left no complete record',
            'android: evidence no',
        ]);
    });

    it('names the flows of each kind apart, and says a run that is not complete is not', () => {
        const lost = { ...run('android', { a: 'skipped', b: 'skipped' }), complete: false };

        expect(lines(lost).join('\n')).toContain('android: not run: a, b');
        expect(lines(lost).at(-1)).toBe('android: evidence no (the run is not complete)');
    });
});

describe('reportLines: more than one owed flow, and a run with no start', () => {
    const passed = run('android', { a: 'passed' });

    it('separates the owed flows', () => {
        const lines = reportLines([
            { platform: 'android', run: passed, evidence: 'no', owed: ['s1', 's2'], pairedWithMain: [] },
        ]);

        expect(lines).toContain('android: not run on this host: s1, s2');
    });

    it('says a run with no start left no complete record', () => {
        const lines = reportLines([
            {
                platform: 'android',
                run: { ...passed, start: undefined },
                evidence: 'no',
                owed: [],
                pairedWithMain: [],
            },
        ]);

        expect(lines[0]).toBe('android: the run left no complete record');
    });
});
