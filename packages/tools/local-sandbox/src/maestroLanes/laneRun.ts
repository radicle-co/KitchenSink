/**
 * One local Maestro lane run, over one or both platforms, from the host lock to the worst lane's exit code.
 *
 * The order is the contract (`maestroLanesBlueprint.md` §1 and §3). Take the host lock. Select and plan each platform,
 * so a run over no flows or no lane users starts nothing. Start the shared services ONCE for every platform. Make the
 * run's own users (each platform's erasure subject, its id recorded). Reset and set up every lane of every platform ONE
 * AT A TIME. Prepare each host and boot every device at once. Start every lane, staggered across both platforms (Clerk
 * limits sign-ins per IP, and each lane signs in once). Wait for all of them. Reset every lane again while the services
 * are up. Then stop the services, delete the run's users by their recorded ids, and stop the devices and the lock, in
 * that order, whatever failed on the way. An abort (Ctrl-C) between phases skips the rest and cleans up.
 *
 * @pattern Facade — one call over the lock, the planner, the Supervisor, the device Strategies and the lane processes
 */
import { mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { inspect } from 'node:util';

import { planLanes } from '@kitchensink/e2e-plan';
import type { FlowResult } from '@kitchensink/e2e-plan/recordedScreens';
import type { Env } from '@kitchensink/e2e-plan/stampRun';

import { DEFAULT_ANDROID_DEVICE, type AndroidDevice } from './androidDevice.js';
import { isDefaultDisplay } from './runKind.js';
import { failureEvidenceDir, pruneFailureRuns } from './failureEvidence.js';
import { DEFAULT_IOS_DEVICE, type IosDevice } from './iosLane.js';
import { PHASE_RECORD_FILE } from './phaseRecord.js';
import { flowResultLines, notPassed } from './flowResultLines.js';
import type { HostLock } from './hostLock.js';
import type { StagedOneOffs } from './oneOffStage.js';
import { fitLaneCount, flowSelector, flowsAllowedUnder, flowsBeyondNamed, laneSpecs } from './lanePlanning.js';
import { laneRunnerEnv, type LaneChild, SCREEN_RECORD_FILE } from './laneProcess.js';
import type { DeviceAdapter, LanePlatform, LaneSpec, RunContext } from './laneTypes.js';
import type { SharedServices } from './sharedServices.js';
import { KILL_WAIT_MS, STOP_GRACE_MS, stopTargets, type StopSignal } from './stopGroups.js';
import type { DeviceSettingSession } from './deviceSettingGuard.js';
import { openLocaleSession, type LocaleLaneRecord } from './localeGuard.js';
import type { DeviceLocale } from './localeValues.js';
import { openTextSizeSession, type TextSizeLaneRecord } from './textSizeGuard.js';
import type { TextSize } from './textSizeValues.js';

/** `all`, or the flows to run. An empty list selects nothing: it is never read as `all`. */
export type Selection = 'all' | readonly string[];

export interface LaneRunRequest {
    readonly platforms: readonly LanePlatform[];
    /** `--lanes`: it can only lower each platform's count. */
    readonly requested?: number;
    /** The flows named on the command line or `all` for every platform, or the impact selector's answer for each. */
    readonly selection: Selection | Readonly<Record<LanePlatform, Selection>>;
    /** `--text-size`: the size every lane runs at. Absent means `default`, written and read back like any other. */
    readonly textSize?: TextSize;
    /** Absent when the run names no locale: the door then makes no locale call at all. */
    readonly locale?: DeviceLocale;
    /** The device class of each platform's lanes. */
    readonly iosDevice: IosDevice;
    readonly androidDevice: AndroidDevice;
}

/**
 * The green stamp carries no device class, so only a run at a platform's default class may move it: an iPad or a sized
 * run proves nothing about the iPhone or the default phone.
 */
const classStamps = (request: LaneRunRequest, platform: LanePlatform): boolean =>
    platform === 'ios' ? request.iosDevice === DEFAULT_IOS_DEVICE : request.androidDevice === DEFAULT_ANDROID_DEVICE;

/** Whether a request's selection is a list of named flows, rather than `all` or one answer per platform. */
const isNamedSelection = (selection: LaneRunRequest['selection']): selection is readonly string[] =>
    typeof selection === 'object' && 'length' in selection;

export const selectionFor = (selection: LaneRunRequest['selection'], platform: LanePlatform): Selection =>
    typeof selection === 'object' && !isNamedSelection(selection) ? selection[platform] : selection;

/** Whether a selection has anything to run. */
export const hasWork = (selection: Selection): boolean => selection === 'all' || selection.length > 0;

/** What a settled platform hands the green stamp: the flows its lanes were given and how each ended. */
interface StampSettlement {
    readonly platform: LanePlatform;
    /** The flows the lanes were given. Empty when nothing was selected or nothing selected can run locally. */
    readonly flows: readonly string[];
    /** The sandbox-only flows this run dropped. */
    readonly owed: readonly string[];
    readonly results: ReadonlyMap<string, FlowResult>;
    /** Whether the screen check found nothing wrong. */
    readonly recorderClean: boolean;
}

/** What the screen check found: the exit code it adds, and each platform's flows by recorded result. */
interface ScreenOutcome {
    readonly code: number;
    readonly results: ReadonlyMap<string, ReadonlyMap<string, FlowResult>>;
}

/** The flows one platform's lanes will run. */
interface PlannedFlows {
    readonly platform: LanePlatform;
    readonly flows: readonly string[];
}

/** One platform's flows as the ledger's `start` names them, with the state folders of the lanes that run them. */
interface StartedFlows extends PlannedFlows {
    readonly laneDirs: readonly string[];
}

/** How one planned flow ended on a lane that ran. */
interface FlowOutcome {
    readonly platform: LanePlatform;
    readonly flow: string;
    /** True for any ending but a recorded pass. */
    readonly failed: boolean;
}

/** How one planned flow ended, for the run ledger. `skipped` is a flow not run (a stop, or one that never started). */
export interface FlowEnding {
    readonly platform: LanePlatform;
    readonly flow: string;
    readonly outcome: 'passed' | 'failed' | 'skipped';
}

/**
 * The run ledger as the lane run sees it (`e2ePlan/src/runLedger.ts` is what lands on disk). One `start` once the
 * services are up and before any lane is reset, and one `end` with every planned flow's ending, written exactly once
 * whatever happens after: the screen check's results, a lost lane (all failed) or a stop (all skipped). `proved` names
 * the platforms whose run as a whole held to its head; the others are left without an end line, so never evidence.
 */
export interface RunLedgerPort {
    start(plans: readonly StartedFlows[]): void;
    end(endings: readonly FlowEnding[], proved: ReadonlySet<LanePlatform>): void;
}

/** The answer of {@link LaneRunDeps.admit}. */
export type AdmitAnswer = { readonly kind: 'go' } | { readonly kind: 'refused'; readonly cause: string };

/** What the run needs from the world, injected so its order and its exits are testable without devices. */
export interface LaneRunDeps {
    adapterFor(platform: LanePlatform): DeviceAdapter;
    readonly stateDir: string;
    /** This run's start time as a folder name: the lanes keep a failed flow's evidence under it. */
    readonly runStamp: string;
    readonly repoRoot: string;
    readonly lockDir: string;
    readonly baseEnv: Env;
    /** Takes the host lock; resolves when this run has it (a run may wait in line first), rejects when it cannot. */
    acquireLock(): Promise<HostLock>;
    /**
     * Asked once, right after the lock is held and before anything is planned: whether the run may start now. A run
     * that waited in line can find that HEAD or the tree moved meanwhile, or that the machine has no room. A refusal
     * releases the lock, starts nothing and exits with {@link ADMIT_REFUSED_EXIT}. Absent when nothing is checked.
     */
    admit?: () => Promise<AdmitAnswer>;
    /** Asked after the lanes: why the head or the tree is not the one the run was admitted on. */
    treeMoved: () => Promise<string | undefined>;
    /** The flows this platform's lanes run for a selector (the runner's own selection, platform and local filters). */
    selectFlows(
        platform: LanePlatform,
        selector: string,
    ): Promise<{
        readonly flows: readonly string[];
        readonly notes: readonly string[];
        /** The selected sandbox-only flows the local filter dropped. */
        readonly owed: readonly string[];
        /** The flows the runner's plan carries on every narrowed run. */
        readonly spine: readonly string[];
    }>;
    /** The runner's packer: lane `index` of `count`'s flows on a platform. */
    pack(platform: LanePlatform, index: number, count: number, flows: readonly string[]): Promise<readonly string[]>;
    /** How many lanes, from lane 1, have their Clerk users. */
    identityCap(platform: LanePlatform): Promise<number>;
    startServices(): Promise<SharedServices>;
    /**
     * Make the users that exist only for this run (each platform's erasure subject), recording each id as it is made.
     * Called once the services are up, before any lane is reset or leases a user.
     */
    createRunUsers(platforms: readonly LanePlatform[]): Promise<void>;
    /** Delete the users this run recorded, by id. Called after the services stop, whatever failed before. */
    removeRunUsers(platforms: readonly LanePlatform[]): Promise<void>;
    /** After the lane's pool reset: align its identities and provision its world into its manifest. */
    setupLane(lane: LaneSpec, env: Env): Promise<void>;
    spawnLane(lane: LaneSpec, env: Env): LaneChild;
    /**
     * After the lanes exit: checks the screens their flows showed against the registry. Its code folds into the run's
     * exit code; its results say how each flow ended.
     */
    checkScreens(lanes: readonly LaneSpec[]): Promise<ScreenOutcome>;
    /**
     * Once per planned platform, after the check, unless the operator stopped the run: moves the green stamp if the run
     * earned it. It must not throw for a stamp that stays: that never changes the exit code.
     */
    settleStamp(settlement: StampSettlement): Promise<void>;
    /** True once the operator asked the run to stop. */
    aborted(): boolean;
    /**
     * The rerun limit. Asked once, under the host lock, after every platform is planned and before any
     * preflight, service, user or device, and only when some platform has flows to run. It answers one line for each
     * flow the limit refuses; any line refuses the whole run with {@link RERUN_REFUSED_EXIT}. Absent when there is
     * no limit.
     */
    checkRerun?: (planned: readonly PlannedFlows[]) => readonly string[];
    /**
     * How each planned flow ended, called once and only when a lane started (a refusal or a failure before any lane
     * is not an attempt) and the operator did not stop the run. A lane that ended before its flow gave a result is a
     * failure.
     * It must not throw for a history that cannot be written: that never changes the exit code.
     */
    recordRerun?: (outcomes: readonly FlowOutcome[]) => void;
    /** The run ledger. It must not throw for an unwritable file: that never changes the exit code. Absent: none. */
    record?: RunLedgerPort;
    /**
     * `--one-off` runs: copy the flows into `.maestro/oneOff/<runId>/` and answer their ids. Called once, under the
     * host lock, before any adapter step (the iOS flows sync to the Mac in `prepareHost`). It throws when a one-off is
     * refused. Absent for a run of committed flows.
     */
    stageOneOffs?(): StagedOneOffs;
    /** Persist one lane's text-size record, in the file the setting names. Called after every phase. */
    recordTextSize(lane: LaneSpec, record: TextSizeLaneRecord): void;
    /** Persist one lane's locale record, in the file the setting names, after every phase. */
    recordLocale(lane: LaneSpec, record: LocaleLaneRecord): void;
    readonly staggerMs: number;
    /** How long a stopped lane has to exit before it is killed. Defaults to {@link STOP_GRACE_MS}. */
    readonly stopGraceMs?: number;
    /** How long a killed lane has to be gone before the run stops waiting for it. Defaults to {@link KILL_WAIT_MS}. */
    readonly stopKillWaitMs?: number;
    log(line: string): void;
}

/** The longest the end-of-run size reads and the reset may take per call, so a hung session cannot hold the lock. */
const FINISH_CALL_TIMEOUT_MS = 30_000;

/** The exit code of a run the operator stopped. */
const ABORTED = 130;

/** The exit code of a run the rerun limit refused: no service, user, device or lane was started. */
export const RERUN_REFUSED_EXIT = 3;

/** The exit of a run that was not admitted after it held the lock: HEAD or the tree moved, or no room came. */
export const ADMIT_REFUSED_EXIT = 2;

interface PlatformPlan {
    readonly adapter: DeviceAdapter;
    readonly flows: readonly string[];
    readonly owed: readonly string[];
    readonly selector: string;
    readonly lanes: readonly LaneSpec[];
    /** The staged one-off ids this platform runs; empty for a run of committed flows. */
    readonly oneOffs: readonly string[];
}

/** How every flow of the plans ended, each flow once per platform. Pure. */
const endingsOf = (
    plans: readonly PlatformPlan[],
    outcomeOf: (platform: LanePlatform, flow: string) => FlowEnding['outcome'],
): FlowEnding[] =>
    plans.flatMap(({ adapter: { platform }, flows }) =>
        [...new Set(flows)].map((flow) => ({ platform, flow, outcome: outcomeOf(platform, flow) })),
    );

const laneName = (lane: LaneSpec): string => `${lane.platform}-${lane.index}`;

/**
 * Plan one platform: its lanes, or none when it has nothing to run. With staged one-off ids the platform runs only
 * those: the selector is not asked, every lane is handed the ids, and the green stamp does not move.
 *
 * @throws When no lane has its Clerk users, or no lane can hold a chosen flow (refused before anything starts).
 */
async function planPlatform(
    deps: LaneRunDeps,
    request: LaneRunRequest,
    platform: LanePlatform,
    oneOffs: readonly string[],
): Promise<PlatformPlan> {
    const adapter = deps.adapterFor(platform);
    const selection = selectionFor(request.selection, platform);

    if (!hasWork(selection)) {
        deps.log(`nothing to run on ${platform}: no change touches a screen a flow covers`);

        return { adapter, flows: [], owed: [], selector: '', lanes: [], oneOffs: [] };
    }

    const selector = selection === 'all' || oneOffs.length > 0 ? '' : flowSelector(selection);
    // A one-off has no row in the runner's registry, so the runner's selector would refuse it: they are the flows.
    const { flows, notes, owed, spine } =
        oneOffs.length > 0
            ? { flows: oneOffs, notes: [], owed: [], spine: [] }
            : await deps.selectFlows(platform, selector);

    for (const note of notes) {
        deps.log(note);
    }

    // A person who named flows asked for those flows: a selection wider than named plus spine means the runner widened
    // (a `.yaml` suffix, a flow file not yet committed, any other cause), and no lane starts on it.
    const named = isNamedSelection(request.selection) ? request.selection : undefined;

    if (named !== undefined && oneOffs.length === 0) {
        const extra = flowsBeyondNamed(named, flows, spine);

        if (extra.length > 0) {
            const missing = named.filter((flow) => !flows.includes(flow));
            const holds = missing.length > 0 ? `it does not hold ${missing.join(', ')}` : 'it holds every one of them';

            throw new Error(
                `maestro:lanes: the runner selected ${String(extra.length)} more flows than the ones named ` +
                    `(${holds}). ` +
                    "Drop a .yaml suffix, and commit the flow file: the runner's plan holds only committed flows. " +
                    'Nothing was started.',
            );
        }
    }

    // A restricted locale (en-DE) runs only its allowed flows: the same widening check, over the allowed list instead of
    // the named one. `runLaneRun` is the door's seam, so it holds whatever the caller passed, not only a parsed command line.
    const { locale } = request;
    const allowed = locale === undefined ? undefined : flowsAllowedUnder(locale);

    if (locale !== undefined && allowed !== undefined) {
        const extra = flowsBeyondNamed(allowed, flows, spine);

        if (extra.length > 0) {
            throw new Error(
                `maestro:lanes: --locale ${locale} runs only ${allowed.join(', ')}, but the runner's selection also ` +
                    `holds ${extra.join(', ')} (a flow name it does not run widens the selection) - nothing was started`,
            );
        }
    }

    if (flows.length === 0) {
        deps.log(`nothing to run on ${platform}: no selected flow is one these lanes can serve`);

        return { adapter, flows: [], owed, selector, lanes: [], oneOffs: [] };
    }

    const identityCap = await deps.identityCap(platform);

    if (identityCap === 0) {
        throw new Error(
            `maestro:lanes: no ${platform} lane has its Clerk users - the owner adds one with ` +
                `\`poolAdmin --apply --maestro-lane --platform ${platform} --shard 1\``,
        );
    }

    const plan = planLanes({
        ...(await adapter.hostFacts()),
        perLane: adapter.laneCost,
        identityCap,
        // A lane signs in once, so the Clerk cap is the identity cap.
        clerkCap: identityCap,
        work: flows.length,
        requested: Math.min(request.requested ?? adapter.maxLanes, adapter.maxLanes),
    });
    const count = await fitLaneCount(plan.count, (index, of) => deps.pack(platform, index, of, flows));

    // Flows were chosen and no lane can hold one: ending green here would pass flows that never ran.
    if (count === 0) {
        throw new Error(
            `maestro:lanes: ${platform} has ${String(flows.length)} flow(s) to run and no lane can hold one ` +
                `(planned ${String(plan.count)}, bound by ${plan.boundBy}) - nothing was started`,
        );
    }

    deps.log(
        `${platform}: ${count} lane(s) for ${flows.length} flow(s) (planned ${plan.count}, bound by ${plan.boundBy}; ` +
            `caps ${JSON.stringify(plan.caps)})`,
    );

    return {
        adapter,
        flows,
        owed,
        selector,
        oneOffs,
        lanes: laneSpecs({ platform, count, stateDir: deps.stateDir, deviceFor: (index) => adapter.deviceFor(index) }),
    };
}

/**
 * Run the lanes.
 *
 * @sideEffect Everything the deps do: locks, services, devices, lane processes.
 * @returns 0 when every lane passed or there was nothing to run, {@link ABORTED} when stopped, else the worst lane code.
 * @throws When planning or setup fails; everything started is stopped first.
 */
export async function runLaneRun(deps: LaneRunDeps, request: LaneRunRequest): Promise<number> {
    const lock = await deps.acquireLock();
    const textSize = request.textSize ?? 'default';
    const { locale } = request;
    // A run under any other text size or locale is evidence work: no rerun limit and no stamp.
    const allDefault = isDefaultDisplay(request);

    if (lock.reclaimedFrom !== undefined) {
        deps.log(
            `reclaimed the host lock from pid ${lock.reclaimedFrom}, which is gone (an earlier run that died or a restart)`,
        );
    }

    /** Whether this run may move a platform's green stamp. */
    const stampAllowed = (platform: LanePlatform): boolean => allDefault && classStamps(request, platform);
    let staged: StagedOneOffs | undefined;

    try {
        const admitted = (await deps.admit?.()) ?? { kind: 'go' };

        if (admitted.kind === 'refused') {
            deps.log(`not started: ${admitted.cause}`);

            return ADMIT_REFUSED_EXIT;
        }

        staged = deps.stageOneOffs?.();
        const plans: PlatformPlan[] = [];

        for (const platform of request.platforms) {
            plans.push(await planPlatform(deps, request, platform, staged?.ids ?? []));
        }

        const lanes = plans.flatMap((plan) => plan.lanes);
        const planned = plans.filter((plan) => plan.flows.length > 0);
        // No rerun limit for a run at another size (N6): its flows are evidence work, and the limit's key carries no size.
        const refusals =
            planned.length === 0 || !allDefault
                ? []
                : (deps.checkRerun?.(planned.map((plan) => ({ platform: plan.adapter.platform, flows: plan.flows }))) ??
                  []);

        if (refusals.length > 0) {
            for (const line of refusals) {
                deps.log(line);
            }

            return RERUN_REFUSED_EXIT;
        }

        const run: RunContext = {
            runId: path.basename(deps.stateDir),
            stateDir: deps.stateDir,
            repoRoot: deps.repoRoot,
        };

        // A cause no lane can fix fails here, before a service, a user or a device exists to be cleaned up.
        for (const plan of plans.filter((candidate) => candidate.lanes.length > 0)) {
            await plan.adapter.preflight?.(run);
        }

        const outcome: PlannedRun =
            lanes.length === 0
                ? { code: 0, settingsHeld: true }
                : await runPlanned(
                      deps,
                      lock,
                      textSize,
                      locale,
                      allDefault,
                      stampAllowed,
                      run,
                      plans.filter((plan) => plan.lanes.length > 0),
                      lanes,
                  );

        // A platform with nothing to run passed nothing, which is not a failure: its stamp may still move.
        // A run at another size, or one whose size did not hold, moves no stamp: the stamp carries no size.
        for (const plan of plans.filter(
            (candidate) =>
                candidate.lanes.length === 0 &&
                candidate.oneOffs.length === 0 &&
                !deps.aborted() &&
                outcome.settingsHeld &&
                stampAllowed(candidate.adapter.platform),
        )) {
            await deps.settleStamp({
                platform: plan.adapter.platform,
                flows: [],
                owed: plan.owed,
                results: new Map(),
                recorderClean: true,
            });
        }

        return outcome.code;
    } finally {
        staged?.remove();
        lock.release();
    }
}

/** How a planned run ended: its exit code, and whether every device setting the run asked for held on every lane. */
interface PlannedRun {
    readonly code: number;
    readonly settingsHeld: boolean;
}

async function runPlanned(
    deps: LaneRunDeps,
    lock: HostLock,
    textSize: TextSize,
    locale: DeviceLocale | undefined,
    allDefault: boolean,
    stampAllowed: (platform: LanePlatform) => boolean,
    run: RunContext,
    plans: readonly PlatformPlan[],
    lanes: readonly LaneSpec[],
): Promise<PlannedRun> {
    const planOf = new Map(plans.flatMap((plan) => plan.lanes.map((lane) => [lane, plan] as const)));

    const envOf = (lane: LaneSpec): Env => {
        const plan = planOf.get(lane);

        return laneRunnerEnv({
            base: deps.baseEnv,
            lane,
            selector: plan?.selector ?? '',
            lockDir: deps.lockDir,
            evidenceDir: failureEvidenceDir(lane.stateDir, deps.runStamp),
            adapterEnv: plan?.adapter.laneEnv(lane) ?? {},
            oneOffFlows: plan?.oneOffs ?? [],
            ...(locale === undefined ? {} : { locale }),
        });
    };

    mkdirSync(deps.lockDir, { recursive: true });

    for (const lane of lanes) {
        mkdirSync(lane.stateDir, { recursive: true });
        pruneFailureRuns(lane.stateDir);
        // Here and not in the runner: a lane that fails before the runner starts would leave an earlier run's rows.
        rmSync(path.join(lane.stateDir, PHASE_RECORD_FILE), { force: true });
        rmSync(path.join(lane.stateDir, SCREEN_RECORD_FILE), { force: true });
    }

    if (deps.aborted()) {
        return { code: ABORTED, settingsHeld: true };
    }

    // A lane that started is an attempt; a failure before it is not.
    // A field of an object, not a `let`: TypeScript narrows a `let` that only a closure assigns, so the catch below
    // would read it as always false.
    const attempt = { laneStarted: false };
    let recorded = false;
    // A run at another size, or one whose size was not held to the end, tells the rerun limit nothing: its key carries
    // no size, so a largest failure would count against the default limit and a largest pass would clear a default one.
    const outcomes = { allowed: allDefault };

    /** Tell the rerun limit how every planned flow ended, once. */
    const recordRerun = (failedOf: (platform: LanePlatform, flow: string) => boolean): void => {
        if (deps.recordRerun === undefined || recorded || !outcomes.allowed) {
            return;
        }

        recorded = true;

        try {
            deps.recordRerun(
                plans.flatMap((plan) =>
                    [...new Set(plan.flows)].map((flow) => ({
                        platform: plan.adapter.platform,
                        flow,
                        failed: failedOf(plan.adapter.platform, flow),
                    })),
                ),
            );
        } catch (error) {
            deps.log(`the rerun history was not written: ${error instanceof Error ? error.message : inspect(error)}`);
        }
    };

    const services = await deps.startServices();
    const platforms = plans.map((plan) => plan.adapter.platform);

    /** Write to the ledger; a ledger that cannot be written is logged and never changes the run. */
    const ledger = (write: (port: RunLedgerPort) => void): void => {
        if (deps.record === undefined) {
            return;
        }

        try {
            write(deps.record);
        } catch (error) {
            deps.log(`the run ledger was not written: ${error instanceof Error ? error.message : inspect(error)}`);
        }
    };

    let ended = false;

    /** Tell the ledger how every planned flow ended, once: the first ending written is the run's ending. */
    const recordEnd = (
        outcomeOf: (platform: LanePlatform, flow: string) => FlowEnding['outcome'],
        proved: ReadonlySet<LanePlatform> = new Set(),
    ): void => {
        if (ended) {
            return;
        }

        ended = true;
        ledger((port) => {
            port.end(endingsOf(plans, outcomeOf), proved);
        });
    };

    ledger((port) => {
        port.start(
            plans.map((plan) => ({
                platform: plan.adapter.platform,
                flows: plan.flows,
                laneDirs: plan.lanes.map((lane) => lane.stateDir),
            })),
        );
    });
    const started: LaneSpec[] = [];
    const prepared: DeviceAdapter[] = [];
    const adapterOf = new Map(plans.map((plan) => [plan.adapter.platform, plan.adapter] as const));

    const adapterOfPlatform = (platform: LanePlatform): DeviceAdapter => {
        const adapter = adapterOf.get(platform);

        if (adapter === undefined) {
            throw new Error(`no ${platform} adapter in this run`);
        }

        return adapter;
    };

    const adapterFor = (lane: LaneSpec): DeviceAdapter => adapterOfPlatform(lane.platform);
    const sizes = openTextSizeSession<LaneSpec>({
        lock,
        lanes,
        driverOf: (platform) => adapterOfPlatform(platform).textSize,
        requested: textSize,
        runStamp: deps.runStamp,
        log: (line) => {
            deps.log(line);
        },
        record: (lane, record) => {
            deps.recordTextSize(lane, record);
        },
        clockMs: (lane) => adapterFor(lane).shots.nowMs(),
        shotsBetween: (lane, from, to) => adapterFor(lane).shots.between(from, to),
        callTimeoutMs: FINISH_CALL_TIMEOUT_MS,
    });

    /** The locale session, opened only when the run names a locale: otherwise no locale call is ever made. */
    const locales =
        locale === undefined
            ? undefined
            : openLocaleSession<LaneSpec>({
                  lock,
                  lanes,
                  driverOf: (platform) => adapterOfPlatform(platform).locale,
                  requested: locale,
                  runStamp: deps.runStamp,
                  log: (line) => {
                      deps.log(line);
                  },
                  record: (lane, record) => {
                      deps.recordLocale(lane, record);
                  },
                  clockMs: (lane) => adapterFor(lane).shots.nowMs(),
                  shotsBetween: (lane, from, to) => adapterFor(lane).shots.between(from, to),
                  callTimeoutMs: FINISH_CALL_TIMEOUT_MS,
              });

    /** The device settings this run changes, in the order they are prepared; they are finished in the reverse order. */
    const settings: readonly DeviceSettingSession<LaneSpec>[] = locales === undefined ? [sizes] : [sizes, locales];

    /** Run `work` on every setting in order, and on every started lane at once within a setting. */
    const eachSetting = async (
        work: (setting: DeviceSettingSession<LaneSpec>, lane: LaneSpec) => Promise<void>,
        order: readonly DeviceSettingSession<LaneSpec>[] = settings,
    ): Promise<void> => {
        for (const setting of order) {
            await Promise.all(started.map((lane) => work(setting, lane)));
        }
    };

    const runLanes = async (): Promise<number> => {
        await deps.createRunUsers(platforms);
        await services.resetLanes(lanes);

        for (const lane of lanes) {
            if (deps.aborted()) {
                return ABORTED;
            }

            await deps.setupLane(lane, envOf(lane));
        }

        // Every device of every platform boots at once: each has its own port and serial (or Simulator), so no boot
        // waits for another. Settled, not raced: a boot that fails must not leave the others mid-boot while the cleanup
        // runs.
        await settleAll(
            plans.map(async (plan) => {
                prepared.push(plan.adapter);
                await plan.adapter.prepareHost(run);
                await settleAll(
                    plan.lanes.map(async (lane) => {
                        if (deps.aborted()) {
                            return;
                        }

                        started.push(lane);
                        await plan.adapter.startDevice(lane);
                    }),
                );
            }),
        );

        // Each setting is written and read back on every started lane before any lane starts (R3, R7, R8): a lane never
        // runs a flow under a setting nobody checked. Settled, not raced, so a failed one leaves no write half done.
        // The settings go one after the other: calls to one device never interleave.
        deps.log(`text size: requested=${textSize} runStamp=${deps.runStamp}`);

        for (const setting of settings) {
            if (setting === locales) {
                deps.log(`locale: requested=${locale ?? ''} runStamp=${deps.runStamp}`);
            }

            await settleAll(started.map((lane) => setting.prepare(lane)));
        }

        // Asked once, now: a loss that happened already (a stale forward answered the probe, then the tunnel ended)
        // is still there to read. `setImmediate` settles only after every queued microtask has run, so a loss that is
        // already settled wins the race however many `then` or `async` layers wrap it.
        const losses = plans.map((plan) => plan.adapter.lost());
        const alreadyLost = await Promise.race([...losses, setImmediate()]);

        if (alreadyLost !== undefined) {
            throw alreadyLost;
        }

        const exits: Promise<number>[] = [];
        const children: LaneChild[] = [];
        // Work that must end as soon as a tunnel is lost: the stagger wait and the lanes themselves.
        const unlessLost = <T>(work: Promise<T>): Promise<T> =>
            Promise.race([
                work,
                ...losses.map((loss) =>
                    loss.then((error) => {
                        throw error;
                    }),
                ),
            ]);
        let codes: number[];

        try {
            for (const lane of lanes) {
                if (deps.aborted()) {
                    break;
                }

                if (exits.length > 0) {
                    let staggerOver: NodeJS.Timeout | undefined;

                    try {
                        await unlessLost(
                            new Promise<void>((resolve) => {
                                staggerOver = setTimeout(resolve, deps.staggerMs);
                            }),
                        );
                    } finally {
                        // A loss ends the wait early: the timer must not hold the process for the rest of it.
                        clearTimeout(staggerOver);
                    }

                    // The operator can stop the run during the wait.
                    if (deps.aborted()) {
                        break;
                    }
                }

                const startedAt = Date.now();
                const child = deps.spawnLane(lane, envOf(lane));
                attempt.laneStarted = true;
                children.push(child);
                deps.log(
                    `lane ${laneName(lane)}/${lane.count}: ${lane.device} started, log ${lane.stateDir}/runner.log`,
                );
                exits.push(
                    child.exit.then((code) => {
                        deps.log(
                            `lane ${laneName(lane)} exited ${code} after ` +
                                `${Math.round((Date.now() - startedAt) / 1000)} s`,
                        );

                        return code;
                    }),
                );
            }

            codes = await unlessLost(Promise.all(exits));
        } catch (error) {
            // The lanes would run against a dead forward. Stop them, kill any that ignore it, and let them exit before
            // the devices go. A lane is done when its runner has exited and its group is gone: bash may exit on SIGTERM
            // while a child of its group stays.
            const exited = new Set<number>();
            const targets = children.map((child, index) => ({
                stop: (signal: StopSignal) => {
                    child.stop(signal);
                },
                running: () => child.running() || !exited.has(index),
            }));

            for (const [index, exit] of exits.entries()) {
                void exit.then(
                    () => exited.add(index),
                    () => exited.add(index),
                );
            }

            const outcome = await stopTargets(targets, {
                graceMs: deps.stopGraceMs ?? STOP_GRACE_MS,
                killWaitMs: deps.stopKillWaitMs ?? KILL_WAIT_MS,
            });

            if (outcome === 'stuck') {
                deps.log('a lane was still running after SIGKILL; the devices are stopped anyway');
            }

            throw error;
        }

        if (deps.aborted()) {
            return ABORTED;
        }

        // Read every lane's size at the END, before the screen check, the rerun record and the stamp: a run whose size
        // was not held to the end earns neither.
        await eachSetting((setting, lane) => setting.readEnd(lane));
        const held = settings.every((setting) => setting.endsAsRequested());
        outcomes.allowed &&= held;

        const runPlans = plans.filter((plan) => plan.lanes.length > 0);
        const checked = await deps.checkScreens(lanes);
        recordRerun(
            (platform, flow) => (checked.results.get(platform) ?? new Map<string, FlowResult>()).get(flow) !== 'passed',
        );
        const moved = await deps.treeMoved();
        const proved = new Set<LanePlatform>();

        for (const { adapter, lanes: own } of runPlans) {
            const causes = [
                ...own.flatMap((lane) =>
                    codes[lanes.indexOf(lane)] === 0 ? [] : [`lane ${laneName(lane)} did not exit 0`],
                ),
                ...(checked.code === 0 ? [] : ['the screen check failed']),
                ...(held ? [] : ['a text size or locale did not hold']),
                ...(moved === undefined ? [] : [moved]),
            ];

            if (causes.length === 0) {
                proved.add(adapter.platform);
            } else {
                deps.log(`${adapter.platform}: not evidence: ${causes.join('; ')}`);
            }
        }

        // A flow with no recorded result failed: its lane ran and gave none.
        recordEnd((platform, flow) => checked.results.get(platform)?.get(flow) ?? 'failed', proved);

        // A flow passes only on a recorded pass: one line each says how it ended, and any other ending fails the run
        // even when every lane exited 0 (a lane that stopped quietly leaves no result at all).
        let unpassed = 0;

        for (const plan of runPlans) {
            const { platform } = plan.adapter;
            const results = checked.results.get(platform) ?? new Map<string, FlowResult>();

            for (const line of flowResultLines({ platform, flows: plan.flows, results })) {
                deps.log(line);
            }

            unpassed += notPassed(plan.flows, results).length;
        }

        // A one-off is not part of the committed suite, so a run of one-offs earns the stamp nothing.
        for (const plan of plans.filter(
            (candidate) =>
                candidate.oneOffs.length === 0 && outcomes.allowed && stampAllowed(candidate.adapter.platform),
        )) {
            const { platform } = plan.adapter;

            await deps.settleStamp({
                platform,
                flows: plan.flows,
                owed: plan.owed,
                results: checked.results.get(platform) ?? new Map(),
                // An unproven run is not clean, so the stamp refuses it.
                recorderClean: proved.has(platform),
            });
        }

        return Math.max(...codes, checked.code, unpassed > 0 ? 1 : 0);
    };

    // Every step runs whatever the one before it did. The services stop before the run users go (a lane's reset needs
    // them), and the users go before the devices, so an interrupted teardown leaves no Clerk user behind it.
    // The size goes back to the default FIRST: it needs the lanes' devices up and the lock held, and it never throws.
    const tearDown = (): Promise<Error | undefined> =>
        firstFailure([
            // The settings go back in the reverse order they were set, all before the lock is released; no finish throws.
            () => eachSetting((setting, lane) => setting.finish(lane), [...settings].reverse()),
            () => services.stop(lanes),
            () => deps.removeRunUsers(platforms),
            ...started.map((lane) => async () => planOf.get(lane)?.adapter.stopDevice(lane)),
            ...prepared.map((adapter) => () => adapter.teardownHost()),
        ]);

    let code: number;

    try {
        code = await runLanes();
    } catch (error) {
        // Lanes that ran and ended without a result (a crash, a kill, a lost tunnel) failed every flow they were given.
        if (attempt.laneStarted && !deps.aborted()) {
            // The lanes ended without a result, so their size is read now: a run whose end is missing or wrong (a lost
            // tunnel reaches no device) records no outcome (2b).
            await eachSetting((setting, lane) => setting.readEnd(lane));
            outcomes.allowed &&= settings.every((setting) => setting.endsAsRequested());
            recordRerun(() => true);
            recordEnd(() => 'failed');
        }

        // A run that never started a lane, or was stopped, ran no flow.
        recordEnd(() => 'skipped');
        const cleanup = await tearDown();

        // The run's own failure is the one to report; a cleanup failure after it is logged, not swapped in.
        if (cleanup !== undefined) {
            deps.log(`the cleanup also failed: ${cleanup.message}`);
        }

        throw error;
    }

    // A stop returns before the screen check: no flow ended, so none ran.
    recordEnd(() => 'skipped');
    const cleanup = await tearDown();

    // After a run that ended on its own, a cleanup failure IS the outcome: a Clerk user may still stand.
    if (cleanup !== undefined) {
        throw cleanup;
    }

    const held = settings.every((setting) => !setting.failed());

    return { code: Math.max(code, held ? 0 : 1), settingsHeld: held };
}

/**
 * Wait for every promise, then throw the first rejection.
 *
 * @throws The first rejection, once all have settled.
 */
async function settleAll(work: readonly Promise<void>[]): Promise<void> {
    const rejected = (await Promise.allSettled(work)).find((outcome) => outcome.status === 'rejected');

    if (rejected !== undefined) {
        throw rejected.reason;
    }
}

/**
 * Run every step in order, each whatever the one before it did.
 *
 * @returns The first failure, or `undefined`.
 */
async function firstFailure(steps: readonly (() => Promise<unknown>)[]): Promise<Error | undefined> {
    let first: Error | undefined;

    for (const step of steps) {
        try {
            await step();
        } catch (error) {
            first ??= error instanceof Error ? error : new Error(inspect(error));
        }
    }

    return first;
}
