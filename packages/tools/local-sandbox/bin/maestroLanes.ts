/**
 * `npm run maestro:lanes -- --platform android|ios|both [--lanes <n>] [--flows <f...>] [--ios-device iphone|ipad]
 * [--no-wait]` — the local Maestro lane
 * orchestrator: N emulators, each running one run-mode `runMaestroFlows.sh` lane against the local sandbox, under one
 * host-owned set of shared services. `FULL_SUITE=1` runs the whole suite; with no `--flows` the impact selector picks.
 *
 * ⛔ A LOCAL e2e run (docs/CODING_STANDARDS.md §7.1a): it proves the app and the flows against this tree's services and
 * nothing about a deploy. It creates NO lane user: the lanes it can run are the lanes whose users exist
 * (`poolAdmin --list-local-lanes`), and adding one is the owner's `poolAdmin --apply --maestro-lane` run. The one Clerk
 * user it makes is each platform's erasure subject, which exists only during the run: `runUsers.ts` records its id in
 * `runUsers.<platform>.json` beside the lock, and the run deletes that id and no other when it ends.
 *
 * The run's order and its exits are `src/maestroLanes/laneRun.ts`; this file only wires the real world into it. The
 * toolchain, the Clerk keys, the LocalStack pin and the seed tools' settings come from `localMaestro.sh`'s own functions,
 * so each is stated once.
 *
 * @sideEffect Boots emulators, starts the queue consumers and the parse worker, resets the local pool, runs Maestro.
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    appendFileSync,
    closeSync,
    existsSync,
    mkdirSync,
    openSync,
    readdirSync,
    readFileSync,
    writeFileSync,
} from 'node:fs';
import { hostname } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';

import { GetQueueAttributesCommand, SQSClient } from '@aws-sdk/client-sqs';
import { clerkPoolAdminPort, listLocalLanes } from '@kitchensink/e2e-fixtures/poolAdmin';
import { appendLedger, ledgerFile } from '@kitchensink/e2e-plan/appendLedger';
import { readRoom } from '@kitchensink/e2e-plan/hostRoom';
import { MAESTRO_DIR } from '@kitchensink/e2e-plan/maestroFlows';
import { checkRecordedScreens, flowOutcomes } from '@kitchensink/e2e-plan/recordedScreens';
import { plannedFlows } from '@kitchensink/e2e-plan/plannedFlows';
import { selectionDigest } from '@kitchensink/e2e-plan/runLedger';
import { runPlan, type BaseJson, type GreenStamp } from '@kitchensink/e2e-plan/runPlan';
import { repoKeyOf, settleStamp, stateRoot, type Env, type StampStart } from '@kitchensink/e2e-plan/stampRun';

import { createAndroidAdapter } from '../src/maestroLanes/androidAdapter.js';
import { consolePort } from '../src/maestroLanes/androidSerials.js';
import { createMacAndroidHost } from '../src/maestroLanes/macAndroidHost.js';
import { IosAdapter } from '../src/maestroLanes/iosAdapter.js';
import type { IosDevice } from '../src/maestroLanes/iosLane.js';
import { admitAfterLock, type TreeNow } from '../src/maestroLanes/doorAdmit.js';
import { readDoorEvidence } from '../src/maestroLanes/doorEvidence.js';
import {
    bookTurnRoom,
    MAC_ROOM_TIMEOUT_MS,
    ROOM_MAX_WAIT_SECONDS,
    ROOM_POLL_SECONDS,
} from '../src/maestroLanes/doorRoom.js';
import { ledgerBaseOf } from '../src/maestroLanes/ledgerBase.js';
import { ledgerSink } from '../src/maestroLanes/ledgerSink.js';
import { readMacRoom } from '../src/maestroLanes/macRoom.js';
import { MacSession } from '../src/maestroLanes/macSession.js';
import { detailFromLanes } from '../src/maestroLanes/phaseRecord.js';
import { runKindOf } from '../src/maestroLanes/runKind.js';
import { createRunRecorder } from '../src/maestroLanes/runRecorder.js';
import { runTurns } from '../src/maestroLanes/turnRun.js';
import { createIosShell } from '../src/maestroLanes/iosShell.js';
import { acquireHostLockInOrder, currentBootId, pidIsAlive } from '../src/maestroLanes/hostLock.js';
import { parseLaneArgs, platformTurns, type LaneArgs } from '../src/maestroLanes/lanePlanning.js';
import { SCREEN_RECORD_FILE, spawnRunner, type LaneChild } from '../src/maestroLanes/laneProcess.js';
import { runLaneRun, type LaneRunDeps, type RunLedgerPort, type Selection } from '../src/maestroLanes/laneRun.js';
import {
    acquireWithWaitLog,
    exitCodeOfSignal,
    laneRunRequest,
    settingRecorders,
} from '../src/maestroLanes/laneWiring.js';
import { oneOffStaging } from '../src/maestroLanes/oneOffStage.js';
import { collectReadyFacts } from '../src/maestroLanes/readyFacts.js';
import { readyVerdict } from '../src/maestroLanes/readyGate.js';
import { stampStartOf } from '../src/maestroLanes/stampStart.js';
import { createRerunDoor } from '../src/maestroLanes/rerunDoor.js';
import { emptyUsage, laneProcesses, parsePs, recordSample, summarizeUsage } from '../src/maestroLanes/laneUsage.js';
import type { CommandPort, DeviceAdapter, LanePlatform, LaneSpec } from '../src/maestroLanes/laneTypes.js';
import { processGroup } from '../src/maestroLanes/stopGroups.js';
import { refusalForUnknownFlows } from '../src/maestroLanes/unknownFlows.js';
import { startService } from '../src/maestroLanes/serviceProcess.js';
import { CONSUMER_PLAN_RELATIVE, readConsumerPlan } from '../src/queueConsumers.js';
import { parseLocalSettings, type LocalSettings } from '../src/maestroLanes/localSettings.js';
import { BASE_ENVIRONMENT_SCRIPT } from '../src/maestroLanes/baseEnvironmentScript.js';
import { hostPortsFromEnv, localstackFromEnv, parseWorkerEnvFrom } from '../src/maestroLanes/stackFacts.js';
import { startSharedServices, type RunningService, type ServiceSpec } from '../src/maestroLanes/sharedServices.js';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const LOCAL_MAESTRO = path.join(REPO_ROOT, 'packages/tools/local-sandbox/bin/localMaestro.sh');
const RUNNER = path.join(REPO_ROOT, 'packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');
/** `localMaestro.sh`'s default state folder too; `localSettings.test.ts` holds the two equal. */
const STATE_DIR = path.join(stateRoot(), 'localMaestro');
/** Where the screen check writes one JSON report per platform, for the flow-row narrowing script. */
const SCREEN_EVIDENCE_DIR = path.join(stateRoot(), 'screenEvidence');
/** The door that makes and deletes the run's own Clerk users, by recorded id; `localMaestro.sh` uses the same one. */
const RUN_USERS = 'packages/tools/e2e-fixtures/src/runUsers.ts';

