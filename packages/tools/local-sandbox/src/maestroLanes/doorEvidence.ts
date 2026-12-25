/**
 * What a run can prove, read back from the ledger on disk and never from the recorder's memory: the stored error text
 * is what a match with main compares. Only files the door wrote count as runs on main, because the door refuses a dirty
 * tree and a story writer does not. Anything that cannot be read leads to less being claimed, never more. The waits for
 * the lock and for room are written under the run's own id, not a platform's, so no platform's report names them.
 *
 * @pattern Facade — one read of the ledger, git and the verdict rules into the lines a run prints
 */
import { isLedgerFileOf } from '@kitchensink/e2e-plan/appendLedger';
import {
    evidenceVerdict,
    pairFailures,
    parseLedger,
    summarizeRuns,
    type RunSummary,
} from '@kitchensink/e2e-plan/runLedger';

import type { LanePlatform } from './laneTypes.js';
import { reportLines, runsOf } from './runReport.js';

export interface DoorEvidencePorts {
    readFile(file: string): string;
    /** Every file of the ledger's folder; the door's own are picked out here. */
    listLedgerFiles(): readonly string[];
    /** The merge base of HEAD with the base commit the ready gate read, or `undefined` when git cannot say. */
    mergeBase(baseRefOid: string): Promise<string | undefined>;
}

export interface DoorEvidenceContext {
    readonly runId: string;
    /** The file this run wrote. */
    readonly ownFile: string;
    readonly platforms: readonly LanePlatform[];
    readonly head: string;
    /** Absent for a diagnosis run, which has no pull request and so no base to compare with. */
    readonly baseRefOid: string | undefined;
    ownPassRecordCommit(platform: LanePlatform): string | undefined;
    /** The digest of the whole tier this host can run on the platform. */
    tierDigest(platform: LanePlatform): string;
    /** The flows this host leaves out. */
    owed(platform: LanePlatform): readonly string[];
}

/** The runs the door wrote in any of its files, this run's excluded. A file that cannot be read gives none. */
function doorRuns(ports: DoorEvidencePorts, runId: string): RunSummary[] {
    return ports
        .listLedgerFiles()
        .filter((file) => isLedgerFileOf(file, 'door'))
        .flatMap((file) => {
            try {
                return [...summarizeRuns(parseLedger(ports.readFile(file)))];
            } catch {
                return [];
            }
        })
        .flatMap(([id, run]) => (id.startsWith(`${runId}.`) ? [] : [run]));
}

/**
 * @sideEffect Reads the ledger files and asks git for the merge base.
 * @param ports - The ledger reader and git.
 * @param context - The run, and what the ledger cannot know about it.
 * @returns The lines to print, at least one `evidence` line per platform.
 */
export async function readDoorEvidence(ports: DoorEvidencePorts, context: DoorEvidenceContext): Promise<string[]> {
    let own: Map<LanePlatform, RunSummary>;

    try {
        own = runsOf(ports.readFile(context.ownFile), context.runId);
    } catch {
        return context.platforms.map((platform) => `${platform}: evidence no (ledger unreadable)`);
    }

    const mergeBase = context.baseRefOid === undefined ? undefined : await ports.mergeBase(context.baseRefOid);
    const baseRuns = mergeBase === undefined ? [] : doorRuns(ports, context.runId);

    return context.platforms.flatMap((platform) => {
        const run = own.get(platform);

        if (run === undefined) {
            return [`${platform}: the run left no complete record`, `${platform}: evidence no`];
        }

        const comparable = mergeBase !== undefined && run.start?.runKind !== 'diagnosis';
        const lines = reportLines([
            {
                platform,
                run,
                evidence:
                    mergeBase === undefined
                        ? 'no'
                        : evidenceVerdict(run, {
                              mergeBaseWithFetchedBase: mergeBase,
                              ownPassRecordCommit: context.ownPassRecordCommit(platform),
                              tierDigest: context.tierDigest(platform),
                              platform,
                              prHead: context.head,
                          }),
                owed: context.owed(platform),
                pairedWithMain: comparable ? pairFailures(run, baseRuns, mergeBase).paired : [],
            },
        ]);

        return context.baseRefOid !== undefined && mergeBase === undefined
            ? [`${platform}: the merge base is unknown, so nothing was compared with main`, ...lines]
            : lines;
    });
}
