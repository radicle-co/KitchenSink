/**
 * The run recorder: the lane run's `start` and `end` calls (`RunLedgerPort`) as the ledger's events.
 *
 * Each platform is its own run (`<runId>.<platform>`), because a platform's flows, base and verdict are its own. A flow
 * event is written for every planned flow, then, for a platform that proved its head, an `end` whose counts come from
 * those same flow events, so the two cannot disagree. What the door does not know (a flow's time, its failed step and
 * error text) comes from `detailOf`, which reads the runner's phase file;
 * with none, a failed flow is recorded as an unknown failure, which never pairs.
 *
 * @pattern Adapter — `RunLedgerPort` calls onto ledger events, written through one `append` port
 */
import { selectionDigest, type LedgerEvent } from '@kitchensink/e2e-plan/runLedger';

import type { LedgerBase } from './ledgerBase.js';
import type { FlowEnding, RunLedgerPort } from './laneRun.js';
import type { LanePlatform } from './laneTypes.js';
import type { FlowDetail } from './phaseRecord.js';

export interface RunRecorderFacts {
    append(event: LedgerEvent): void;
    now(): string;
    readonly runId: string;
    readonly host: string;
    /** `git rev-parse HEAD`, 40 hex characters. */
    readonly head: string;
    /** The pull request the ready gate found, when it said which. */
    readonly pr?: number;
    readonly runKind: 'tier' | 'diagnosis' | 'oneOff';
    readonly diagnosisReason?: string;
    baseOf(platform: LanePlatform): LedgerBase;
    reasonsOf(platform: LanePlatform): readonly string[];
    /** What the runner recorded about a flow, read from the lanes that ran it. */
    detailOf(laneDirs: readonly string[], flow: string): FlowDetail | undefined;
}

const runIdOf = (facts: RunRecorderFacts, platform: LanePlatform): string => `${facts.runId}.${platform}`;

/**
 * The `start` event of one platform's run. The encoder cuts the reasons to the line budget and says it did.
 *
 * @sideEffect Reads the clock.
 */
function startEvent(facts: RunRecorderFacts, platform: LanePlatform, flows: readonly string[]): LedgerEvent {
    const unique = [...new Set(flows)];
    const common = {
        v: 1 as const,
        ev: 'start' as const,
        runId: runIdOf(facts, platform),
        at: facts.now(),
        host: facts.host,
        platform,
        head: facts.head,
        ...(facts.pr === undefined ? {} : { pr: facts.pr }),
        selected: unique.length,
        selection: selectionDigest(unique),
        reasons: [...facts.reasonsOf(platform)],
        base: facts.baseOf(platform),
    };

    return facts.runKind === 'diagnosis'
        ? { ...common, runKind: 'diagnosis', diagnosisReason: facts.diagnosisReason ?? '' }
        : { ...common, runKind: facts.runKind };
}

/**
 * @sideEffect Reads the clock and the lanes' phase files.
 */
function flowEvent(facts: RunRecorderFacts, ending: FlowEnding, laneDirs: readonly string[]): LedgerEvent {
    const detail = facts.detailOf(laneDirs, ending.flow);
    const common = {
        v: 1 as const,
        ev: 'flow' as const,
        runId: runIdOf(facts, ending.platform),
        at: facts.now(),
        flow: ending.flow,
        seconds: detail?.seconds ?? 0,
        phases: detail?.phases ?? {},
    };

    if (ending.outcome !== 'failed') {
        return { ...common, outcome: ending.outcome };
    }

    return {
        ...common,
        outcome: 'failed',
        failureClass: 'unknown',
        ...(detail?.firstFailedStep === undefined ? {} : { firstFailedStep: detail.firstFailedStep }),
        ...(detail?.errorText === undefined ? {} : { errorText: detail.errorText }),
    };
}

/**
 * The port the lane run writes to.
 *
 * @sideEffect Calls `append` for every event.
 * @param facts - What the door knows about the run, and where the lines go.
 * @returns The ledger port.
 */
export function createRunRecorder(facts: RunRecorderFacts): RunLedgerPort {
    const started = new Map<LanePlatform, readonly string[]>();

    return {
        start: (plans) => {
            for (const plan of plans) {
                started.set(plan.platform, plan.laneDirs);
                facts.append(startEvent(facts, plan.platform, plan.flows));
            }
        },
        end: (endings, proved) => {
            for (const [platform, laneDirs] of started) {
                const own = endings.filter((ending) => ending.platform === platform);
                const count = (outcome: FlowEnding['outcome']): number =>
                    own.filter((ending) => ending.outcome === outcome).length;

                for (const ending of own) {
                    facts.append(flowEvent(facts, ending, laneDirs));
                }

                if (!proved.has(platform)) {
                    continue;
                }

                facts.append({
                    v: 1,
                    ev: 'end',
                    runId: runIdOf(facts, platform),
                    at: facts.now(),
                    selected: own.length,
                    passed: count('passed'),
                    failed: count('failed'),
                    skipped: count('skipped'),
                });
            }
        },
    };
}