/** The run's record of the users it made: beside the lock, and the file `localMaestro.sh`'s door uses too. */
const runUserRecord = (platform: LanePlatform): string => path.join(STATE_DIR, `runUsers.${platform}.json`);

/**
 * The environment every lane starts from: `localMaestro.sh`'s toolchain, Clerk keys, LocalStack pin and seed settings,
 * read back as one `env -0`. The keys travel in memory only.
 *
 * @sideEffect Runs bash; may read the sandbox Clerk secret from real AWS once (cached by `localMaestro.sh`).
 */
function baseEnvironment(): Env {
    const result = spawnSync('bash', ['-c', BASE_ENVIRONMENT_SCRIPT, 'maestroLanes', LOCAL_MAESTRO, REPO_ROOT], {
        encoding: 'utf8',
        // The state folder travels in the environment, which `local_maestro_state_dir` reads and checks.
        env: { ...process.env, LOCAL_MAESTRO_STATE_DIR: STATE_DIR },
        stdio: ['ignore', 'pipe', 'inherit'],
        maxBuffer: 16 * 1024 * 1024,
    });

    if (result.status !== 0) {
        throw new Error('maestro:lanes: the local environment is not ready (see above)');
    }

    // `localMaestro.sh` pins its one emulator through ANDROID_SERIAL; a lane's device comes from its adapter.
    return Object.fromEntries(
        result.stdout
            .split('\0')
            .filter((pair) => pair.includes('=') && !pair.startsWith('ANDROID_SERIAL='))
            .map((pair) => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]),
    );
}

/**
 * The local stack's facts (the AVD, the origins, LocalStack, the service patterns), from their one home,
 * `localMaestro.sh`.
 *
 * @sideEffect Runs bash.
 */
function readLocalSettings(): LocalSettings {
    const result = spawnSync('bash', ['-c', '. "$1" && local_maestro_settings', 'maestroLanes', LOCAL_MAESTRO], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'inherit'],
    });

    if (result.status !== 0) {
        throw new Error('maestro:lanes: localMaestro.sh did not print its settings (see above)');
    }

    return parseLocalSettings(result.stdout);
}

