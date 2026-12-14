/**
 * One lane's process: the runner's run mode (`runMaestroFlows.sh` with no subcommand) under the lane's environment, in
 * its own process group, logging to the lane's own file. A lane owns no shared service; it starts and kills nothing but
 * its own runner.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { constants } from 'node:os';
import path from 'node:path';

import type { Env } from '@kitchensink/e2e-plan/stampRun';

import type { LaneSpec } from './laneTypes.js';
import { localeTag, type DeviceLocale } from './localeValues.js';
import { PHASE_RECORD_FILE } from './phaseRecord.js';
import { processGroup, type StopSignal } from './stopGroups.js';

/** The file in a lane's state folder the runner records the screens its flows showed to. */
export const SCREEN_RECORD_FILE = 'screenRecord.tsv';

/** The exit code a shell reports: the child's own, or `128 + n` for signal `n`. */
export const exitCodeOf = (code: number | null, signal: NodeJS.Signals | null): number =>
    code ?? (signal === null ? 1 : 128 + (constants.signals[signal] ?? 0));

/**
 * The exit code of a child: its own, `128 + n` for signal `n`, or 1 when it could not start. It handles the child's
 * `error` event, so a failed spawn ends the child instead of leaving it pending and raising an unhandled event.
 *
 * @sideEffect Attaches `error` and `exit` listeners to the child.
 */
export const exitOf = (child: ChildProcess): Promise<number> =>
    new Promise<number>((resolve) => {
        child.once('error', () => resolve(1));
        child.once('exit', (code, signal) => resolve(exitCodeOf(code, signal)));
    });

export interface LaneChild {
    readonly pid: number;
    /** The runner's exit code; a signal is `128 + n`, as a shell reports it. */
    readonly exit: Promise<number>;
    /** Whether any process of the lane's group is still alive, as the leader may exit while a child stays. */
    running(): boolean;
    /** A signal to the lane's whole process group: SIGTERM unless told otherwise. */
    stop(signal?: StopSignal): void;
}

/**
 * Start a runner.
 *
 * @sideEffect Spawns `bash <script>` detached, writing stdout and stderr to `log`.
 */
export function spawnRunner(input: {
    readonly script: string;
    readonly cwd: string;
    readonly env: Env;
    readonly log: string;
}): LaneChild {
    const fd = openSync(input.log, 'w');
    const child = spawn('bash', [input.script], {
        cwd: input.cwd,
        env: input.env,
        stdio: ['ignore', fd, fd],
        detached: true,
    });
    closeSync(fd);

    return {
        pid: child.pid ?? -1,
        exit: exitOf(child),
        ...processGroup(child.pid ?? -1),
    };
}

/**
 * The run-mode environment of one lane: the caller's environment, the runner's lane contract, the seed tools' lane
 * settings, then the device adapter's part, which wins. Pure.
 */
export function laneRunnerEnv(input: {
    readonly base: Env;
    readonly lane: LaneSpec;
    readonly selector: string;
    readonly lockDir: string;
    /** Where the runner keeps the debug folder of a flow that fails (`failureEvidenceDir`). */
    readonly evidenceDir: string;
    readonly adapterEnv: Readonly<Record<string, string>>;
    /** The staged one-off flow ids the runner runs instead of selecting from its registry; none for a normal run. */
    readonly oneOffFlows?: readonly string[];
    /** The locale the run set on its devices; absent when the run names none, so the flows see no `DEVICE_LOCALE`. */
    readonly locale?: DeviceLocale;
}): Env {
    const { lane } = input;

    // A locale the caller's own shell exported is never the run's: only `--locale` names one.
    const base = Object.fromEntries(Object.entries(input.base).filter(([key]) => key !== 'MAESTRO_DEVICE_LOCALE'));

    return {
        ...base,
        MAESTRO_PLATFORM: lane.platform,
        MAESTRO_FLOW_SELECTOR: input.selector,
        ...(input.oneOffFlows === undefined || input.oneOffFlows.length === 0
            ? {}
            : { MAESTRO_ONE_OFF_FLOWS: input.oneOffFlows.join(' ') }),
        ...(input.locale === undefined ? {} : { MAESTRO_DEVICE_LOCALE: localeTag(input.locale) }),
        MAESTRO_SHARD_INDEX: String(lane.index),
        MAESTRO_SHARD_COUNT: String(lane.count),
        MAESTRO_DRIVER_PORT: String(lane.driverPort),
        MAESTRO_FIXTURE_ENV_FILE: lane.fixtureEnvFile,
        MAESTRO_LOCAL: '1',
        // The runner starts a device run only through the door (or CI): a lane this door starts is its own proof.
        MAESTRO_DOOR_RUN: '1',
        MAESTRO_LOCK_DIR: input.lockDir,
        COMMISE_E2E_SHARD: String(lane.index),
        E2E_SEED_STATE_DIR: lane.stateDir,
        // The runner appends the screens each flow showed (the test build logs them) and each flow's result here;
        // `checkScreens` reads it after the lanes exit.
        MAESTRO_SCREEN_RECORD: path.join(lane.stateDir, SCREEN_RECORD_FILE),
        // The runner times each flow here; the door reads it into the run's ledger events.
        MAESTRO_PHASE_RECORD: path.join(lane.stateDir, PHASE_RECORD_FILE),
        MAESTRO_EVIDENCE_DIR: input.evidenceDir,
        E2E_POOL_NAMESPACE: 'local',
        // The five read-only role users are CI's shared ones; serving them by default is what keeps the role flows run
        // rather than skipped. The run-mode role lock covers the one that writes.
        E2E_ROLE_USERS_NAMESPACE: 'shared',
        ...input.adapterEnv,
    };
}
