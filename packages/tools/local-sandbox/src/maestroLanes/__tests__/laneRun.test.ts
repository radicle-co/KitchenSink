/**
 * The lane run, end to end over fakes: a fake device adapter, fake shared services, and a STUB runner script that
 * records the environment it was started with and exits with a code the test chooses. The real lane process code
 * spawns it, so the environment each lane is given and the exit code the run reports are what a real run would see.
 */
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUnusedLocaleDriver } from '../__fixtures__/unusedLocaleDriver.js';
import { NEVER_LOST, type DeviceAdapter, type LanePlatform, type LaneSpec, type ShotLister } from '../laneTypes.js';
import type { TextSizeDriver, TextSizeLaneRecord } from '../textSizeGuard.js';
import { textSizeValue, type TextSize } from '../textSizeValues.js';
import type { HostLock } from '../hostLock.js';
import {
    ADMIT_REFUSED_EXIT,
    RERUN_REFUSED_EXIT,
    runLaneRun as runClasses,
    type LaneRunDeps,
    type LaneRunRequest,
    type RunLedgerPort,
    hasWork,
} from '../laneRun.js';
import { laneRunRequest } from '../laneWiring.js';
import { spawnRunner, type LaneChild } from '../laneProcess.js';
import type { SharedServices } from '../sharedServices.js';

/** A run of the default device classes, which is every case here that names none. */
const runLaneRun = (
    deps: LaneRunDeps,
    request: Omit<LaneRunRequest, 'iosDevice' | 'androidDevice'> &
        Partial<Pick<LaneRunRequest, 'iosDevice' | 'androidDevice'>>,
): Promise<number> => runClasses(deps, { iosDevice: 'iphone', androidDevice: 'phone', ...request });
import type { StopSignal } from '../stopGroups.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A runner that writes its env to `<MAESTRO_FIXTURE_ENV_FILE>.env` and exits `EXIT_<index>` (default 0). */
function stubRunner(dir: string): string {
    const file = path.join(dir, 'runner.sh');
    writeFileSync(
        file,
        [
            '#!/usr/bin/env bash',
            'env | sort > "${MAESTRO_FIXTURE_ENV_FILE}.env"',
            'code_var="EXIT_${MAESTRO_SHARD_INDEX}"',
            'exit "${!code_var:-0}"',
            '',
        ].join('\n'),
    );
    chmodSync(file, 0o755);

    return file;
}

/** What each fake device shows, by device name. An unset Android device is `null`; an unset iOS one is `large`. */
type FakeSizes = Map<string, string | null>;

/** A text-size driver over `sizes`. Every call is an event whose text starts with `log`, so the order tests see it. */
function fakeTextSize(events: string[], platform: LanePlatform, sizes: FakeSizes): TextSizeDriver {
    return {
        platform,
        deviceIdOf: (lane) => lane.device,
        read: (target) => {
            events.push(`log textsize read ${target.id}`);

            return Promise.resolve(sizes.get(target.id) ?? (platform === 'android' ? null : 'large'));
        },
        write: (target, size: TextSize) => {
            events.push(`log textsize write ${target.id} ${size}`);
            sizes.set(target.id, textSizeValue(platform, size));

            return Promise.resolve();
        },
    };
}

/** A host whose clock is fixed and whose flows wrote one shot named for its platform, so a mix-up shows. */
const fakeShots = (platform: LanePlatform): ShotLister => ({
    nowMs: () => Promise.resolve(0),
    between: () => Promise.resolve([`${platform}.png`]),
});

function fakeAdapter(
    events: string[],
    platform: LanePlatform = 'android',
    lost: Promise<Error> = NEVER_LOST,
    sizes: FakeSizes = new Map(),
): DeviceAdapter {
    return {
        platform,
        textSize: fakeTextSize(events, platform, sizes),
        locale: makeUnusedLocaleDriver(platform),
        shots: fakeShots(platform),
        lost: () => lost,
        laneCost: { cpus: 1, memBytes: 1 },
        maxLanes: 8,
        hostFacts: () => Promise.resolve({ cpus: 64, load1: 0, memAvailable: 1024 }),
        prepareHost: () => {
            events.push(`prepareHost ${platform}`);

            return Promise.resolve();
        },
        deviceFor: (index) => (platform === 'android' ? `emulator-${5554 + 2 * index}` : `ks-maestro-lane-${index}`),
        startDevice: (lane) => {
            events.push(`startDevice ${lane.platform}-${lane.index}`);

            return Promise.resolve();
        },
        laneEnv: (lane) => ({ ANDROID_SERIAL: lane.device, MAESTRO_SKIP_INSTALL: '1' }),
        stopDevice: (lane) => {
            events.push(`stopDevice ${lane.platform}-${lane.index}`);

            return Promise.resolve();
        },
        teardownHost: () => {
            events.push(`teardownHost ${platform}`);

            return Promise.resolve();
        },
    };
}

/** The adapter with a preflight that records itself and fails with `failure` when one is given. */
function withPreflight(events: string[], adapter: DeviceAdapter, failure?: Error): DeviceAdapter {
    return {
        ...adapter,
        preflight: () => {
            events.push(`preflight ${adapter.platform}`);

            return failure === undefined ? Promise.resolve() : Promise.reject(failure);
        },
    };
}

/**
 * A lane child the test controls. `finish` ends its `exit`; `onStart` runs when it is made and `onStop` on each signal.
 * It reports no group unless `running` says otherwise.
 */
function fakeLaneChild(behaviour: {
    readonly running?: () => boolean;
    readonly onStart?: () => void;
    readonly onStop?: (signal: StopSignal, finish: (code: number) => void) => void;
}): LaneChild {
    let finish: (code: number) => void = () => undefined;
    const exit = new Promise<number>((resolve) => {
        finish = resolve;
    });
    behaviour.onStart?.();

    return {
        pid: 0,
        exit,
        running: behaviour.running ?? (() => false),
        stop: (signal = 'SIGTERM') => {
            behaviour.onStop?.(signal, finish);
        },
    };
}

interface Harness {
    readonly events: string[];
    readonly state: string;
    readonly deps: LaneRunDeps;
    /** What each fake device shows now. */
    readonly sizes: FakeSizes;
    /** The last text-size record written for each lane, by `<platform>-<index>`. */
    readonly records: Map<string, TextSizeLaneRecord>;
}

function harness(overrides: Partial<LaneRunDeps> = {}, env: Readonly<Record<string, string>> = {}): Harness {
    const state = mkdtempSync(path.join(tmpdir(), 'laneRun-'));
    dirs.push(state);
    const events: string[] = [];
    const sizes: FakeSizes = new Map();
    const records = new Map<string, TextSizeLaneRecord>();
    const runner = stubRunner(state);
    const services: SharedServices = {
        resetLanes: (lanes) => {
            events.push(`resetLanes ${lanes.map((lane) => `${lane.platform}-${lane.index}`).join(',')}`);

            return Promise.resolve();
        },
        stop: (lanes) => {
            events.push(`stopServices ${lanes.map((lane) => `${lane.platform}-${lane.index}`).join(',')}`);

            return Promise.resolve();
        },
    };

    /** The flows the run asked `pack` to place, per platform: the run's own plan, whichever `pack` a test brings. */
    const planned = new Map<string, readonly string[]>();
    const given: LaneRunDeps = {
        adapterFor: (platform) => fakeAdapter(events, platform, NEVER_LOST, sizes),
        aborted: () => false,
        recordLocale: () => undefined,
        recordTextSize: (lane, record) => {
            records.set(`${lane.platform}-${String(lane.index)}`, record);
        },
        stateDir: state,
        runStamp: 'run1',
        repoRoot: state,
        lockDir: path.join(state, 'locks'),
        baseEnv: { PATH: process.env['PATH'] ?? '', KEEP: 'me', ...env },
        acquireLock: () => {
            events.push('lock');

            return Promise.resolve({
                holds: () => true,
                release: () => {
                    events.push('unlock');
                },
            });
        },
        selectFlows: () => Promise.resolve({ flows: ['a', 'b', 'c', 'd'], notes: [], owed: [], spine: [] }),
        pack: (_platform, index, count) =>
            Promise.resolve(['a', 'b', 'c', 'd'].filter((_, position) => position % count === index - 1)),
        identityCap: () => Promise.resolve(8),
        startServices: () => {
            events.push('startServices');

            return Promise.resolve(services);
        },
        createRunUsers: (platforms) => {
            events.push(`createRunUsers ${platforms.join(',')}`);

            return Promise.resolve();
        },
        removeRunUsers: (platforms) => {
            events.push(`removeRunUsers ${platforms.join(',')}`);

            return Promise.resolve();
        },
        setupLane: (lane) => {
            events.push(`setupLane ${lane.platform}-${String(lane.index)}`);
            writeFileSync(lane.fixtureEnvFile, 'E2E_X=1\n');

            return Promise.resolve();
        },
        // Every planned flow passed, so a test of something else still sees a clean run.
        checkScreens: () =>
            Promise.resolve({
                code: 0,
                results: new Map(
                    [...planned].map(([platform, flows]) => [
                        platform,
                        new Map(flows.map((flow) => [flow, 'passed'] as const)),
                    ]),
                ),
            }),
        settleStamp: () => Promise.resolve(),
        spawnLane: (lane, laneEnv) =>
            spawnRunner({ script: runner, cwd: state, env: laneEnv, log: path.join(lane.stateDir, 'runner.log') }),
        staggerMs: 50,
        treeMoved: () => Promise.resolve(undefined),
        log: (line) => events.push(`log ${line}`),
        ...overrides,
    };

    return {
        events,
        state,
        sizes,
        records,
        deps: {
            ...given,
            pack: (platform, index, count, flows) => {
                planned.set(platform, flows);

                return given.pack(platform, index, count, flows);
            },
        },
    };
}

const envOf = (lane: LaneSpec | string): Readonly<Record<string, string>> =>
    Object.fromEntries(
        readFileSync(`${typeof lane === 'string' ? lane : lane.fixtureEnvFile}.env`, 'utf8')
            .split('\n')
            .filter((line) => line.includes('='))
            .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    );

const laneFile = (state: string, index: number): string => path.join(state, 'lanes', `android-${index}`, 'fixture.env');