/** Run a command to completion. Never throws for a non-zero exit; the caller reads the code. */
function run(command: string, args: readonly string[], options: { env?: Env; cwd?: string } = {}) {
    return new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
        execFile(
            command,
            [...args],
            { env: options.env, cwd: options.cwd ?? REPO_ROOT, maxBuffer: 64 * 1024 * 1024 },
            (error, stdout, stderr) => {
                const code = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
                resolve({ code, stdout, stderr });
            },
        );
    });
}

/** Start a process in its own group, logging to a file. */
function spawnDetached(
    command: string,
    args: readonly string[],
    log: string,
    env?: Env,
    cwd = REPO_ROOT,
): { pid: number } {
    const fd = openSync(log, 'w');
    const child = spawn(command, [...args], { env, cwd, stdio: ['ignore', fd, fd], detached: true });
    closeSync(fd);
    child.unref();

    return { pid: child.pid ?? -1 };
}

/**
 * The adapter for a platform. iOS and the Mac's Android refuse to build without `LOCAL_MAESTRO_IOS_HOST` (the variable's name
 * is kept for now: it names the Mac). Android runs on the Mac unless `LOCAL_MAESTRO_ANDROID_ON=wsl`.
 */
function adapterFor(platform: LanePlatform, env: Env, settings: LocalSettings, iosDevice: IosDevice): DeviceAdapter {
    if (platform === 'ios') {
        return new IosAdapter({
            device: iosDevice,
            shell: createIosShell(),
            env,
            repoRoot: REPO_ROOT,
            hostPorts: hostPortsFromEnv(env),
        });
    }

    const commands: CommandPort = {
        run: (command, args, options) => run(command, args, { env: options?.env ?? env, cwd: options?.cwd }),
        spawnDetached: (command, args, log) => spawnDetached(command, args, log, env),
        killGroup: (pid) => {
            processGroup(pid).stop('SIGTERM');
        },
        sleep: async (ms) => {
            await delay(ms);
        },
        readFile: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : undefined),
    };

    const host =
        settings.androidOn === 'mac'
            ? createMacAndroidHost({
                  shell: createIosShell(),
                  env,
                  repoRoot: REPO_ROOT,
                  hostPorts: hostPortsFromEnv(env),
                  settings,
                  readFile: commands.readFile,
              })
            : undefined;

    return createAndroidAdapter({
        repoRoot: REPO_ROOT,
        avd: settings.avd,
        localMaestro: LOCAL_MAESTRO,
        ...(host === undefined ? {} : { host }),
        recipeOrigin: settings.recipeOrigin,
        identityOrigin: settings.identityOrigin,
        foodOrigin: settings.foodOrigin,
        publishableKey: env['CLERK_PUBLISHABLE_KEY'] ?? '',
        commands,
        bootTimeoutMs: 300_000,
        environment: env,
    });
}

/** The services a lane run owns: every queue consumer the running stack planned, and the parse worker. */
function serviceSpecs(root: string, settings: LocalSettings, env: Env): readonly ServiceSpec[] {
    const consumers = readConsumerPlan(path.join(root, CONSUMER_PLAN_RELATIVE)).map(
        ({ name, queueUrl }): ServiceSpec => ({
            name,
            queueUrl,
            pattern: settings.consumerPattern(name),
            command: 'npx',
            args: ['tsx', 'packages/tools/local-sandbox/bin/queueConsumer.ts', name],
        }),
    );

    return [
        ...consumers,
        {
            name: 'parseWorker',
            pattern: settings.workerPattern,
            command: 'npm',
            args: ['run', 'dev', '--workspace=@kitchensink/recipe-workers'],
            // The worker's own `.env.development` names the default stack's ports; the running stack's win.
            env: parseWorkerEnvFrom(env),
        },
    ];
}

/** Start one service in its own group and wait until it is ready. */
const startServiceFor = (spec: ServiceSpec, env: Env, root: string): Promise<RunningService> => {
    const log = path.join(STATE_DIR, `service.${spec.name}.log`);

    return startService(spec, {
        log,
        spawn: () => spawnDetached(spec.command, spec.args, log, { ...env, ...spec.env }, root),
    });
};

const laneEnvFor = (base: Env, lane: LaneSpec): Env => ({
    ...base,
    MAESTRO_PLATFORM: lane.platform,
    COMMISE_E2E_SHARD: String(lane.index),
    E2E_SEED_STATE_DIR: lane.stateDir,
});

/** Run a seed or pool tool for one lane, failing loudly. */
async function tool(env: Env, what: string, args: readonly string[]): Promise<string> {
    const outcome = await run('npx', ['tsx', ...args], { env });

    if (outcome.code !== 0) {
        process.stderr.write(outcome.stderr);
        throw new Error(`maestro:lanes: ${what} failed`);
    }

    return outcome.stdout;
}

