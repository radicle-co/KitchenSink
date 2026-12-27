/**
 * The report a run ends with, from the ledger's own summaries. A flow that did not run is "not run", never "passed",
 * and the evidence line carries the ledger's verdict with the reason a run that cannot be evidence gives.
 */
import { parseLedger, summarizeRuns, type RunSummary } from '@kitchensink/e2e-plan/runLedger';

import type { LanePlatform } from './laneTypes.js';

export interface PlatformReport {
    readonly platform: LanePlatform;
    readonly run: RunSummary;
    /** The verdict of `evidenceVerdict` for this run. */
    readonly evidence: 'yes' | 'no';
    /** The flows this host leaves out (sandbox-only): never selected, so never in the run's counts. */
    readonly owed: readonly string[];
    /** The failed flows that fail the same way at the merge base (`pairFailures`). They are still failures. */
    readonly pairedWithMain: readonly string[];
}

const notRunOf = (run: RunSummary): string[] =>
    [...run.flows.values()].filter((flow) => flow.outcome === 'skipped').map((flow) => flow.flow);

const stepOf = (step: string | undefined): string => (step === undefined ? 'no step recorded' : `step: ${step}`);

function evidenceReason(run: RunSummary): string {
    const kind = run.start?.runKind;

    if (kind === 'oneOff' || kind === 'diagnosis') {
        return ` (a ${kind === 'oneOff' ? 'one-off' : 'diagnosis'} run is never evidence)`;
    }

    if (!run.complete) {
        return ' (the run is not complete)';
    }

    return '';
}

/** The report of a platform whose run left no complete record. Pure. */
export const noRecordLines = (platform: LanePlatform): string[] => [
    `${platform}: the run left no complete record`,
    `${platform}: evidence no`,
];

/**
 * @param reports - One per platform the run named.
 * @returns The lines to print. Pure.
 */
export function reportLines(reports: readonly PlatformReport[]): string[] {
    return reports.flatMap(({ platform, run, evidence, owed, pairedWithMain }) => {
        const { start, end } = run;

        if (start === undefined || end === undefined) {
            return noRecordLines(platform);
        }

        const failedEvents = [...run.flows.values()].flatMap((flow) => (flow.outcome === 'failed' ? [flow] : []));
        const notRun = notRunOf(run);

        const counts = [
            `${end.passed} of ${end.selected} passed`,
            ...(failedEvents.length > 0 ? [`${failedEvents.length} failed`] : []),
            ...(notRun.length > 0 ? [`${notRun.length} not run`] : []),
        ];
        const onMain = (flow: string): string => (pairedWithMain.includes(flow) ? ', fails on main too' : '');

        return [
            `${platform}: ${counts.join(', ')}`,
            ...failedEvents.map(
                (event) => `${platform}: failed: ${event.flow} (${stepOf(event.firstFailedStep)})${onMain(event.flow)}`,
            ),
            ...(notRun.length > 0 ? [`${platform}: not run: ${notRun.join(', ')}`] : []),
            ...(owed.length > 0 ? [`${platform}: not run on this host: ${owed.join(', ')}`] : []),
            `${platform}: evidence ${evidence}${evidence === 'no' ? evidenceReason(run) : ''}`,
        ];
    });
}

/**
 * This run's summary per platform, out of the ledger file's content. Pure.
 *
 * @param content - The ledger file's text.
 * @param runId - The run's id, which each platform's run id extends (`<runId>.<platform>`).
 * @returns The summary of each platform that has events in this run.
 */
export function runsOf(content: string, runId: string): Map<LanePlatform, RunSummary> {
    const summaries = summarizeRuns(parseLedger(content));
    const result = new Map<LanePlatform, RunSummary>();

    for (const platform of ['android', 'ios'] as const) {
        const own = summaries.get(`${runId}.${platform}`);

        if (own !== undefined) {
            result.set(platform, own);
        }
    }

    return result;
}