describe('runLaneRun — a lane run over fakes', () => {
    it('gives each lane its own shard, device, port, manifest, selector and the local contract', async () => {
        // Rewritten for A1-4 (TEST-CHANGE): the runner's answer to the two named flows is those two flows. The default fake
        // answered four, a widened answer that a named run now refuses, and the assertions below do not read the flows.
        const { state, deps } = harness({
            selectFlows: () => Promise.resolve({ flows: ['a', 'b'], notes: [], owed: [], spine: [] }),
        });

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: ['a', 'b'] })).toBe(0);

        for (const index of [1, 2]) {
            const env = envOf(laneFile(state, index));

            expect(env['MAESTRO_PLATFORM']).toBe('android');
            expect(env['MAESTRO_SHARD_INDEX']).toBe(String(index));
            expect(env['MAESTRO_SHARD_COUNT']).toBe('2');
            expect(env['COMMISE_E2E_SHARD']).toBe(String(index));
            expect(env['MAESTRO_DRIVER_PORT']).toBe(String(7000 + index));
            expect(env['MAESTRO_FIXTURE_ENV_FILE']).toBe(laneFile(state, index));
            expect(env['MAESTRO_FLOW_SELECTOR']).toBe('flow:a=true flow:b=true');
            expect(env['MAESTRO_LOCAL']).toBe('1');
            expect(env['MAESTRO_LOCK_DIR']).toBe(path.join(state, 'locks'));
            expect(env['ANDROID_SERIAL']).toBe(`emulator-${5554 + 2 * index}`);
            expect(env['E2E_SEED_STATE_DIR']).toBe(path.join(state, 'lanes', `android-${index}`));
            expect(env['E2E_POOL_NAMESPACE']).toBe('local');
            expect(env['E2E_ROLE_USERS_NAMESPACE']).toBe('shared');
            expect(env['KEEP']).toBe('me');
        }
    });

    it('tells each lane where to record the screens it shows', async () => {
        const { state, deps } = harness();

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        for (const index of [1, 2]) {
            expect(envOf(laneFile(state, index))['MAESTRO_SCREEN_RECORD']).toBe(
                path.join(state, 'lanes', `android-${index}`, 'screenRecord.tsv'),
            );
        }
    });

    it("tells each lane where to keep a failed flow's debug folder, one folder per run", async () => {
        const { state, deps } = harness();

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        for (const index of [1, 2]) {
            expect(envOf(laneFile(state, index))['MAESTRO_EVIDENCE_DIR']).toBe(
                path.join(state, 'lanes', `android-${index}`, 'failed', 'run1'),
            );
        }
    });

    it('prunes the lane failure folders of earlier runs to the newest five before the lanes start', async () => {
        const { state, deps } = harness();
        const failed = path.join(state, 'lanes', 'android-1', 'failed');

        for (const stamp of ['1', '2', '3', '4', '5', '6', '7']) {
            mkdirSync(path.join(failed, stamp), { recursive: true });
        }

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(readdirSync(failed).sort()).toEqual(['3', '4', '5', '6', '7']);
    });

    it('⛔ starts no device and no lane when a slot cannot be reset, and reports the reset as the failure', async () => {
        const { events, deps } = harness({
            startServices: () =>
                Promise.resolve({
                    resetLanes: () => Promise.reject(new Error('slot ioscoauthor01 could not be reset')),
                    stop: (lanes) => {
                        events.push(`stopServices ${lanes.map((lane) => `${lane.platform}-${lane.index}`).join(',')}`);

                        return Promise.resolve();
                    },
                }),
        });

        await expect(runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' })).rejects.toThrow(
            'slot ioscoauthor01 could not be reset',
        );
        expect(events.filter((event) => /^(setupLane|startDevice|prepareHost)/u.test(event))).toEqual([]);
        expect(events).toContain('stopServices android-1,android-2');
        expect(events).toContain('unlock');
    });

    it('runs the full suite as an empty selector', async () => {
        const { state, deps } = harness();

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(envOf(laneFile(state, 1))['MAESTRO_FLOW_SELECTOR']).toBe('');
    });

    /**
     * The run controls one thing here: when it CALLS `spawnLane`. This test pins that each call comes no earlier than
     * `staggerMs` after the one before it, on a fake clock. It used to read a timestamp each stub runner wrote after
     * its own bash start-up, which added the two children's start-up difference to the gap and failed CI (#202).
     */
    it('starts each lane no earlier than the stagger after the lane before it', async () => {
        const staggerMs = 300;
        const spawnedAt: number[] = [];
        const { deps } = harness({
            staggerMs,
            spawnLane: () => {
                spawnedAt.push(Date.now());

                return { pid: 0, exit: Promise.resolve(0), stop: () => undefined, running: () => false };
            },
        });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

        try {
            const run = runLaneRun(deps, { platforms: ['android'], requested: 3, selection: 'all' });

            // The run looks for a loss on the next macrotask, which the fake clock does not drive.
            await setImmediate();
            await vi.advanceTimersByTimeAsync(0);
            expect(spawnedAt, 'the first lane starts at once').toHaveLength(1);

            for (const lanes of [2, 3]) {
                await vi.advanceTimersByTimeAsync(staggerMs - 1);
                expect(spawnedAt, `lane ${lanes} must wait the whole stagger`).toHaveLength(lanes - 1);

                await vi.advanceTimersByTimeAsync(1);
                expect(spawnedAt, `lane ${lanes} starts once the stagger has passed`).toHaveLength(lanes);
            }

            expect(await run).toBe(0);

            const first = spawnedAt[0] ?? Number.NaN;

            for (const [lane, at] of spawnedAt.entries()) {
                expect(at - first, `lane ${lane} after lane 0`).toBeGreaterThanOrEqual(lane * staggerMs);
            }
        } finally {
            vi.useRealTimers();
        }
    });

    it('exits with the worst lane code, and still tears everything down', async () => {
        const { events, deps } = harness({}, { EXIT_2: '3' });

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' })).toBe(3);
        expect(events.filter((event) => !event.startsWith('log'))).toEqual([
            'lock',
            'startServices',
            'createRunUsers android',
            'resetLanes android-1,android-2',
            'setupLane android-1',
            'setupLane android-2',
            'prepareHost android',
            'startDevice android-1',
            'startDevice android-2',
            'stopServices android-1,android-2',
            'removeRunUsers android',
            'stopDevice android-1',
            'stopDevice android-2',
            'teardownHost android',
            'unlock',
        ]);
    });

    it('starts no device, service or lane when nothing is selected, and passes', async () => {
        const { events, state, deps } = harness({
            selectFlows: () => Promise.resolve({ flows: [], notes: ['nothing local'], owed: [], spine: [] }),
        });

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: ['x'] })).toBe(0);
        expect(events.filter((event) => !event.startsWith('log'))).toEqual(['lock', 'unlock']);
        expect(readdirSync(state)).not.toContain('lanes');
    });

    it('lowers the lane count until every lane holds a flow, before any device boots', async () => {
        const { events, deps } = harness({
            selectFlows: () => Promise.resolve({ flows: ['p', 'q', 'r'], notes: [], owed: [], spine: [] }),
            pack: (_platform, index) => Promise.resolve(index === 1 ? ['p', 'q', 'r'] : []),
        });

        await runLaneRun(deps, { platforms: ['android'], requested: 3, selection: 'all' });

        expect(events.filter((event) => event.startsWith('startDevice'))).toEqual(['startDevice android-1']);
    });

    it('is bound by the lanes whose Clerk users exist', async () => {
        const { events, deps } = harness({ identityCap: () => Promise.resolve(1) });

        await runLaneRun(deps, { platforms: ['android'], selection: 'all' });

        expect(events.filter((event) => event.startsWith('startDevice'))).toEqual(['startDevice android-1']);
    });

    it('refuses, and starts nothing, when no lane has its Clerk users', async () => {
        const { events, deps } = harness({ identityCap: () => Promise.resolve(0) });

        await expect(runLaneRun(deps, { platforms: ['android'], selection: 'all' })).rejects.toThrow(
            /poolAdmin --apply/u,
        );
        expect(events.filter((event) => !event.startsWith('log'))).toEqual(['lock', 'unlock']);
    });

    it('refuses, and starts nothing, when flows are planned but no packing gives any lane a flow', async () => {
        const settled: unknown[] = [];
        const { events, deps } = harness({
            selectFlows: () => Promise.resolve({ flows: ['p'], notes: [], owed: [], spine: [] }),
            pack: () => Promise.resolve([]),
            settleStamp: (input) => {
                settled.push(input);

                return Promise.resolve();
            },
        });

        await expect(runLaneRun(deps, { platforms: ['android'], selection: 'all' })).rejects.toThrow(
            /android.*1 flow.*no lane can hold/u,
        );
        expect(events.filter((event) => !event.startsWith('log'))).toEqual(['lock', 'unlock']);
        expect(settled).toEqual([]);
    });

    it('names a lane device through the adapter, so a class adapter that reads this still answers', async () => {
        const { events, deps } = harness();

        // A class adapter: `deviceFor` is a method that reads `this`, as `IosAdapter`'s does.
        class PrefixedAdapter {
            readonly platform = 'android' as const;
            readonly laneCost = { cpus: 1, memBytes: 1 };
            readonly maxLanes = 8;
            readonly textSize = fakeTextSize(events, 'android', new Map());
            readonly locale = makeUnusedLocaleDriver('android');
            readonly shots = fakeShots('android');
            constructor(private readonly prefix: string) {}
            hostFacts = () => Promise.resolve({ cpus: 64, load1: 0, memAvailable: 1024 });
            prepareHost = () => Promise.resolve();
            deviceFor(index: number): string {
                return `${this.prefix}-${index}`;
            }
            startDevice = (lane: { readonly device: string }) => {
                events.push(`device ${lane.device}`);

                return Promise.resolve();
            };
            laneEnv = () => ({});
            stopDevice = () => Promise.resolve();
            teardownHost = () => Promise.resolve();
            lost = () => NEVER_LOST;
        }

        await runLaneRun(
            { ...deps, adapterFor: () => new PrefixedAdapter('pad') },
            { platforms: ['android'], requested: 2, selection: 'all' },
        );

        expect(events).toContain('device pad-1');
        expect(events).toContain('device pad-2');
    });

    it('stops services, devices and the lock when a device fails to start', async () => {
        const { events, deps } = harness();

        const adapterFor = (platform: LanePlatform): DeviceAdapter => {
            const base = deps.adapterFor(platform);

            return {
                ...base,
                startDevice: (lane) =>
                    lane.index === 2 ? Promise.reject(new Error('boot failed')) : base.startDevice(lane),
            };
        };

        await expect(
            runLaneRun({ ...deps, adapterFor }, { platforms: ['android'], requested: 2, selection: 'all' }),
        ).rejects.toThrow(/boot failed/u);
        expect(events).toContain('stopServices android-1,android-2');
        expect(events).toContain('stopDevice android-1');
        expect(events.at(-1)).toBe('unlock');
    });

    it('runs both platforms under ONE lock and ONE set of services, resetting every lane of both serially', async () => {
        const { events, state, deps } = harness();

        expect(await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 2, selection: 'all' })).toBe(0);
        expect(events.filter((event) => event === 'lock' || event === 'startServices')).toEqual([
            'lock',
            'startServices',
        ]);
        expect(events).toContain('resetLanes android-1,android-2,ios-1,ios-2');
        expect(events).toContain('stopServices android-1,android-2,ios-1,ios-2');
        expect(envOf(path.join(state, 'lanes', 'ios-2', 'fixture.env'))['MAESTRO_PLATFORM']).toBe('ios');
        expect(events.at(-1)).toBe('unlock');
    });

    it('starts no later lane when the operator stops the run during the stagger wait, and exits 130', async () => {
        const staggerMs = 300;
        const spawned: string[] = [];
        let aborted = false;
        const { deps } = harness({
            staggerMs,
            aborted: () => aborted,
            spawnLane: (lane) => {
                spawned.push(lane.device);

                return { pid: 0, exit: Promise.resolve(0), stop: () => undefined, running: () => false };
            },
        });
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });

        try {
            const run = runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

            // The run looks for a loss on the next macrotask, which the fake clock does not drive.
            await setImmediate();
            await vi.advanceTimersByTimeAsync(staggerMs / 2);
            expect(spawned, 'the first lane started and the second is waiting').toHaveLength(1);

            aborted = true;
            await vi.advanceTimersByTimeAsync(staggerMs);

            expect(await run).toBe(130);
            expect(spawned, 'the second lane never starts').toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it('stops at the next phase when aborted, cleans up and exits 130', async () => {
        let setups = 0;
        const { events, deps } = harness();
        const aborting: LaneRunDeps = {
            ...deps,
            setupLane: async (lane, env) => {
                setups += 1;
                await deps.setupLane(lane, env);
            },
            aborted: () => setups >= 1,
        };

        expect(await runLaneRun(aborting, { platforms: ['android'], requested: 2, selection: 'all' })).toBe(130);
        expect(events.some((event) => event.startsWith('startDevice'))).toBe(false);
        expect(events).toContain('stopServices android-1,android-2');
        expect(events).toContain('removeRunUsers android');
        expect(events.at(-1)).toBe('unlock');
    });

    /**
     * Owner direction 2026-11-07: boot the emulators in parallel. Each device boots on its own console port and serial, so
     * a lane does not wait for the one before it; the platforms were already parallel.
     */
    it("boots a platform's devices at once, not one after another", async () => {
        const { events, deps } = harness();
        const adapterFor = (platform: LanePlatform): DeviceAdapter => ({
            ...deps.adapterFor(platform),
            startDevice: async (lane) => {
                events.push(`startDevice ${lane.platform}-${lane.index}`);
                await new Promise((resolve) => setTimeout(resolve, 100));
                events.push(`booted ${lane.platform}-${lane.index}`);
            },
        });

        await runLaneRun({ ...deps, adapterFor }, { platforms: ['android'], requested: 3, selection: 'all' });

        expect(events.filter((event) => /^(startDevice|booted) /u.test(event))).toEqual([
            'startDevice android-1',
            'startDevice android-2',
            'startDevice android-3',
            'booted android-1',
            'booted android-2',
            'booted android-3',
        ]);
    });

    it('waits for every boot to settle before it stops the devices when one fails, and stops all of them', async () => {
        const { events, deps } = harness();
        const adapterFor = (platform: LanePlatform): DeviceAdapter => ({
            ...deps.adapterFor(platform),
            startDevice: async (lane) => {
                events.push(`startDevice ${lane.platform}-${lane.index}`);

                if (lane.index === 1) {
                    throw new Error('boot failed');
                }

                await new Promise((resolve) => setTimeout(resolve, 100));
                events.push(`booted ${lane.platform}-${lane.index}`);
            },
        });

        await expect(
            runLaneRun({ ...deps, adapterFor }, { platforms: ['android'], requested: 2, selection: 'all' }),
        ).rejects.toThrow(/boot failed/u);
        expect(events.indexOf('booted android-2')).toBeLessThan(events.indexOf('stopDevice android-1'));
        expect(events).toContain('stopDevice android-2');
        expect(events.at(-1)).toBe('unlock');
    });
});