/**
 * One selector row, `flow|reason`, as a line a person reads: `flow (reason)`. Only the first `|` separates; a reason
 * may carry another. A row with no reason is the flow alone.
 *
 * @param row - A `needs-sandbox` or `prerequisite-not-run` row from the selector.
 * @returns The row as `flow (reason)`.
 */
function rowNote(row: string): string {
    const bar = row.indexOf('|');

    return bar === -1 ? row : `${row.slice(0, bar)} (${row.slice(bar + 1)})`;
}

/** What the runner selects for this platform's lanes, after its platform and local filters. */
async function selectFlows(base: Env, platform: LanePlatform, selector: string) {
    const outcome = await run('bash', [RUNNER, 'shard-selection', '1', '1', ...selector.split(' ').filter(Boolean)], {
        env: { ...base, MAESTRO_PLATFORM: platform, MAESTRO_LOCAL: '1' },
    });
    const values = (key: string) =>
        outcome.stdout.split('\n').flatMap((line) => (line.startsWith(`${key}=`) ? [line.slice(key.length + 1)] : []));

    if (outcome.code !== 0) {
        if (/can (run|serve) NONE/u.test(outcome.stderr)) {
            return { flows: [], notes: [outcome.stderr.trim()], owed: [], spine: [] };
        }

        throw new Error(`maestro:lanes: the runner could not select flows: ${outcome.stderr.trim()}`);
    }

    return {
        flows: values('flow'),
        spine: values('spine'),
        owed: values('needs-sandbox').map((row) => row.split('|')[0] ?? ''),
        notes: [
            ...values('needs-sandbox').map((row) => `not run locally: needs sandbox - ${rowNote(row)}`),
            ...values('prerequisite-not-run').map((row) => `prerequisite not run locally: ${rowNote(row)}`),
            ...values('excluded').map((flow) => `excluded on ${platform}: ${flow}`),
        ],
    };
}

/** What the selector said for one platform, and where its green stamp stood when it said it. */
interface PlatformChoice {
    readonly selection: Selection;
    /** Set only when the selector chose the set (a forced full suite counts); a list named on the command line has none. */
    readonly start?: StampStart;
    /** What the selector measured the change from, as the run's record names it. */
    readonly planned?: {
        readonly base: BaseJson;
        readonly previous: GreenStamp | null;
        readonly reasons: readonly string[];
    };
}

/**
 * The selection of each platform: the flows named on the command line for all of them, or the impact selector's answer
 * for each (FULL_SUITE asks it too, for the stamp's tree; the selector answers `all`). A selector that fails runs
 * everything and moves no stamp.
 *
 * @sideEffect Runs the selector once per platform.
 */
async function resolveSelection(
    args: LaneArgs,
    env: Env,
    log: (line: string) => void,
): Promise<ReadonlyMap<LanePlatform, PlatformChoice>> {
    const choices = new Map<LanePlatform, PlatformChoice>();

    for (const platform of args.platforms) {
        if (args.selection !== 'changed' && args.selection !== 'all') {
            choices.set(platform, { selection: args.selection });
            continue;
        }

        try {
            const plan = await runPlan(REPO_ROOT, env, { platform });

            plan.warnings.forEach((warning) => log(`warning: ${warning}`));

            choices.set(platform, {
                selection: plan.mobile.kind === 'all' ? 'all' : plan.mobile.ids,
                planned: {
                    base: plan.base,
                    previous: plan.previous,
                    reasons: plan.mobile.kind === 'all' ? plan.mobile.reasons : [],
                },
                ...(plan.treeAtStart === null
                    ? {}
                    : { start: { planTree: plan.treeAtStart, previous: plan.previous ?? undefined } }),
            });
        } catch (error) {
            log(`the impact selector failed on ${platform}, so every flow runs (${String(error)})`);
            choices.set(platform, { selection: 'all' });
        }
    }

    return choices;
}

/**
 * Start the shared services for the run, then build the downgraded owner's world (`recipes/makePublicConfirm` reads
 * it); building it creates no user.
 *
 * @sideEffect Starts the queue consumers and the parse worker; writes the local recipe world.
 */
