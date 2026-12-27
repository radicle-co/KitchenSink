/**
 * The report a run ends with, from the ledger's own summaries. A flow that did not run is "not run", never "passed",
 * and the evidence line carries the ledger's verdict with the reason a run that cannot be evidence gives.
 */
import { parseLedger, summarizeRuns, type RunSummary } from '@kitchensink/e2e-plan/runLedger';

import type { LanePlatform } from './laneTypes.js';

export interface PlatformReport {
    readonly platform: LanePlatform;
    readonly run: RunSummary;
    /** The verdict of `evidenceVerdict` for this run, with its reason. */
    readonly evidence: 'yes' | 'no';
    readonly reason?: string;
    /** The flows this host leaves out (sandbox-only): never selected, so never in the run's counts. */
    readonly owed: readonly string[];
    /** The failed flows that fail the same way at the merge base (`pairFailures`). They are still failures. */
    readonly pairedWithMain: readonly string[];
}

const notRunOf = (run: RunSummary): string[] =>
    [...run.flows.values()].filter((flow) => flow.outcome === 'skipped').map((flow) => flow.flow);

const stepOf = (step: string | undefined): string => (step === undefined ? 'no step recorded' : `step: ${step}`);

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
    return reports.flatMap(({ platform, run, evidence, reason, owed, pairedWithMain }) => {
        const { start } = run;

        if (start === undefined) {
            return noRecordLines(platform);
        }

        const failedEvents = [...run.flows.values()].flatMap((flow) => (flow.outcome === 'failed' ? [flow] : []));
        const notRun = notRunOf(run);

        const passed = [...run.flows.values()].filter((flow) => flow.outcome === 'passed').length;
        const counts = [
            `${String(passed)} of ${String(start.selected)} passed`,
            ...(failedEvents.length > 0 ? [`${String(failedEvents.length)} failed`] : []),
            ...(notRun.length > 0 ? [`${String(notRun.length)} not run`] : []),
        ];
        const onMain = (flow: string): string => (pairedWithMain.includes(flow) ? ', fails on main too' : '');

        const why = reason === undefined ? '' : ` (${reason})`;

        return [
            `${platform}: ${counts.join(', ')}`,
            ...failedEvents.map(
                (event) => `${platform}: failed: ${event.flow} (${stepOf(event.firstFailedStep)})${onMain(event.flow)}`,
            ),
            ...(notRun.length > 0 ? [`${platform}: not run: ${notRun.join(', ')}`] : []),
            ...(owed.length > 0 ? [`${platform}: not run on this host: ${owed.join(', ')}`] : []),
            `${platform}: evidence ${evidence}${why}`,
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