describe('runLaneRun — what a lane’s earlier run left behind', () => {
    it.each([
        ['android', 'phaseRecord.tsv'],
        ['android', 'screenRecord.tsv'],
        ['ios', 'phaseRecord.tsv'],
        ['ios', 'screenRecord.tsv'],
    ] as const)(
        'removes the %s lane’s %s before setup, so a lane that never starts cannot give an earlier run’s answer',
        async (platform, name) => {
            // mutant: the file left to the runner to empty, which a lane that fails in setup never reaches
            const { state, deps } = harness({ setupLane: () => Promise.reject(new Error('setup broke')) });
            const file = path.join(state, 'lanes', `${platform}-1`, name);

            mkdirSync(path.dirname(file), { recursive: true });
            writeFileSync(file, 'result\ta\tpassed\n');

            await runLaneRun(deps, { platforms: [platform], requested: 1, selection: 'all' }).catch(() => undefined);

            expect(existsSync(file)).toBe(false);
        },
    );

    it('records a flow as failed when the runner exits without writing, whatever an earlier run passed', async () => {
        const { ends, record } = ledgerEnds();
        const { state, deps } = harness({
            record,
            spawnLane: () => exited(1),
            checkScreens: (lanes) => {
                const rows = lanes.flatMap((lane) => {
                    const file = path.join(lane.stateDir, 'screenRecord.tsv');

                    return existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
                });
                const passed = rows.filter((row) => row.startsWith('result\t')).map((row) => row.split('\t')[1] ?? '');

                return Promise.resolve({
                    code: 0,
                    results: new Map([['android', new Map(passed.map((flow) => [flow, 'passed'] as const))]]),
                });
            },
        });

        mkdirSync(path.join(state, 'lanes', 'android-1'), { recursive: true });
        writeFileSync(path.join(state, 'lanes', 'android-1', 'screenRecord.tsv'), 'result\ta\tpassed\n');

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(ends[0]?.endings).toContainEqual({ platform: 'android', flow: 'a', outcome: 'failed' });
    });
});

/** What `record.end` was given: the endings, and the platforms whose run proved its head. */
function ledgerEnds() {
    const ends: { endings: Parameters<RunLedgerPort['end']>[0]; proved: string[] }[] = [];
    const record: RunLedgerPort = {
        start: () => undefined,
        end: (endings, proved) => {
            ends.push({ endings, proved: [...proved].sort((a, b) => a.localeCompare(b)) });
        },
    };

    return { ends, record };
}

/** A lane whose runner has already exited with `code`. */
const exited = (code: number): LaneChild => ({
    pid: 0,
    exit: Promise.resolve(code),
    running: () => false,
    stop: () => undefined,
});

describe('runLaneRun — a platform’s run ends in the ledger only when it proved its head (A1-27)', () => {
    const android = { platforms: ['android'], requested: 1, selection: 'all' } as const;
    const outcomesOf = (ends: ReturnType<typeof ledgerEnds>['ends']) => [
        ...new Set(ends[0]?.endings.map((ending) => ending.outcome)),
    ];

    it('proves a run whose lanes, screen check, sizes and tree all held', async () => {
        const { ends, record } = ledgerEnds();
        const { deps } = harness({ record });

        await runLaneRun(deps, android);

        expect(ends).toHaveLength(1);
        expect(ends[0]?.proved).toEqual(['android']);
        expect(outcomesOf(ends)).toEqual(['passed']);
    });

    it.each<[string, Partial<LaneRunDeps>, string]>([
        ['a lane exited 1', { spawnLane: () => exited(1) }, 'lane android-1 did not exit 0'],
        [
            'the screen check failed',
            { checkScreens: () => Promise.resolve({ code: 1, results: new Map() }) },
            'the screen check failed',
        ],
        ['HEAD moved while the run ran', { treeMoved: () => Promise.resolve('HEAD moved') }, 'HEAD moved'],
    ])('proves nothing when %s, and says why', async (_name, over, cause) => {
        const { ends, record } = ledgerEnds();
        const { events, deps } = harness({ record, ...over });

        await runLaneRun(deps, android);

        expect(ends.map((end) => end.proved)).toEqual([[]]);
        expect(events).toContain(`log android: not evidence: ${cause}`);
    });

    it('names every cause, in one line', async () => {
        const { events, deps } = harness({
            record: ledgerEnds().record,
            spawnLane: () => exited(1),
            treeMoved: () => Promise.resolve('HEAD moved'),
        });

        await runLaneRun(deps, android);

        expect(events).toContain('log android: not evidence: lane android-1 did not exit 0; HEAD moved');
    });

    it('says when the ledger cannot be written, and the run still ends', async () => {
        const { events, deps } = harness({
            record: {
                start: () => undefined,
                end: () => {
                    throw new Error('disk full');
                },
            },
        });

        await expect(runLaneRun(deps, android)).resolves.toBe(0);
        expect(events).toContain('log the run ledger was not written: disk full');
    });

    it('says nothing about a ledger to a run that keeps none', async () => {
        const { events, deps } = harness();

        await runLaneRun(deps, android);

        expect(events.filter((event) => event.includes('ledger'))).toEqual([]);
    });

    it('proves nothing when a text size was not held to the end', async () => {
        const { ends, record } = ledgerEnds();
        const harnessed = harness({
            record,
            spawnLane: () => {
                harnessed.sizes.set('emulator-5556', '2.0');

                return exited(0);
            },
        });

        await runLaneRun(harnessed.deps, android);

        expect(ends.map((end) => end.proved)).toEqual([[]]);
        expect(harnessed.events).toContain('log android: not evidence: a text size or locale did not hold');
    });

    it('proves the platform whose lanes exited 0 when only the other’s failed', async () => {
        const { ends, record } = ledgerEnds();
        const { deps } = harness({ record, spawnLane: (lane) => exited(lane.platform === 'android' ? 1 : 0) });

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all' });

        expect(ends.map((end) => end.proved)).toEqual([['ios']]);
    });

    it('records every flow failed, and proves nothing, when the run throws after a lane started', async () => {
        const { ends, record } = ledgerEnds();
        const { deps } = harness({ record, checkScreens: () => Promise.reject(new Error('record broke')) });

        await expect(runLaneRun(deps, android)).rejects.toThrow(/record broke/u);
        expect(ends.map((end) => end.proved)).toEqual([[]]);
        expect(outcomesOf(ends)).toEqual(['failed']);
    });

    it('records every flow skipped, and proves nothing, when the run is stopped under its lanes', async () => {
        const { ends, record } = ledgerEnds();
        let stopped = false;
        const { deps } = harness({
            record,
            aborted: () => stopped,
            spawnLane: () => {
                stopped = true;

                return exited(0);
            },
        });

        await runLaneRun(deps, android);

        expect(ends.map((end) => end.proved)).toEqual([[]]);
        expect(outcomesOf(ends)).toEqual(['skipped']);
    });

    it('records every flow skipped, and proves nothing, when setup throws before any lane', async () => {
        const { ends, record } = ledgerEnds();
        const { deps } = harness({ record, setupLane: () => Promise.reject(new Error('setup broke')) });

        await expect(runLaneRun(deps, android)).rejects.toThrow(/setup broke/u);
        expect(ends.map((end) => end.proved)).toEqual([[]]);
        expect(outcomesOf(ends)).toEqual(['skipped']);
    });
});

describe('runLaneRun — what the ledger is told', () => {
    it('gives each platform the state folders of its own lanes, and no other platform’s', async () => {
        // mutant: every lane passed to every platform, so an iOS flow could read Android's failed step
        const started: Parameters<RunLedgerPort['start']>[0][] = [];
        const { state, deps } = harness({
            record: {
                start: (plans) => {
                    started.push(plans);
                },
                end: () => undefined,
            },
        });
        const laneDir = (name: string): string => path.join(state, 'lanes', name);

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 2, selection: 'all' });

        expect(started.flat().map((plan) => [plan.platform, plan.laneDirs])).toEqual([
            ['android', [laneDir('android-1'), laneDir('android-2')]],
            ['ios', [laneDir('ios-1'), laneDir('ios-2')]],
        ]);
    });
});

/**
 * Owner ruling 2026-11-07: a local erasure subject exists only during a run, and the run deletes the id it recorded. The run
 * makes its users once the services are up and before any lane leases them, and removes them after the services stop and
 * before the devices go, whatever failed.
 */