async function startServices(base: Env, settings: LocalSettings) {
    // The stack is this checkout's: `local_maestro_stack_env` refused the run otherwise.
    const root = REPO_ROOT;
    const sqs = new SQSClient({
        endpoint: localstackFromEnv(base),
        region: 'us-east-1',
        credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
    });
    const services = await startSharedServices(serviceSpecs(root, settings, base), {
        listProcesses: async () =>
            (await run('ps', ['-eo', 'pid=,args='])).stdout
                .split('\n')
                .map((line) => /^\s*(\d+)\s+(.*)$/u.exec(line))
                .flatMap((match) => (match === null ? [] : [{ pid: Number(match[1]), command: match[2] ?? '' }]))
                .filter((entry) => entry.pid !== process.pid),
        unusableBecause: async (spec) => {
            if (spec.queueUrl === undefined) {
                return undefined;
            }

            try {
                await sqs.send(
                    new GetQueueAttributesCommand({ QueueUrl: spec.queueUrl, AttributeNames: ['QueueArn'] }),
                );

                return undefined;
            } catch (error) {
                return `its queue ${spec.queueUrl} is not in LocalStack (${error instanceof Error ? error.name : String(error)})`;
            }
        },
        start: (spec) => startServiceFor(spec, base, root),
        resetPool: async (lane) => {
            await tool(laneEnvFor(base, lane), `the pool reset of lane ${lane.platform}-${lane.index}`, [
                'packages/tools/e2e-seed/src/resetPool.ts',
                '--tier',
                'maestro',
                '--platform',
                lane.platform,
                '--shard',
                String(lane.index),
            ]);
        },
    });
    const built = await run('npm', ['run', 'ensure-downgraded', '--workspace=packages/tools/e2e-seed'], {
        env: { ...base, E2E_ROLE_USERS_NAMESPACE: 'shared' },
    });

    if (built.code !== 0) {
        process.stderr.write(built.stderr);
        await services.stop([]);
        throw new Error('maestro:lanes: the downgraded owner world could not be built');
    }

    return services;
}

/**
 * Sample each live lane's processes every few seconds into `<lane>/usage.tsv`, and log each lane's mean CPUs and peak
 * memory when it ends: the measurement behind an adapter's `laneCost`.
 *
 * @sideEffect Runs `ps` on a timer and writes the lane's usage file.
 */
function watchUsage(lane: LaneSpec, child: LaneChild, log: (line: string) => void): void {
    let usage = emptyUsage();
    const file = path.join(lane.stateDir, 'usage.tsv');
    writeFileSync(file, 'epochMs\tcpuSeconds\trssKb\n');

    const sample = (): void => {
        const rows = laneProcesses(
            parsePs(spawnSync('ps', ['-eo', 'pid=,pgid=,times=,rss=,args='], { encoding: 'utf8' }).stdout),
            {
                runnerPgid: child.pid,
                consolePort: consolePort(lane.device),
            },
        );
        const at = Date.now();
        usage = recordSample(usage, rows, at);
        appendFileSync(file, `${at}\t${usage.cpuSeconds}\t${rows.reduce((sum, row) => sum + row.rssKb, 0)}\n`);
    };

    const timer = setInterval(sample, 5_000);
    sample();

    void child.exit.then(() => {
        clearInterval(timer);
        const { seconds, meanCpus, peakRssBytes } = summarizeUsage(usage);
        log(
            `lane ${lane.platform}-${lane.index} usage: ${meanCpus} CPUs mean, ${(peakRssBytes / 1024 ** 3).toFixed(1)} GiB peak, over ${Math.round(seconds)} s`,
        );
    });
}

/**
 * The ready gate over the facts of a run, printing each refusal. One place for both callers: the door and the
 * `ready-gate` subcommand `localMaestro.sh flows` calls before any step.
 *
 * @sideEffect Reads gh and git through `collectReadyFacts` and writes refusals to stderr.
 */
async function readyVerdictFor(args: LaneArgs): Promise<ReturnType<typeof readyVerdict>> {
    const verdict = readyVerdict(
        await collectReadyFacts({
            exec: run,
            env: process.env,
            flows: args.oneOffs === undefined && typeof args.selection === 'object' ? args.selection : undefined,
            flowFileOf: (flow) => `${MAESTRO_DIR}/${flow}.yaml`,
        }),
    );

    if (verdict.kind === 'refused') {
        for (const refusal of verdict.refusals) {
            process.stderr.write(`maestro:lanes: refused (${refusal.id}): ${refusal.cause}. Next: ${refusal.next}.\n`);
        }
    }

    return verdict;
}

