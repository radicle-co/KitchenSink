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
    isCommit,
    pairFailures,
    parseLedger,
    summarizeRuns,
    type RunSummary,
} from '@kitchensink/e2e-plan/runLedger';

import type { LanePlatform } from './laneTypes.js';
import type { ReadyVerdict } from './readyGate.js';
import { noRecordLines, reportLines, runsOf } from './runReport.js';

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

/** What git printed as the merge base, when it is a commit. Pure. */
export const mergeBaseCommit = (printed: string | undefined): string | undefined =>
    printed !== undefined && isCommit(printed) ? printed : undefined;

/**
 * @param run - This run's own identity.
 * @param verdict - What the ready gate said: only a ready run has a base to compare with.
 * @param choices - What the selector said for each platform.
 * @param whole - The whole tier this host can run, for each platform that wrote a `start`.
 * @returns What the report is judged against. A platform with no facts claims nothing. Pure.
 */
export function evidenceContextOf(
    run: Pick<DoorEvidenceContext, 'runId' | 'ownFile' | 'platforms' | 'head'>,
    verdict: Exclude<ReadyVerdict, { kind: 'refused' }>,
    choices: ReadonlyMap<LanePlatform, { readonly planned?: { readonly previous: { readonly head: string } | null } }>,
    whole: ReadonlyMap<LanePlatform, { readonly digest: string; readonly owed: readonly string[] }>,
): DoorEvidenceContext {
    return {
        ...run,
        baseRefOid: verdict.kind === 'ready' ? verdict.baseRefOid : undefined,
        ownPassRecordCommit: (platform) => choices.get(platform)?.planned?.previous?.head,
        tierDigest: (platform) => whole.get(platform)?.digest ?? '',
        owed: (platform) => whole.get(platform)?.owed ?? [],
    };
}

/**
 * The runs the door wrote in any of its files. A file that cannot be read gives none.
 *
 * @sideEffect Reads the ledger files.
 */
function doorRuns(ports: DoorEvidencePorts): RunSummary[] {
    return ports
        .listLedgerFiles()
        .filter((file) => isLedgerFileOf(file, 'door'))
        .flatMap((file) => {
            try {
                return [...summarizeRuns(parseLedger(ports.readFile(file))).values()];
            } catch {
                return [];
            }
        });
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
    const baseRuns = mergeBase === undefined ? [] : doorRuns(ports);

    return context.platforms.flatMap((platform) => {
        const run = own.get(platform);

        if (run === undefined) {
            return noRecordLines(platform);
        }

        const comparable = mergeBase !== undefined && run.start?.runKind !== 'diagnosis';
        const verdict = evidenceVerdict(run, {
            mergeBaseWithFetchedBase: mergeBase ?? '',
            ownPassRecordCommit: context.ownPassRecordCommit(platform),
            tierDigest: context.tierDigest(platform),
            platform,
            prHead: context.head,
        });
        const lines = reportLines([
            {
                platform,
                run,
                // With no merge base nothing is evidence, not even a run from its own pass record.
                evidence: mergeBase === undefined ? 'no' : verdict.evidence,
                reason: verdict.reason,
                owed: context.owed(platform),
                pairedWithMain: comparable ? pairFailures(run, baseRuns, mergeBase).paired : [],
            },
        ]);

        return context.baseRefOid !== undefined && mergeBase === undefined
            ? [`${platform}: the merge base is unknown, so nothing was compared with main`, ...lines]
            : lines;
    });
}