describe('runLaneRun — the run users', () => {
    it('makes them for every platform with lanes, once, and removes them for the same platforms', async () => {
        const { events, deps } = harness();

        expect(await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all' })).toBe(0);
        expect(events.filter((event) => /RunUsers/u.test(event))).toEqual([
            'createRunUsers android,ios',
            'removeRunUsers android,ios',
        ]);
    });

    it('makes none, and removes none, when nothing runs', async () => {
        const { events, deps } = harness({
            selectFlows: () => Promise.resolve({ flows: [], notes: [], owed: [], spine: [] }),
        });

        await runLaneRun(deps, { platforms: ['android'], selection: 'all' });

        expect(events.filter((event) => /RunUsers/u.test(event))).toEqual([]);
    });

    it('still removes them, stops the services and releases the lock when making them fails', async () => {
        const { events, deps } = harness();
        const failing: LaneRunDeps = {
            ...deps,
            createRunUsers: () => Promise.reject(new Error('subject already stands')),
        };

        await expect(runLaneRun(failing, { platforms: ['android'], requested: 2, selection: 'all' })).rejects.toThrow(
            /subject already stands/u,
        );
        expect(events.some((event) => event.startsWith('setupLane'))).toBe(false);
        expect(events.filter((event) => !event.startsWith('log')).slice(-3)).toEqual([
            'stopServices android-1,android-2',
            'removeRunUsers android',
            'unlock',
        ]);
    });

    it('still stops the devices and releases the lock when removing them fails, and reports it', async () => {
        const { events, deps } = harness();
        const failing: LaneRunDeps = {
            ...deps,
            removeRunUsers: () => Promise.reject(new Error('clerk down')),
        };

        await expect(runLaneRun(failing, { platforms: ['android'], requested: 2, selection: 'all' })).rejects.toThrow(
            /clerk down/u,
        );
        expect(events).toContain('stopDevice android-1');
        expect(events).toContain('stopDevice android-2');
        expect(events).toContain('teardownHost android');
        expect(events.at(-1)).toBe('unlock');
    });
});

describe('runLaneRun — the screen check folds into the exit code', () => {
    it('hands the check every lane, after the lanes exit', async () => {
        const seen: string[][] = [];
        const { deps } = harness({
            checkScreens: (lanes) => {
                seen.push(lanes.map((lane) => `${lane.platform}-${lane.index}`));

                return Promise.resolve({ code: 0, results: new Map() });
            },
        });

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        expect(seen).toEqual([['android-1', 'android-2']]);
    });

    it('fails a run whose lanes all passed when the check fails', async () => {
        const { deps } = harness({ checkScreens: () => Promise.resolve({ code: 1, results: new Map() }) });

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' })).toBe(1);
    });

    it('keeps the worst lane code when it is worse than the check', async () => {
        const { deps } = harness(
            { checkScreens: () => Promise.resolve({ code: 1, results: new Map() }) },
            { EXIT_2: '3' },
        );

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' })).toBe(3);
    });

    it('still tears everything down when the check throws, and reports the throw', async () => {
        const { events, deps } = harness({
            checkScreens: () => Promise.reject(new Error('damaged record')),
        });

        await expect(runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).rejects.toThrow(
            'damaged record',
        );
        expect(events).toContain('stopDevice android-1');
        expect(events).toContain('unlock');
    });

    it('does not run the check for a run the operator stopped', async () => {
        let calls = 0;
        let stopped = false;
        const { deps } = harness({
            aborted: () => stopped,
            checkScreens: () => {
                calls += 1;

                return Promise.resolve({ code: 1, results: new Map() });
            },
            spawnLane: (lane, env) => {
                stopped = true;

                return spawnRunner({ script: '/bin/true', cwd: '/', env, log: path.join(lane.stateDir, 'runner.log') });
            },
        });

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).toBe(130);
        expect(calls).toBe(0);
    });
});

describe('runLaneRun — a selection per platform', () => {
    const selectorOf = (state: string, platform: string): string =>
        envOf(path.join(state, 'lanes', `${platform}-1`, 'fixture.env'))['MAESTRO_FLOW_SELECTOR'] ?? 'missing';

    it('gives each platform its own flows', async () => {
        const { state, deps } = harness();

        await runLaneRun(deps, {
            platforms: ['android', 'ios'],
            requested: 1,
            selection: { android: ['a'], ios: 'all' },
        });

        expect(selectorOf(state, 'android')).toBe('flow:a=true');
        expect(selectorOf(state, 'ios')).toBe('');
    });

    it('starts nothing on a platform whose selection is empty, and does not read an empty list as every flow', async () => {
        const { events, state, deps } = harness();

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: { android: [], ios: ['b'] } });

        expect(events).not.toContain('startDevice android-1');
        expect(events).toContain('startDevice ios-1');
        expect(selectorOf(state, 'ios')).toBe('flow:b=true');
    });
});

describe('runLaneRun — the green stamp settles after the check', () => {
    const results = new Map([
        [
            'android',
            new Map([
                ['a', 'passed'],
                ['b', 'failed'],
            ] as const),
        ],
    ]);

    it('hands each planned platform its flows, what the sandbox-only drop owes, the results and the check verdict', async () => {
        const settled: unknown[] = [];
        const { deps } = harness({
            selectFlows: () => Promise.resolve({ flows: ['a', 'b'], notes: [], owed: ['spine'], spine: [] }),
            pack: () => Promise.resolve(['a', 'b']),
            checkScreens: () => Promise.resolve({ code: 1, results }),
            settleStamp: (input) => {
                settled.push(input);

                return Promise.resolve();
            },
        });

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(settled).toEqual([
            {
                platform: 'android',
                flows: ['a', 'b'],
                owed: ['spine'],
                results: results.get('android'),
                recorderClean: false,
            },
        ]);
    });

    it('settles a platform that had nothing to run, with no flows: an empty selection is a pass of nothing', async () => {
        const settled: { platform: string; flows: readonly string[] }[] = [];
        const { deps } = harness({
            selectFlows: () => Promise.resolve({ flows: [], notes: [], owed: ['spine'], spine: [] }),
            settleStamp: (input) => {
                settled.push(input);

                return Promise.resolve();
            },
        });

        await runLaneRun(deps, { platforms: ['android'], selection: 'all' });

        expect(settled).toMatchObject([{ platform: 'android', flows: [], recorderClean: true }]);
    });

    it('settles nothing for a run the operator stopped', async () => {
        let calls = 0;
        const { deps } = harness({
            aborted: () => true,
            settleStamp: () => {
                calls += 1;

                return Promise.resolve();
            },
        });

        await runLaneRun(deps, { platforms: ['android'], selection: 'all' });

        expect(calls).toBe(0);
    });
});