async function main(argv: readonly string[]): Promise<number> {
    // `ready-gate --flows a b`: only the gate, for the paths that start a run by themselves. Exit 2 is a refusal.
    if (argv[0] === 'ready-gate') {
        const gated = await readyVerdictFor(parseLaneArgs(['--platform', 'android', ...argv.slice(1)], process.env));

        return gated.kind === 'refused' ? 2 : 0;
    }

    const args = parseLaneArgs(argv, process.env);

    // The runner fails open on a flow id it does not know and would run the whole tier, so a named id it has no row for
    // is refused first of all: before the ready gate asks GitHub anything, and before the state folder, the device lock
    // or the room check (#662).
    const refusal = refusalForUnknownFlows(args.selection, () => plannedFlows(REPO_ROOT));

    if (refusal !== undefined) {
        process.stderr.write(`${refusal}\n`);

        return 2;
    }

    // The ready gate comes next, before the state folder, the settings or the Clerk key read: a refusal does nothing.
    const verdict = await readyVerdictFor(args);

    if (verdict.kind === 'refused') {
        return 2;
    }

    mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
    const settings = readLocalSettings();
    const androidHost = settings.androidOn;
    const base = baseEnvironment();
    // `listLocalLanes` and the lane slots read the namespace from this process.
    process.env['E2E_POOL_NAMESPACE'] = 'local';

    const log = (line: string): void => {
        process.stdout.write(`maestro:lanes: ${new Date().toISOString().slice(11, 19)} ${line}\n`);
    };

    // The reference of a problem report: the run's first line says it was given, and the door
    // stores it with the flows it released.
    const reference = (process.env['MAESTRO_PROBLEM'] ?? '').trim();

    if (reference !== '') {
        log(`MAESTRO_PROBLEM=${reference}`);
    }

    // The head the gate judged. Admission compares the tree against it, and every record names it.
    const head = verdict.head;
    const rerun = createRerunDoor({
        historyFile: path.join(STATE_DIR, 'rerunHistory.json'),
        head,
        digestOf: (flow) => {
            const file = path.join(REPO_ROOT, MAESTRO_DIR, `${flow}.yaml`);

            return existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : 'no-file';
        },
        iosDevice: args.iosDevice,
        ...(reference === '' ? {} : { reference }),
        now: () => new Date().toISOString(),
        report: (line) => process.stderr.write(`${line}\n`),
    });

    // A one-off run runs only its own flows: the impact selector has nothing to say about them.
    const choices =
        args.oneOffs === undefined ? await resolveSelection(args, base, log) : new Map<LanePlatform, PlatformChoice>();

    const children = new Set<LaneChild>();
    let aborted = false;

    const abort = (): void => {
        aborted = true;

        for (const child of children) {
            child.stop();
        }
    };

    // A signal while this run waits in line ends the wait (its ticket is removed) and exits with the signal's code.
    const waiting = new AbortController();
    let signalCode = 0;

    const onSignal = (signal: 'SIGINT' | 'SIGTERM') => (): void => {
        signalCode = exitCodeOfSignal(signal);
        waiting.abort();
        abort();
    };

    process.on('SIGINT', onSignal('SIGINT'));
    process.on('SIGTERM', onSignal('SIGTERM'));

    // Sorts by age, and holds no `:` or `.` (a folder name on the Mac side of an rsync too).
    const runStamp = new Date().toISOString().replace(/[:.]/gu, '-');

    // `-`, never `.`: a platform's run is `<runId>.<platform>`.
    const runId = `${runStamp}-${String(process.pid)}`;
    const host = hostname();
    const ownFile = ledgerFile(stateRoot(), await repoKeyOf(REPO_ROOT), host, 'door');
    const append = ledgerSink(ownFile, appendLedger, log);
    const now = (): string => new Date().toISOString();

    const deps: LaneRunDeps = {
        adapterFor: (platform) => adapterFor(platform, base, settings, args.iosDevice),
        stateDir: STATE_DIR,
        runStamp,
        repoRoot: REPO_ROOT,
        lockDir: path.join(STATE_DIR, 'locks'),
        baseEnv: base,
        acquireLock: async () => {
            const asked = Date.now();
            let waited = false;
            const lock = await acquireWithWaitLog(
                (onWait) =>
                    acquireHostLockInOrder(
                        path.join(STATE_DIR, 'maestroLanes.lock'),
                        process.pid,
                        pidIsAlive,
                        currentBootId(),
                        'maestro:lanes',
                        {
                            now: Date.now,
                            sleep: (ms) => delay(ms),
                            signal: waiting.signal,
                            wait: args.wait,
                            onWait: (place) => {
                                waited = true;
                                onWait(place);
                            },
                        },
                    ),
                log,
            );

            if (waited) {
                const seconds = Math.round((Date.now() - asked) / 1000);
                append({ v: 1, ev: 'loadWait', runId, at: now(), from: 'lock', seconds, host });
            }

            return lock;
        },
        selectFlows: (platform, selector) => selectFlows(base, platform, selector),
        pack: async (platform, index, count, flows) => {
            const outcome = await run('bash', [RUNNER, 'pack', platform, String(index), String(count), ...flows]);

            if (outcome.code !== 0) {
                throw new Error(
                    `maestro:lanes: the runner could not pack lane ${index}/${count}: ${outcome.stderr.trim()}`,
                );
            }

            return outcome.stdout.split('\n').flatMap((line) => (line.startsWith('flow=') ? [line.slice(5)] : []));
        },
        identityCap: async (platform) =>
            (await listLocalLanes(clerkPoolAdminPort(base['CLERK_SECRET_KEY'] ?? ''), platform)).present,
        startServices: () => startServices(base, settings),
        createRunUsers: async (platforms) => {
            for (const platform of platforms) {
                const made = await tool(base, `making the ${platform} run erasure subject`, [
                    RUN_USERS,
                    '--create-run-erasure-subject',
                    '--platform',
                    platform,
                    '--record',
                    runUserRecord(platform),
                ]);
                log(made.trim());
            }
        },
        removeRunUsers: async (platforms) => {
            let failure: Error | undefined;

            // Every platform's record is tried, so one failure does not strand the other platform's subject.
            for (const platform of platforms) {
                try {
                    const deleted = await tool(base, `deleting the ${platform} run users`, [
                        RUN_USERS,
                        '--delete-run-users',
                        '--record',
                        runUserRecord(platform),
                    ]);
                    log(deleted.trim());
                } catch (error) {
                    failure ??= error instanceof Error ? error : new Error(inspect(error));
                }
            }

            if (failure !== undefined) {
                throw failure;
            }
        },
        setupLane: async (lane, env) => {
            await tool(env, `aligning lane ${lane.index}'s identities`, [
                'packages/tools/local-sandbox/bin/alignIdentities.ts',
            ]);
            const manifest = await tool(env, `provisioning lane ${lane.index}`, [
                'packages/tools/e2e-seed/src/provision.ts',
            ]);
            writeFileSync(lane.fixtureEnvFile, manifest, { mode: 0o600 });
        },
        spawnLane: (lane, env) => {
            const child = spawnRunner({
                script: RUNNER,
                cwd: REPO_ROOT,
                env,
                log: path.join(lane.stateDir, 'runner.log'),
            });
            children.add(child);
            void child.exit.then(() => children.delete(child));

            // The Mac's emulators are not WSL processes: `ps` here cannot see them (`maestro:macUsage` measures those).
            if (lane.platform === 'android' && androidHost === 'wsl') {
                watchUsage(lane, child, log);
            }

            return child;
        },
        checkScreens: (lanes) => {
            const report = checkRecordedScreens(
                REPO_ROOT,
                lanes.map((lane) => ({ platform: lane.platform, file: path.join(lane.stateDir, SCREEN_RECORD_FILE) })),
                SCREEN_EVIDENCE_DIR,
            );

            for (const line of report.text.split('\n').filter((text) => text !== '')) {
                log(line);
            }

            if (report.flows === 0) {
                log('no flow recorded a result, so the recorder did not run and no screen was checked');
            }

            return Promise.resolve({ code: report.failed ? 1 : 0, results: report.results });
        },
        settleStamp: (settlement) =>
            settleStamp({
                repo: REPO_ROOT,
                platform: settlement.platform,
                start: stampStartOf(verdict.kind, choices.get(settlement.platform)?.start),
                outcomes: flowOutcomes(settlement.flows, settlement.results),
                owed: settlement.owed,
                recorderClean: settlement.recorderClean,
                log,
            }),
        aborted: () => aborted,
        checkRerun: rerun.checkRerun,
        recordRerun: rerun.recordRerun,
        ...settingRecorders(),
        ...oneOffStaging({ oneOffs: args.oneOffs, maestroDir: path.join(REPO_ROOT, MAESTRO_DIR), runId: runStamp }),
        staggerMs: args.staggerSeconds * 1000,
        log,
    };

    const request = (platforms: readonly LanePlatform[]) =>
        laneRunRequest(args, platforms, {
            android: choices.get('android')?.selection ?? 'all',
            ios: choices.get('ios')?.selection ?? 'all',
        });

    const hasWork = (platform: LanePlatform): boolean => {
        const { selection } = request([platform]);
        const chosen = typeof selection === 'string' || !('android' in selection) ? selection : selection[platform];

        return typeof chosen === 'string' || chosen.length > 0;
    };

    const readTree = async (): Promise<TreeNow> => {
        const [at, status] = await Promise.all([
            run('git', ['rev-parse', 'HEAD']),
            run('git', ['status', '--porcelain']),
        ]);

        return at.code === 0 && status.code === 0
            ? { kind: 'ok', head: at.stdout.trim(), dirty: status.stdout.trim() !== '' }
            : { kind: 'error' };
    };

    const admit = (platforms: readonly LanePlatform[]) =>
        admitAfterLock({
            head,
            readTree,
            book: () =>
                bookTurnRoom({
                    platforms: platforms.filter(hasWork),
                    androidHost,
                    iosDevice: args.iosDevice,
                    readers: {
                        local: readRoom,
                        mac: () =>
                            readMacRoom(
                                (signal) =>
                                    new MacSession({ env: base, repoRoot: REPO_ROOT, shell: createIosShell() }).facts(
                                        signal,
                                    ),
                                MAC_ROOM_TIMEOUT_MS,
                            ),
                    },
                    sleep: async (seconds) => {
                        await delay(seconds * 1000, undefined, { signal: waiting.signal });
                    },
                    maxWaitSeconds: args.wait ? ROOM_MAX_WAIT_SECONDS : 0,
                    pollSeconds: ROOM_POLL_SECONDS,
                    runId,
                    host,
                    now,
                    append,
                }),
        });

    /** The platforms this run has written a `start` for. */
    const recorded = new Set<LanePlatform>();
    const previousOf = (platform: LanePlatform): GreenStamp | undefined =>
        stampStartOf(verdict.kind, choices.get(platform)?.start)?.previous;

    const recorderFor = (): RunLedgerPort => {
        const recorder = createRunRecorder({
            append,
            now,
            runId,
            host,
            head,
            ...(verdict.kind === 'ready' ? { pr: verdict.pr } : { diagnosisReason: verdict.reason }),
            runKind: runKindOf(verdict.kind, args),
            baseOf: (platform) => {
                const planned = choices.get(platform)?.planned;

                return planned === undefined
                    ? { kind: 'none', reason: 'no impact selection was made for this run' }
                    : ledgerBaseOf(planned.base, planned.previous);
            },
            reasonsOf: (platform) => choices.get(platform)?.planned?.reasons ?? [],
            detailOf: detailFromLanes,
        });

        return {
            start: (plans) => {
                plans.forEach((plan) => recorded.add(plan.platform));
                recorder.start(plans);
            },
            end: (endings) => {
                recorder.end(endings);
            },
        };
    };

    /** Print what the run can prove, from what is on disk. */
    const report = async (): Promise<void> => {
        const whole = new Map<LanePlatform, { digest: string; owed: readonly string[] }>();

        for (const platform of recorded) {
            try {
                const { flows, owed } = await selectFlows(base, platform, '');
                whole.set(platform, { digest: selectionDigest([...new Set(flows)]), owed });
            } catch (error) {
                log(`the whole ${platform} tier could not be listed: ${String(error)}`);
            }
        }

        const lines = await readDoorEvidence(
            {
                readFile: (file) => (existsSync(file) ? readFileSync(file, 'utf8') : ''),
                listLedgerFiles: () => {
                    const folder = path.dirname(ownFile);

                    return existsSync(folder) ? readdirSync(folder).map((name) => path.join(folder, name)) : [];
                },
                mergeBase: async (baseRefOid) => {
                    const asked = await run('git', ['merge-base', 'HEAD', baseRefOid]);
                    const commit = asked.stdout.trim();

                    return asked.code === 0 && /^[0-9a-f]{40}$/u.test(commit) ? commit : undefined;
                },
            },
            {
                runId,
                ownFile,
                platforms: args.platforms,
                head,
                baseRefOid: verdict.kind === 'ready' ? verdict.baseRefOid : undefined,
                ownPassRecordCommit: (platform) => previousOf(platform)?.head,
                tierDigest: (platform) => whole.get(platform)?.digest ?? '',
                owed: (platform) => whole.get(platform)?.owed ?? [],
            },
        );

        lines.forEach(log);
    };

    // The Mac hosts one platform at a time: Android then iOS are two turns and the exit code is the worse of the two. A
    // turn that was stopped (SIGINT or SIGTERM) ends the run.
    return runTurns({
        turns: platformTurns(args.platforms, androidHost),
        recorderFor,
        runTurn: (platforms, record) =>
            runLaneRun({ ...deps, record, admit: () => admit(platforms) }, request(platforms)),
        aborted: () => aborted,
        signalCode: () => signalCode,
        report,
        log,
    });
}

main(process.argv.slice(2)).then(
    (code) => {
        process.exitCode = code;
    },
    (error: unknown) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
    },
);