describe('runLaneRun — a lost tunnel', () => {
    it('stops the lanes, still tears the host down, and fails with the loss when a tunnel is lost', async () => {
        let loseTunnel!: (error: Error) => void;
        const lost = new Promise<Error>((resolve) => {
            loseTunnel = resolve;
        });
        const { events, deps } = harness();
        const run = runLaneRun(
            {
                ...deps,
                adapterFor: (platform) => fakeAdapter(events, platform, lost),
                // A lane that runs until it is stopped, as a real flow run does.
                spawnLane: (lane) => {
                    return fakeLaneChild({
                        onStart: () => {
                            setTimeout(() => {
                                loseTunnel(new Error('the tunnel ssh exited with code 255 during the run'));
                            }, 20);
                        },
                        onStop: (_signal, finish) => {
                            events.push(`stopLane ${lane.platform}-${lane.index}`);
                            finish(143);
                        },
                    });
                },
            },
            { platforms: ['android'], requested: 1, selection: 'all' },
        );

        await expect(run).rejects.toThrow('the tunnel ssh exited with code 255 during the run');
        expect(events).toContain('stopLane android-1');
        expect(events).toContain('stopDevice android-1');
        expect(events).toContain('teardownHost android');
        expect(events).toContain('unlock');
    });
    it('waits for the stopped lanes to exit before it stops the device', async () => {
        let loseTunnel!: (error: Error) => void;
        const lost = new Promise<Error>((resolve) => {
            loseTunnel = resolve;
        });
        const { events, deps } = harness();
        const run = runLaneRun(
            {
                ...deps,
                adapterFor: (platform) => fakeAdapter(events, platform, lost),
                spawnLane: () => {
                    return fakeLaneChild({
                        onStart: () => {
                            setTimeout(() => {
                                loseTunnel(new Error('the tunnel ssh exited with code 255 during the run'));
                            }, 20);
                        },
                        // A real runner takes time to die: it exits after the stop, not with it.
                        onStop: (_signal, finish) => {
                            setTimeout(() => {
                                events.push('laneExited');
                                finish(143);
                            }, 30);
                        },
                    });
                },
            },
            { platforms: ['android'], requested: 1, selection: 'all' },
        );

        await expect(run).rejects.toThrow('the tunnel ssh exited with code 255 during the run');
        expect(events).toContain('laneExited');
        expect(events.indexOf('laneExited')).toBeLessThan(events.indexOf('stopDevice android-1'));
    });

    it('still stops the run when the tunnel was lost before the lanes began, and starts no lane', async () => {
        const { events, deps } = harness();
        const lost = Promise.resolve(new Error('the tunnel ssh exited with code 255 during the run'));
        const run = runLaneRun(
            {
                ...deps,
                adapterFor: (platform) => fakeAdapter(events, platform, lost),
                spawnLane: (lane) => {
                    events.push(`spawnLane ${lane.platform}-${lane.index}`);

                    return { pid: 0, exit: Promise.resolve(0), stop: () => undefined, running: () => false };
                },
            },
            { platforms: ['android'], requested: 1, selection: 'all' },
        );

        await expect(run).rejects.toThrow('during the run');
        expect(events).not.toContain('spawnLane android-1');
        expect(events).toContain('teardownHost android');
    });

    describe('a loss that already happened, however the adapter hands it on', () => {
        const LOSS = new Error('the tunnel ssh exited with code 255 during the run');
        const settled = Promise.resolve(LOSS);
        const handOns: readonly [string, () => Promise<Error>][] = [
            [
                'three `.then` wrappers',
                () =>
                    settled
                        .then((e) => e)
                        .then((e) => e)
                        .then((e) => e),
            ],
            ['an `async` function', async () => settled],
        ];

        it.each(handOns)('is read through %s: the run fails with it and starts no lane', async (_name, lost) => {
            const { events, deps } = harness();
            const run = runLaneRun(
                {
                    ...deps,
                    adapterFor: (platform) => ({ ...fakeAdapter(events, platform), lost }),
                    spawnLane: (lane) => {
                        events.push(`spawnLane ${lane.platform}-${lane.index}`);

                        return { pid: 0, exit: Promise.resolve(0), stop: () => undefined, running: () => false };
                    },
                },
                { platforms: ['android'], requested: 1, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).not.toContain('spawnLane android-1');
            expect(events).toContain('teardownHost android');
        });
    });

    describe('a loss while the lanes are starting or stopping', () => {
        const LOSS = new Error('the tunnel ssh exited with code 255 during the run');

        it('acts on a loss during the stagger wait: starts no later lane and stops the one that did', async () => {
            const { events, deps } = harness({ staggerMs: 3_000 });
            const lost = new Promise<Error>((resolve) => {
                setTimeout(() => {
                    resolve(LOSS);
                }, 20);
            });
            const run = runLaneRun(
                {
                    ...deps,
                    adapterFor: (platform) => fakeAdapter(events, platform, lost),
                    spawnLane: (lane) => {
                        events.push(`spawnLane ${lane.platform}-${lane.index}`);

                        return fakeLaneChild({
                            onStop: (_signal, finish) => {
                                events.push(`stopLane ${lane.platform}-${lane.index}`);
                                finish(143);
                            },
                        });
                    },
                },
                { platforms: ['android'], requested: 2, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).toContain('spawnLane android-1');
            expect(events).not.toContain('spawnLane android-2');
            expect(events).toContain('stopLane android-1');
            expect(events).toContain('teardownHost android');
        });

        it('kills a lane that ignores the stop once the grace is over, then tears the device down', async () => {
            const { events, deps } = harness({});
            const lost = new Promise<Error>((resolve) => {
                setTimeout(() => {
                    resolve(LOSS);
                }, 20);
            });
            const run = runLaneRun(
                {
                    ...deps,
                    stopGraceMs: 30,
                    adapterFor: (platform) => fakeAdapter(events, platform, lost),
                    spawnLane: (lane) => {
                        return fakeLaneChild({
                            // SIGTERM is ignored, as a runner stuck in a child process would.
                            onStop: (signal, finish) => {
                                events.push(`stopLane ${lane.platform}-${String(lane.index)} ${signal}`);

                                if (signal === 'SIGKILL') {
                                    finish(137);
                                }
                            },
                        });
                    },
                },
                { platforms: ['android'], requested: 1, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).toContain('stopLane android-1 SIGTERM');
            expect(events.indexOf('stopLane android-1 SIGKILL')).toBeGreaterThan(
                events.indexOf('stopLane android-1 SIGTERM'),
            );
            expect(events.indexOf('stopLane android-1 SIGKILL')).toBeLessThan(events.indexOf('stopDevice android-1'));
        });

        it('kills the lane group when the runner exits but a child of it stays', async () => {
            const { events, deps } = harness({});
            const lost = new Promise<Error>((resolve) => {
                setTimeout(() => {
                    resolve(LOSS);
                }, 20);
            });
            const run = runLaneRun(
                {
                    ...deps,
                    stopGraceMs: 30,
                    adapterFor: (platform) => fakeAdapter(events, platform, lost),
                    spawnLane: (lane) => {
                        let groupAlive = true;

                        return fakeLaneChild({
                            // The runner (bash) dies on SIGTERM at once; a child in its group lives on.
                            running: () => groupAlive,
                            onStop: (signal, finish) => {
                                events.push(`stopLane ${lane.platform}-${String(lane.index)} ${signal}`);
                                finish(143);

                                if (signal === 'SIGKILL') {
                                    groupAlive = false;
                                }
                            },
                        });
                    },
                },
                { platforms: ['android'], requested: 1, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).toContain('stopLane android-1 SIGKILL');
            expect(events.indexOf('stopLane android-1 SIGKILL')).toBeLessThan(events.indexOf('stopDevice android-1'));
        });

        it('kills the lane whose group stays even when another lane is already gone, and waits for it', async () => {
            const { events, deps } = harness({ staggerMs: 0 });
            // The loss comes after the second lane started, never on a timer: on a slow machine a timer fires before
            // that lane is spawned, and the case then has no lane 2 to kill.
            let secondLaneStarted!: () => void;
            const lost = new Promise<Error>((resolve) => {
                secondLaneStarted = () => {
                    setTimeout(() => {
                        resolve(LOSS);
                    }, 20);
                };
            });
            const run = runLaneRun(
                {
                    ...deps,
                    stopGraceMs: 30,
                    adapterFor: (platform) => fakeAdapter(events, platform, lost),
                    spawnLane: (lane) => {
                        let groupAlive = lane.index === 2;

                        if (lane.index === 2) {
                            secondLaneStarted();
                        }

                        return fakeLaneChild({
                            running: () => groupAlive,
                            onStop: (signal, finish) => {
                                events.push(`stopLane ${String(lane.index)} ${signal}`);
                                finish(143);

                                if (signal === 'SIGKILL' && groupAlive) {
                                    // The group takes a moment to go after the kill, as a real one does.
                                    setTimeout(() => {
                                        groupAlive = false;
                                        events.push(`laneGone ${lane.index}`);
                                    }, 40);
                                }
                            },
                        });
                    },
                },
                { platforms: ['android'], requested: 2, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).toContain('stopLane 2 SIGKILL');
            expect(events.indexOf('laneGone 2')).toBeGreaterThan(-1);
            expect(events.indexOf('laneGone 2')).toBeLessThan(events.indexOf('stopDevice android-2'));
        });

        it('stops waiting for a lane that survives SIGKILL, says so, and still tears the device down', async () => {
            const { events, deps } = harness({});
            const lost = new Promise<Error>((resolve) => {
                setTimeout(() => {
                    resolve(LOSS);
                }, 20);
            });
            const run = runLaneRun(
                {
                    ...deps,
                    stopGraceMs: 20,
                    stopKillWaitMs: 40,
                    adapterFor: (platform) => fakeAdapter(events, platform, lost),
                    // A process in uninterruptible sleep: no signal ends it.
                    spawnLane: (lane) =>
                        fakeLaneChild({
                            running: () => true,
                            onStop: (signal) => {
                                events.push(`stopLane ${lane.platform}-${String(lane.index)} ${signal}`);
                            },
                        }),
                },
                { platforms: ['android'], requested: 1, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).toContain('stopLane android-1 SIGKILL');
            expect(events.some((event) => event.startsWith('log ') && event.includes('after SIGKILL'))).toBe(true);
            expect(events).toContain('stopDevice android-1');
        });

        it('does not kill a lane that exits within the grace', async () => {
            const { events, deps } = harness({});
            const lost = new Promise<Error>((resolve) => {
                setTimeout(() => {
                    resolve(LOSS);
                }, 20);
            });
            const run = runLaneRun(
                {
                    ...deps,
                    stopGraceMs: 500,
                    adapterFor: (platform) => fakeAdapter(events, platform, lost),
                    spawnLane: () => {
                        return fakeLaneChild({
                            onStop: (signal, finish) => {
                                events.push(`stop ${signal}`);
                                setTimeout(() => {
                                    finish(143);
                                }, 5);
                            },
                        });
                    },
                },
                { platforms: ['android'], requested: 1, selection: 'all' },
            );

            await expect(run).rejects.toThrow('during the run');
            expect(events).toContain('stop SIGTERM');
            expect(events).not.toContain('stop SIGKILL');
        });
    });
});

describe('runLaneRun: one-off flows', () => {
    const oneOffs = ['oneOff/run1/shots', 'oneOff/run1/more'];

    /** The `stageOneOffs` dependency: answers `ids`, and records `stage` and `unstage` in `events`. */
    const staged = (events: string[] = [], ids: readonly string[] = oneOffs) => ({
        stageOneOffs: () => {
            events.push('stage');

            return {
                ids,
                remove: () => {
                    events.push('unstage');
                },
            };
        },
    });

    it('runs only the staged ids: the selector is never asked, and each lane is packed over them', async () => {
        const selectFlows = vi.fn(() => Promise.resolve({ flows: ['committed'], notes: [], owed: [], spine: [] }));
        const pack = vi.fn((_platform: string, index: number, count: number, flows: readonly string[]) =>
            Promise.resolve(flows.filter((_, position) => position % count === index - 1)),
        );
        const { deps } = harness({ selectFlows, pack, ...staged() });

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        expect(selectFlows).not.toHaveBeenCalled();
        expect(pack).toHaveBeenCalledWith('android', 1, 2, oneOffs);
    });

    it('hands each lane the ids in MAESTRO_ONE_OFF_FLOWS and no selector pairs', async () => {
        const { state, deps } = harness(staged());

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        for (const index of [1, 2]) {
            const env = envOf(laneFile(state, index));

            expect(env['MAESTRO_ONE_OFF_FLOWS']).toBe(oneOffs.join(' '));
            expect(env['MAESTRO_FLOW_SELECTOR']).toBe('');
        }
    });

    it('gives a run with no one-off no MAESTRO_ONE_OFF_FLOWS at all', async () => {
        const { state, deps } = harness();

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        expect(envOf(laneFile(state, 1))).not.toHaveProperty('MAESTRO_ONE_OFF_FLOWS');
    });

    it('never moves the green stamp: a one-off is not part of the committed suite', async () => {
        const settleStamp = vi.fn(() => Promise.resolve());
        const { deps } = harness({ settleStamp, ...staged() });

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        expect(settleStamp).not.toHaveBeenCalled();
    });
    describe('staging', () => {
        it('stages under the lock, before the host is prepared, and runs the staged ids', async () => {
            const made = harness();
            const { events } = made;
            const deps: LaneRunDeps = { ...made.deps, ...staged(events) };

            await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

            const order = events.filter((event) => /^(lock|stage|prepareHost|unstage|unlock)/u.test(event));

            expect(order).toEqual(['lock', 'stage', 'prepareHost android', 'unstage', 'unlock']);
        });

        it('removes the staged flows when the run fails, and when it is stopped', async () => {
            const failing = harness();
            const failDeps: LaneRunDeps = {
                ...failing.deps,
                ...staged(failing.events),
                startServices: () => Promise.reject(new Error('services failed')),
            };

            await expect(runLaneRun(failDeps, { platforms: ['android'], selection: 'all' })).rejects.toThrow(
                'services failed',
            );
            expect(failing.events).toContain('unstage');

            const stopped = harness();
            const stopDeps: LaneRunDeps = { ...stopped.deps, ...staged(stopped.events), aborted: () => true };

            await runLaneRun(stopDeps, { platforms: ['android'], selection: 'all' });

            expect(stopped.events).toContain('unstage');
        });

        it('starts nothing, and releases the lock, when a one-off is refused', async () => {
            const made = harness();
            const deps: LaneRunDeps = {
                ...made.deps,
                stageOneOffs: () => {
                    throw new Error('a.yaml: ../../nope.yaml: not found');
                },
            };

            await expect(runLaneRun(deps, { platforms: ['android'], selection: 'all' })).rejects.toThrow('nope.yaml');
            expect(made.events.filter((event) => /^(startServices|createRunUsers|prepareHost)/u.test(event))).toEqual(
                [],
            );
            expect(made.events).toContain('unlock');
        });
    });
});

describe('runLaneRun: the preflight of each adapter', () => {
    it('checks every planned platform before it starts a service, makes a user or boots a device', async () => {
        const made = harness();
        const { events } = made;
        const deps: LaneRunDeps = {
            ...made.deps,
            adapterFor: (platform) => withPreflight(events, fakeAdapter(events, platform)),
        };

        await runLaneRun(deps, { platforms: ['android', 'ios'], selection: { android: 'all', ios: 'all' } });

        const preflights = events.flatMap((event, at) => (event.startsWith('preflight ') ? [at] : []));
        const firstWork = events.findIndex((event) =>
            /^(startServices|createRunUsers|prepareHost|startDevice)/u.test(event),
        );

        expect(events.filter((event) => event.startsWith('preflight '))).toEqual([
            'preflight android',
            'preflight ios',
        ]);
        expect(Math.max(...preflights)).toBeLessThan(firstWork);
    });

    it('refuses the run when a preflight fails: no service, no user, no device, and the lock is released', async () => {
        const made = harness();
        const { events } = made;
        const deps: LaneRunDeps = {
            ...made.deps,
            adapterFor: (platform) =>
                withPreflight(
                    events,
                    fakeAdapter(events, platform),
                    platform === 'ios' ? new Error('no iOS app for key abc') : undefined,
                ),
        };

        await expect(
            runLaneRun(deps, { platforms: ['android', 'ios'], selection: { android: 'all', ios: 'all' } }),
        ).rejects.toThrow('no iOS app for key abc');

        expect(
            events.filter((event) => /^(startServices|createRunUsers|prepareHost|startDevice|setupLane)/u.test(event)),
        ).toEqual([]);
        expect(events).toContain('unlock');
    });

    it('does not preflight the platform that plans no lane, so the other platform still runs', async () => {
        const made = harness();
        const { events } = made;
        const deps: LaneRunDeps = {
            ...made.deps,
            adapterFor: (platform) =>
                withPreflight(
                    events,
                    fakeAdapter(events, platform),
                    platform === 'ios' ? new Error('no iOS app for key abc') : undefined,
                ),
            selectFlows: (platform) =>
                Promise.resolve({ flows: platform === 'ios' ? [] : ['a', 'b'], notes: [], owed: [], spine: [] }),
        };

        const code = await runLaneRun(deps, {
            platforms: ['android', 'ios'],
            selection: { android: 'all', ios: 'all' },
        });

        expect(code).toBe(0);
        expect(events.filter((event) => event.startsWith('preflight '))).toEqual(['preflight android']);
        expect(events.some((event) => event.startsWith('startDevice android'))).toBe(true);
    });

    it('stops the run before any lane, and tears the host down, when the port probe refuses', async () => {
        const made = harness();
        const { events } = made;
        const spawned = vi.fn<LaneRunDeps['spawnLane']>((lane, env) => made.deps.spawnLane(lane, env));
        const deps: LaneRunDeps = {
            ...made.deps,
            spawnLane: spawned,
            adapterFor: (platform) => ({
                ...fakeAdapter(events, platform),
                prepareHost: () => Promise.reject(new Error('the Mac port 13000 answered 000 on /health')),
            }),
        };

        await expect(
            runLaneRun(deps, { platforms: ['android'], selection: { android: 'all', ios: 'all' } }),
        ).rejects.toThrow('the Mac port 13000 answered 000 on /health');

        expect(spawned).not.toHaveBeenCalled();
        expect(events).toContain('teardownHost android');
    });
});

describe('runLaneRun: a flow passes only on a recorded pass, and the door says so for each flow', () => {
    const fourFlows = {
        selectFlows: () => Promise.resolve({ flows: ['a', 'b', 'c', 'd'], notes: [], owed: [], spine: [] }),
        pack: () => Promise.resolve(['a', 'b', 'c', 'd']),
    };

    const withResults = (android: ReadonlyMap<string, 'passed' | 'failed' | 'skipped'>): Partial<LaneRunDeps> => ({
        ...fourFlows,
        checkScreens: () => Promise.resolve({ code: 0, results: new Map([['android', android]]) }),
    });

    const everyFlowPassed = new Map([
        ['a', 'passed'],
        ['b', 'passed'],
        ['c', 'passed'],
        ['d', 'passed'],
    ] as const);

    const resultLines = (events: readonly string[]): string[] =>
        events.filter((event) => /^log (android|ios) \S+: /u.test(event)).map((event) => event.slice('log '.length));

    it('prints one line per planned flow, once, with its platform and a fixed status word', async () => {
        const mixed = new Map([
            ['a', 'passed'],
            ['b', 'failed'],
            ['c', 'skipped'],
        ] as const);
        const { deps, events } = harness(withResults(mixed));

        await runLaneRun(deps, { platforms: ['android'], requested: 2, selection: 'all' });

        expect(resultLines(events)).toEqual([
            'android a: passed',
            'android b: FAILED',
            'android c: skipped',
            'android d: NO RESULT',
        ]);
    });

    it('prints each platform of a two-platform run under its own name', async () => {
        const { deps, events } = harness({
            ...fourFlows,
            checkScreens: () =>
                Promise.resolve({
                    code: 0,
                    results: new Map([
                        ['android', everyFlowPassed],
                        ['ios', new Map()],
                    ]),
                }),
        });

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all' });

        expect(resultLines(events)).toEqual([
            'android a: passed',
            'android b: passed',
            'android c: passed',
            'android d: passed',
            'ios a: NO RESULT',
            'ios b: NO RESULT',
            'ios c: NO RESULT',
            'ios d: NO RESULT',
        ]);
    });

    it('exits 0 when every planned flow recorded a pass', async () => {
        const { deps } = harness(withResults(everyFlowPassed));

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).toBe(0);
    });

    it.each([
        ['a silent recorder', new Map<string, 'passed' | 'failed' | 'skipped'>()],
        ['one failed flow', new Map([...everyFlowPassed, ['c', 'failed' as const]])],
        ['one skipped flow', new Map([...everyFlowPassed, ['c', 'skipped' as const]])],
        ['one flow with no record', new Map([...everyFlowPassed].filter(([flow]) => flow !== 'd'))],
    ])('exits non-zero on %s even though every lane exited 0', async (_name, android) => {
        const { deps } = harness(withResults(android));

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).not.toBe(0);
    });

    it('says a one-off that did not pass has screenshots that are not evidence, and exits non-zero', async () => {
        const ids = ['oneOff/run1/shots'];
        const { deps, events } = harness({
            stageOneOffs: () => ({ ids, remove: () => undefined }),
            checkScreens: () => Promise.resolve({ code: 0, results: new Map([['android', new Map()]]) }),
        });

        const code = await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(resultLines(events)).toEqual(['android oneOff/run1/shots: NO RESULT, screenshots not evidence']);
        expect(code).not.toBe(0);
    });
});

describe('runLaneRun: the rerun limit', () => {
    const noLanes = [
        'startServices',
        'createRunUsers',
        'resetLanes',
        'setupLane',
        'prepareHost',
        'startDevice',
        'stopServices',
    ];

    const started = (events: readonly string[]): string[] =>
        events.filter((event) => noLanes.some((word) => event.startsWith(word)));

    const results = (flows: Readonly<Record<string, 'passed' | 'failed' | 'skipped'>>): Partial<LaneRunDeps> => ({
        selectFlows: () => Promise.resolve({ flows: Object.keys(flows), notes: [], owed: [], spine: [] }),
        pack: () => Promise.resolve(Object.keys(flows)),
        checkScreens: () =>
            Promise.resolve({ code: 0, results: new Map([['android', new Map(Object.entries(flows))]]) }),
    });

    it('asks once, with the flows each platform will run, before any service, user or device', async () => {
        const asked = vi.fn((): readonly string[] => []);
        const { deps, events } = harness({ checkRerun: asked, recordRerun: vi.fn() });

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all' });

        expect(asked).toHaveBeenCalledTimes(1);
        expect(asked).toHaveBeenCalledWith([
            { platform: 'android', flows: ['a', 'b', 'c', 'd'] },
            { platform: 'ios', flows: ['a', 'b', 'c', 'd'] },
        ]);
        expect(events.indexOf('lock')).toBeLessThan(events.indexOf('startServices'));
    });

    it('refuses with its own exit code, starts nothing and releases the lock (mutant: it still starts)', async () => {
        const refusal = 'maestro:lanes: refused a (android) at 1a2b3c4: 2 failed runs; file a problem report';
        const record = vi.fn();
        const { deps, events } = harness({ checkRerun: () => [refusal], recordRerun: record });

        const code = await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(code).toBe(RERUN_REFUSED_EXIT);
        expect(code).not.toBe(1);
        expect(events).toContain(`log ${refusal}`);
        expect(started(events)).toEqual([]);
        expect(events.at(-1)).toBe('unlock');
        expect(record).not.toHaveBeenCalled();
    });

    it('refuses before a preflight too, because a preflight can touch the Mac', async () => {
        const { deps, events } = harness({ checkRerun: () => ['refused'], recordRerun: vi.fn() });
        const preflight = vi.fn();

        await runLaneRun(
            { ...deps, adapterFor: (platform) => ({ ...fakeAdapter(events, platform), preflight }) },
            { platforms: ['android'], requested: 1, selection: 'all' },
        );

        expect(preflight).not.toHaveBeenCalled();
    });

    it('does not ask when no platform has a flow to run, so a run of nothing is never refused', async () => {
        const asked = vi.fn((): readonly string[] => []);
        const record = vi.fn();
        const { deps } = harness({
            checkRerun: asked,
            recordRerun: record,
            selectFlows: () => Promise.resolve({ flows: [], notes: [], owed: [], spine: [] }),
        });

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).toBe(0);
        expect(asked).not.toHaveBeenCalled();
        expect(record).not.toHaveBeenCalled();
    });

    it('records a pass as not failed and any other ending as failed (mutant: a skip counts as a pass)', async () => {
        const record = vi.fn();
        const { deps } = harness({
            checkRerun: () => [],
            recordRerun: record,
            ...results({ a: 'passed', b: 'failed', c: 'skipped' }),
            // d has no recorded result at all: the lane stopped quietly.
            selectFlows: () => Promise.resolve({ flows: ['a', 'b', 'c', 'd'], notes: [], owed: [], spine: [] }),
            pack: () => Promise.resolve(['a', 'b', 'c', 'd']),
        });

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(record).toHaveBeenCalledTimes(1);
        expect(record).toHaveBeenCalledWith([
            { platform: 'android', flow: 'a', failed: false },
            { platform: 'android', flow: 'b', failed: true },
            { platform: 'android', flow: 'c', failed: true },
            { platform: 'android', flow: 'd', failed: true },
        ]);
    });

    it('records each platform’s flows under its own platform', async () => {
        const record = vi.fn();
        const { deps } = harness({
            checkRerun: () => [],
            recordRerun: record,
            checkScreens: () =>
                Promise.resolve({
                    code: 0,
                    results: new Map<string, ReadonlyMap<string, 'passed' | 'failed'>>([
                        ['android', new Map([['a', 'passed']])],
                        ['ios', new Map([['a', 'failed']])],
                    ]),
                }),
            selectFlows: () => Promise.resolve({ flows: ['a'], notes: [], owed: [], spine: [] }),
            pack: () => Promise.resolve(['a']),
        });

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all' });

        expect(record).toHaveBeenCalledWith([
            { platform: 'android', flow: 'a', failed: false },
            { platform: 'ios', flow: 'a', failed: true },
        ]);
    });

    it('records a one-off by the id it was staged under', async () => {
        const record = vi.fn();
        const ids = ['oneOff/run1/shots'];
        const { deps } = harness({
            checkRerun: () => [],
            recordRerun: record,
            stageOneOffs: () => ({ ids, remove: () => undefined }),
            checkScreens: () => Promise.resolve({ code: 0, results: new Map([['android', new Map()]]) }),
        });

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(record).toHaveBeenCalledWith([{ platform: 'android', flow: 'oneOff/run1/shots', failed: true }]);
    });

    it('counts every flow as failed when the lane was lost before a result (mutant: it counts nothing)', async () => {
        let loseTunnel!: (error: Error) => void;
        const lost = new Promise<Error>((resolve) => {
            loseTunnel = resolve;
        });
        const record = vi.fn();
        const { events, deps } = harness({ checkRerun: () => [], recordRerun: record });

        const run = runLaneRun(
            {
                ...deps,
                adapterFor: (platform) => fakeAdapter(events, platform, lost),
                spawnLane: () =>
                    fakeLaneChild({
                        onStart: () => {
                            setTimeout(() => {
                                loseTunnel(new Error('the tunnel ssh exited with code 255 during the run'));
                            }, 20);
                        },
                        onStop: (_signal, finish) => {
                            finish(143);
                        },
                    }),
            },
            { platforms: ['android'], requested: 1, selection: 'all' },
        );

        await expect(run).rejects.toThrow('the tunnel ssh exited');
        expect(record).toHaveBeenCalledWith(
            ['a', 'b', 'c', 'd'].map((flow) => ({ platform: 'android', flow, failed: true })),
        );
    });

    it('counts nothing when the run failed before any lane started (mutant: a pre-lane failure counts)', async () => {
        const record = vi.fn();
        const { deps } = harness({
            checkRerun: () => [],
            recordRerun: record,
            createRunUsers: () => Promise.reject(new Error('Clerk refused the erasure subject')),
        });

        await expect(runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).rejects.toThrow(
            'Clerk refused',
        );
        expect(record).not.toHaveBeenCalled();
    });

    it('counts nothing for a run the operator stopped, and the run ends (mutant: it is counted)', async () => {
        const record = vi.fn();
        let stopped = false;
        const { deps } = harness({
            checkRerun: () => [],
            recordRerun: record,
            aborted: () => stopped,
            spawnLane: () => {
                const child = fakeLaneChild({
                    onStop: (_signal, finish) => {
                        finish(143);
                    },
                });

                // The operator's stop: the signal handler sets the flag, then stops every lane.
                stopped = true;
                queueMicrotask(() => {
                    child.stop('SIGTERM');
                });

                return child;
            },
        });

        const code = await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(code).toBe(130);
        expect(record).not.toHaveBeenCalled();
    });

    it('counts nothing when a lane is lost after the operator stopped the run (mutant: no stop guard)', async () => {
        let loseTunnel!: (error: Error) => void;
        const lost = new Promise<Error>((resolve) => {
            loseTunnel = resolve;
        });
        const record = vi.fn();
        let stopped = false;
        const { events, deps } = harness({ checkRerun: () => [], recordRerun: record, aborted: () => stopped });

        const run = runLaneRun(
            {
                ...deps,
                adapterFor: (platform) => fakeAdapter(events, platform, lost),
                spawnLane: () => {
                    stopped = true;

                    return fakeLaneChild({
                        onStart: () => {
                            setTimeout(() => {
                                loseTunnel(new Error('the tunnel ssh exited with code 255 during the run'));
                            }, 20);
                        },
                        onStop: (_signal, finish) => {
                            finish(143);
                        },
                    });
                },
            },
            { platforms: ['android'], requested: 1, selection: 'all' },
        );

        await expect(run).rejects.toThrow('the tunnel ssh exited');
        expect(record).not.toHaveBeenCalled();
    });

    it('takes no check and no record when the door brings none (the existing runs are unchanged)', async () => {
        const { deps } = harness(results({ a: 'passed' }));

        expect(await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' })).toBe(0);
    });
});

describe('runLaneRun — the text size option (#578)', () => {
    const request = (textSize?: TextSize) =>
        ({
            platforms: ['android'],
            requested: 1,
            selection: 'all',
            ...(textSize === undefined ? {} : { textSize }),
        }) as const;

    /** The size calls, the lane start, the services stop and the unlock, in the order they happened. */
    const trail = (events: readonly string[]): string[] =>
        events
            .filter(
                (event) =>
                    event.startsWith('log textsize') ||
                    event.startsWith('log lane android-1/1') ||
                    event.startsWith('stopServices') ||
                    event === 'unlock',
            )
            .map((event) => event.replace(/ started, log .*$/u, ' started'));

    const lines = (events: readonly string[], needle: string): string[] =>
        events.filter((event) => event.startsWith('log') && event.includes(needle));

    it('reads, writes and reads the size before the lane starts, then reads end, resets and reads back before the unlock (AE1, AE6)', async () => {
        const { events, deps } = harness();

        expect(await runLaneRun(deps, request('largest'))).toBe(0);
        expect(trail(events)).toEqual([
            'log textsize read emulator-5556',
            'log textsize write emulator-5556 largest',
            'log textsize read emulator-5556',
            'log lane android-1/1: emulator-5556 started',
            'log textsize read emulator-5556',
            'log textsize write emulator-5556 default',
            'log textsize read emulator-5556',
            'stopServices android-1',
            'unlock',
        ]);
    });

    it('a run with no option writes the default and ends at the default (R1, R8)', async () => {
        const { sizes, records, deps } = harness();
        sizes.set('emulator-5556', '2.0');

        expect(await runLaneRun(deps, request())).toBe(0);
        expect(records.get('android-1')).toMatchObject({
            found: '2.0',
            requested: '1.0',
            start: '1.0',
            end: '1.0',
            afterReset: '1.0',
            resetStatus: 'ok',
        });
    });

    it('prints the run header, and a per-lane result line carrying start and end', async () => {
        const { events, deps } = harness();

        await runLaneRun(deps, request('largest'));

        expect(lines(events, 'text size: requested=largest runStamp=run1')).toHaveLength(1);
        expect(lines(events, 'lane android-1 textSize=2.0->2.0 found=unset afterReset=1.0 reset=ok')).toHaveLength(1);
    });

    it('a start that is not the asked size fails the run before any lane starts, and still resets (R7)', async () => {
        const { events, deps } = harness();
        const adapterFor = (platform: LanePlatform): DeviceAdapter => ({
            ...deps.adapterFor(platform),
            textSize: { ...deps.adapterFor(platform).textSize, write: () => Promise.resolve() },
        });

        await expect(runLaneRun({ ...deps, adapterFor }, request('largest'))).rejects.toThrow(/phase=start/u);
        expect(events.some((event) => event.startsWith('log lane android-1/1'))).toBe(false);
        expect(lines(events, 'TEXT-SIZE FAILED lane=android-1 device=emulator-5556 phase=start')).toHaveLength(1);
        expect(events.at(-1)).toBe('unlock');
    });

    it('a size changed during the flows fails the run, even with every flow green (AE9)', async () => {
        const { events, sizes, deps } = harness({}, {});
        const spawn: LaneRunDeps['spawnLane'] = (lane, env) => deps.spawnLane(lane, env);
        const strayed: LaneRunDeps = {
            ...deps,
            spawnLane: (lane, env) => {
                sizes.set('emulator-5556', '1.0');

                return spawn(lane, env);
            },
        };

        expect(await runLaneRun(strayed, request('largest'))).toBe(1);
        expect(
            lines(events, 'TEXT-SIZE FAILED lane=android-1 device=emulator-5556 phase=end requested=2.0 read=1.0'),
        ).toHaveLength(1);
    });

    it('a failed reset exits 1 with every flow green and prints one RESET FAILED line (AE8)', async () => {
        const { events, deps } = harness();
        let writes = 0;

        const adapterFor = (platform: LanePlatform): DeviceAdapter => {
            const base = deps.adapterFor(platform);

            return {
                ...base,
                textSize: {
                    ...base.textSize,
                    write: (target, size) => {
                        writes += 1;

                        return writes === 1
                            ? base.textSize.write(target, size)
                            : Promise.reject(new Error('ssh dropped'));
                    },
                },
            };
        };

        expect(await runLaneRun({ ...deps, adapterFor }, request('largest'))).toBe(1);
        expect(lines(events, 'TEXT-SIZE RESET FAILED lane=android-1')).toHaveLength(1);
        expect(events.at(-1)).toBe('unlock');
    });

    it('a reset whose readback is still largest exits 1 with every flow green and prints RESET FAILED (M5)', async () => {
        const { events, deps } = harness();

        const adapterFor = (platform: LanePlatform): DeviceAdapter => {
            const base = deps.adapterFor(platform);

            return {
                ...base,
                textSize: {
                    ...base.textSize,
                    // The default write resolves and changes nothing, so the device stays at the largest size.
                    write: (target, size) =>
                        size === 'default' ? Promise.resolve() : base.textSize.write(target, size),
                },
            };
        };

        expect(await runLaneRun({ ...deps, adapterFor }, request('largest'))).toBe(1);
        expect(lines(events, 'TEXT-SIZE RESET FAILED lane=android-1')).toHaveLength(1);
        expect(events.at(-1)).toBe('unlock');
    });

    it('a largest run settles no stamp and records no rerun outcome, but a default run does (stamp key carries no size)', async () => {
        const stamps: string[] = [];
        const reruns: unknown[] = [];
        const overrides = {
            settleStamp: () => {
                stamps.push('settled');

                return Promise.resolve();
            },
            recordRerun: (outcomes: unknown) => {
                reruns.push(outcomes);
            },
        };

        await runLaneRun(harness(overrides).deps, request('largest'));
        expect([stamps.length, reruns.length]).toEqual([0, 0]);

        await runLaneRun(harness(overrides).deps, request('default'));
        expect([stamps.length, reruns.length]).toEqual([1, 1]);
    });

    it('a default run whose end is wrong settles no stamp and records no outcome', async () => {
        const stamps: string[] = [];
        const reruns: unknown[] = [];
        const { sizes, deps } = harness({
            settleStamp: () => {
                stamps.push('settled');

                return Promise.resolve();
            },
            recordRerun: (outcomes) => {
                reruns.push(outcomes);
            },
        });
        const spawn: LaneRunDeps['spawnLane'] = (lane, env) => deps.spawnLane(lane, env);

        const code = await runLaneRun(
            {
                ...deps,
                spawnLane: (lane, env) => {
                    sizes.set('emulator-5556', '2.0');

                    return spawn(lane, env);
                },
            },
            request('default'),
        );

        expect(code).toBe(1);
        expect([stamps.length, reruns.length]).toEqual([0, 0]);
    });

    it('reads end before the screen check (so the stamp and rerun writers see a known end)', async () => {
        const { events, deps } = harness({
            checkScreens: () => {
                events.push('checkScreens');

                return Promise.resolve({ code: 0, results: new Map() });
            },
        });

        await runLaneRun(deps, request('largest'));

        const lastEndRead = events.indexOf(
            'log textsize read emulator-5556',
            events.findIndex((e) => e.startsWith('log lane android-1/1')),
        );
        expect(lastEndRead).toBeGreaterThan(-1);
        expect(lastEndRead).toBeLessThan(events.indexOf('checkScreens'));
    });

    it('an abort resets the size once, before the lock is released, and exits 130', async () => {
        let stopped = false;
        const { events, deps } = harness({
            aborted: () => stopped,
            spawnLane: (lane, env) => {
                stopped = true;

                return spawnRunner({ script: '/bin/true', cwd: '/', env, log: path.join(lane.stateDir, 'runner.log') });
            },
        });

        expect(await runLaneRun(deps, request('largest'))).toBe(130);
        expect(lines(events, 'textsize write emulator-5556 default')).toHaveLength(1);
        expect(events.indexOf('log textsize write emulator-5556 default')).toBeLessThan(events.indexOf('unlock'));
    });

    it('waits for the lock before it plans, selects or packs anything, and a rejected acquire starts no service', async () => {
        const gate: { open?: (lock: HostLock) => void } = {};
        const pending = new Promise<HostLock>((resolve) => {
            gate.open = resolve;
        });
        const first = harness({ acquireLock: () => pending });
        const running = runLaneRun(first.deps, request('default'));

        await setImmediate();
        expect(first.events).toEqual([]);
        gate.open?.({ holds: () => true, release: () => undefined });
        await running;
        expect(first.events).toContain('startServices');

        const refused = harness({ acquireLock: () => Promise.reject(new Error('lock refused')) });

        await expect(runLaneRun(refused.deps, request('default'))).rejects.toThrow(/lock refused/u);
        expect(refused.events).toEqual([]);
    });

    it('admits a run only after it holds the lock; a refusal frees the lock and starts nothing (A1-8)', async () => {
        const run: Harness = harness({
            admit: () => {
                run.events.push('admit');

                return Promise.resolve({ kind: 'refused', cause: 'HEAD moved while the run waited' });
            },
        });

        await expect(runLaneRun(run.deps, request('default'))).resolves.toBe(ADMIT_REFUSED_EXIT);
        expect(run.events).toEqual(['lock', 'admit', 'log not started: HEAD moved while the run waited', 'unlock']);
    });

    it('runs the lanes after an admit that says go, with the lock held across it', async () => {
        const run: Harness = harness({
            admit: () => {
                run.events.push('admit');

                return Promise.resolve({ kind: 'go' });
            },
        });

        await runLaneRun(run.deps, request('default'));
        expect(run.events.slice(0, 2)).toEqual(['lock', 'admit']);
        expect(run.events).toContain('startServices');
    });

    it('refuses every write when the lock is not held (R6): zero device calls, run fails', async () => {
        const { events, deps } = harness({
            acquireLock: () => Promise.resolve({ holds: () => false, release: () => undefined }),
        });

        await expect(runLaneRun(deps, request('largest'))).rejects.toThrow(/lock is not held/u);
        expect(events.some((event) => event.startsWith('log textsize'))).toBe(false);
    });

    it('writes nothing to a lane that was never started, such as a platform with nothing to run', async () => {
        const { events, deps } = harness();

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: [], textSize: 'largest' });

        expect(events.some((event) => event.startsWith('log textsize'))).toBe(false);
    });

    it('asks the rerun limit nothing for a run at another size (N6), but still asks for a default run', async () => {
        const asked: string[] = [];

        const checkRerun = () => {
            asked.push('asked');

            return [];
        };

        await runLaneRun(harness({ checkRerun }).deps, request('largest'));
        expect(asked).toEqual([]);

        await runLaneRun(harness({ checkRerun }).deps, request('default'));
        expect(asked).toEqual(['asked']);
    });

    it('moves no stamp for a platform with nothing to run when another platform ended at the wrong size (GATE)', async () => {
        const stamps: string[] = [];
        const { sizes, deps } = harness({
            settleStamp: (settlement) => {
                stamps.push(settlement.platform);

                return Promise.resolve();
            },
        });
        const strayed: LaneRunDeps = {
            ...deps,
            spawnLane: (lane, env) => {
                sizes.set('emulator-5556', '2.0');

                return deps.spawnLane(lane, env);
            },
        };

        const code = await runLaneRun(strayed, {
            platforms: ['android', 'ios'],
            requested: 1,
            selection: { android: 'all', ios: [] },
        });

        expect(code).toBe(1);
        expect(stamps).not.toContain('ios');
    });

    it('moves no stamp for a platform with nothing to run when the run is at another size', async () => {
        const stamps: string[] = [];
        const { deps } = harness({
            settleStamp: (settlement) => {
                stamps.push(settlement.platform);

                return Promise.resolve();
            },
        });

        await runLaneRun(deps, {
            platforms: ['android', 'ios'],
            requested: 1,
            selection: { android: 'all', ios: [] },
            textSize: 'largest',
        });
        expect(stamps).toEqual([]);

        await runLaneRun(harness({ settleStamp: (settlement) => deps.settleStamp(settlement) }).deps, {
            platforms: ['android', 'ios'],
            requested: 1,
            selection: { android: 'all', ios: [] },
        });
        expect(stamps).toContain('ios');
    });

    describe('a tunnel lost during the flows', () => {
        /** A run whose tunnel is lost once the lane has started; `unreachable` makes every later device read fail. */
        function lostRun(options: { readonly unreachable: boolean }) {
            let lose!: (error: Error) => void;
            const lost = new Promise<Error>((resolve) => {
                lose = resolve;
            });
            const reruns: unknown[] = [];
            const sizes: FakeSizes = new Map();
            const net = { down: false };
            const { events, deps } = harness({
                stopGraceMs: 10,
                stopKillWaitMs: 10,
                recordRerun: (outcomes) => {
                    reruns.push(outcomes);
                },
            });

            const adapterFor = (platform: LanePlatform): DeviceAdapter => {
                const base = fakeAdapter(events, platform, lost, sizes);

                return {
                    ...base,
                    textSize: {
                        ...base.textSize,
                        read: (target) =>
                            net.down ? Promise.reject(new Error('ssh is gone')) : base.textSize.read(target),
                    },
                };
            };

            return {
                events,
                reruns,
                run: () =>
                    runLaneRun(
                        {
                            ...deps,
                            adapterFor,
                            spawnLane: () => {
                                void (async () => {
                                    await setImmediate();
                                    net.down = options.unreachable;
                                    lose(new Error('tunnel lost'));
                                })();

                                return fakeLaneChild({});
                            },
                        },
                        request('default'),
                    ),
            };
        }

        it('resets the size before the lock is released (M2)', async () => {
            const { events, run } = lostRun({ unreachable: false });

            await expect(run()).rejects.toThrow('tunnel lost');
            // The run asks for the default, so PREPARE writes it once; the reset is the second write, before the unlock.
            const writes = events.filter((event) => event === 'log textsize write emulator-5556 default');

            expect(writes).toHaveLength(2);
            expect(events.lastIndexOf('log textsize write emulator-5556 default')).toBeLessThan(
                events.indexOf('unlock'),
            );
        });

        it('records no rerun outcome when the end of the flows could not be read (2b)', async () => {
            const { reruns, run } = lostRun({ unreachable: true });

            await expect(run()).rejects.toThrow('tunnel lost');
            expect(reruns).toEqual([]);
        });

        it('still records every flow as failed when the end was read and held (the rerun limit keeps its crash rule)', async () => {
            const { reruns, run } = lostRun({ unreachable: false });

            await expect(run()).rejects.toThrow('tunnel lost');
            expect(reruns).toHaveLength(1);
        });
    });

    it('gives each lane the shots of ITS OWN platform host', async () => {
        const { records, deps } = harness();

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all', textSize: 'largest' });

        expect(records.get('android-1')?.shots).toEqual(['android.png']);
        expect(records.get('ios-1')?.shots).toEqual(['ios.png']);
    });
});

describe('runLaneRun: a named-flows run never starts lanes on more flows than it was asked (A1-4)', () => {
    const named = ['recipes/sourceStatementPaidSite'];
    const widened = (): LaneRunDeps['selectFlows'] => () =>
        Promise.resolve({ flows: ['a', 'b', 'c', 'spine'], notes: [], owed: [], spine: ['spine'] });

    it.each(['ios', 'android'] as const)(
        'refuses a widened answer on %s before any pack, service or lane, naming the unknown id, the count and both hints',
        async (platform) => {
            const pack = vi.fn(() => Promise.resolve(['a']));
            const { events, deps } = harness({ selectFlows: widened(), pack });

            await expect(runLaneRun(deps, { platforms: [platform], selection: named })).rejects.toThrow(
                /3 more flows.*recipes\/sourceStatementPaidSite.*\.yaml suffix.*commit the flow file/su,
            );
            expect(pack).not.toHaveBeenCalled();
            expect(events.filter((event) => /^(startServices|setupLane|createRunUsers)/u.test(event))).toEqual([]);
            expect(events).toContain('unlock');
        },
    );

    it('proceeds when the runner answers exactly the named flows plus the spine', async () => {
        const { deps, events } = harness({
            selectFlows: () => Promise.resolve({ flows: [...named, 'spine'], notes: [], owed: [], spine: ['spine'] }),
            pack: () => Promise.resolve([...named, 'spine']),
        });

        await expect(runLaneRun(deps, { platforms: ['ios'], selection: named })).resolves.toBe(0);
        expect(events).toContain('setupLane ios-1');
    });

    it('lets a named flow the platform filter dropped through, since fewer is not wider', async () => {
        const { deps, events } = harness({
            selectFlows: () => Promise.resolve({ flows: ['x'], notes: [], owed: [], spine: [] }),
            pack: () => Promise.resolve(['x']),
        });

        await expect(runLaneRun(deps, { platforms: ['ios'], selection: ['x', 'iosDropped'] })).resolves.toBe(0);
        expect(events).toContain('setupLane ios-1');
    });

    it('says the runner holds every named flow when the widening is not a missing one', async () => {
        const { deps } = harness({
            selectFlows: () => Promise.resolve({ flows: ['a', 'b'], notes: [], owed: [], spine: [] }),
        });

        const refused = runLaneRun(deps, { platforms: ['ios'], selection: ['a'] });

        await expect(refused).rejects.toThrow(/it holds every one of them/u);
        await expect(refused).rejects.not.toThrow(/does not hold/u);
    });

    it('does not apply to a run with staged one-offs: the one-offs are the flows, named or not', async () => {
        const { deps, events } = harness({
            stageOneOffs: () => ({ ids: ['oneOff/run1/shots'], remove: () => undefined }),
            pack: () => Promise.resolve(['oneOff/run1/shots']),
        });

        await expect(runLaneRun(deps, { platforms: ['ios'], selection: ['x'] })).resolves.toBe(0);
        expect(events).toContain('setupLane ios-1');
    });

    // The bin builds every request through laneRunRequest, with a per-platform selection even for `--flows` (#662).
    const binRequest = (flows: readonly string[], platforms: readonly LanePlatform[]) =>
        laneRunRequest(
            { requested: undefined, selection: flows, iosDevice: 'iphone', androidDevice: 'phone' },
            platforms,
            { android: flows, ios: flows },
        );

    it.each([['ios'], ['android'], ['android', 'ios']] as const)(
        'refuses the request the bin builds for --flows on %s, with no lane started (#662, the #686 gap)',
        async (...platforms) => {
            const { deps, events } = harness({
                selectFlows: () => Promise.resolve({ flows: ['a', 'b'], notes: [], owed: [], spine: [] }),
            });

            await expect(runLaneRun(deps, binRequest(['x'], platforms.flat()))).rejects.toThrow(
                /more flows than the ones named/u,
            );
            expect(events.filter((event) => event.startsWith('setupLane'))).toEqual([]);
        },
    );

    it('refuses an unknown flow id the bin names, which the runner answers with the whole tier', async () => {
        const { deps, events } = harness({
            selectFlows: () => Promise.resolve({ flows: ['a', 'b', 'c'], notes: [], owed: [], spine: [] }),
        });

        await expect(runLaneRun(deps, binRequest(['zzz'], ['ios']))).rejects.toThrow(/it does not hold zzz/u);
        expect(events.filter((event) => event.startsWith('setupLane'))).toEqual([]);
    });

    it('starts the lanes for the bin request when the runner answers the named flow plus the spine', async () => {
        const { deps, events } = harness({
            selectFlows: () => Promise.resolve({ flows: [...named, 'spine'], notes: [], owed: [], spine: ['spine'] }),
            pack: () => Promise.resolve([...named, 'spine']),
        });

        await expect(runLaneRun(deps, binRequest(named, ['ios']))).resolves.toBe(0);
        expect(events).toContain('setupLane ios-1');
    });

    it('leaves `all` and the impact selector alone: a list the selector chose may hold flows nobody named', async () => {
        const { deps, events } = harness({ selectFlows: widened(), pack: () => Promise.resolve(['a']) });

        await expect(runLaneRun(deps, { platforms: ['ios'], selection: 'all' })).resolves.toBe(0);
        await expect(
            runLaneRun(deps, { platforms: ['ios'], selection: { android: [], ios: ['recipes/changed'] } }),
        ).resolves.toBe(0);
        expect(events).toContain('setupLane ios-1');
    });
});

describe('runLaneRun — the green stamp moves only on what was proved', () => {
    const stamps = () => {
        const settled: { platform: string; recorderClean: boolean }[] = [];

        const settleStamp: LaneRunDeps['settleStamp'] = (input) => {
            settled.push(input);

            return Promise.resolve();
        };

        return { settled, settleStamp };
    };

    it('hands the stamp an unclean run when a lane exited 1, though every flow passed', async () => {
        // mutant: the stamp judged by the screen check alone, so a failed lane still moves the pass record
        const { settled, settleStamp } = stamps();
        const { deps } = harness({ settleStamp, spawnLane: () => exited(1) });

        await runLaneRun(deps, { platforms: ['android'], requested: 1, selection: 'all' });

        expect(settled.map((input) => input.recorderClean)).toEqual([false]);
    });

    it.each([
        ['ran its flows', ['a']],
        ['had nothing to run', []],
    ])('gives an iPad run no iOS stamp when it %s, and keeps Android’s', async (_name, flows) => {
        const { settled, settleStamp } = stamps();
        const { deps } = harness({
            settleStamp,
            spawnLane: () => exited(0),
            selectFlows: () => Promise.resolve({ flows, notes: [], owed: [], spine: [] }),
            pack: () => Promise.resolve(flows),
        });

        await runLaneRun(deps, { platforms: ['android', 'ios'], requested: 1, selection: 'all', iosDevice: 'ipad' });

        expect(settled.map((input) => input.platform)).toEqual(['android']);
    });
});

describe('hasWork', () => {
    it('is true for the whole tier and for any named flow, and false for none', () => {
        expect(hasWork('all')).toBe(true);
        expect(hasWork(['a'])).toBe(true);
        expect(hasWork([])).toBe(false);
    });
});
