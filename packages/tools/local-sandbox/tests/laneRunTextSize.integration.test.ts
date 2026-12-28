/**
 * The lane run over the REAL host lock file with fakes at the device edge: the size is written and reset only while the
 * lock file names this process, on the normal path, the abort path and the lost-tunnel path, and a second orchestrator
 * is refused while the first holds the lock (#578).
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeUnusedLocaleDriver } from '../src/maestroLanes/__fixtures__/unusedLocaleDriver.js';
import { acquireHostLock, isHostLockHeldError } from '../src/maestroLanes/hostLock.js';
import type { LaneChild } from '../src/maestroLanes/laneProcess.js';
import { runLaneRun, type LaneRunDeps } from '../src/maestroLanes/laneRun.js';
import { NEVER_LOST, type DeviceAdapter } from '../src/maestroLanes/laneTypes.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const alive = (pid: number): boolean => pid === process.pid || pid === 1;

interface Rig {
    readonly deps: LaneRunDeps;
    readonly lockFile: string;
    /** For each device call: its text and whether the lock file existed at that moment. */
    readonly calls: { readonly call: string; readonly locked: boolean }[];
    readonly sizes: Map<string, string | null>;
}

function rig(options: { lost?: Promise<Error>; aborted?: () => boolean } = {}): Rig {
    const state = mkdtempSync(path.join(tmpdir(), 'laneRunTextSize-'));
    dirs.push(state);
    const lockFile = path.join(state, 'maestroLanes.lock');
    const calls: Rig['calls'] = [];
    const sizes = new Map<string, string | null>();
    const adapter: DeviceAdapter = {
        platform: 'android',
        lost: () => options.lost ?? NEVER_LOST,
        laneCost: { cpus: 1, memBytes: 1 },
        maxLanes: 8,
        locale: makeUnusedLocaleDriver('android'),
        textSize: {
            platform: 'android',
            deviceIdOf: (lane) => lane.device,
            read: (target) => {
                calls.push({ call: `read ${target.id}`, locked: existsSync(lockFile) });

                return Promise.resolve(sizes.get(target.id) ?? null);
            },
            write: (target, size) => {
                calls.push({ call: `write ${target.id} ${size}`, locked: existsSync(lockFile) });
                sizes.set(target.id, size === 'largest' ? '2.0' : '1.0');

                return Promise.resolve();
            },
        },
        shots: { nowMs: () => Promise.resolve(0), between: () => Promise.resolve([]) },
        hostFacts: () => Promise.resolve({ cpus: 64, load1: 0, memAvailable: 1024 }),
        prepareHost: () => Promise.resolve(),
        deviceFor: (index) => `emulator-${String(5554 + 2 * index)}`,
        startDevice: () => Promise.resolve(),
        laneEnv: () => ({}),
        stopDevice: () => Promise.resolve(),
        teardownHost: () => Promise.resolve(),
    };
    const child: LaneChild = { pid: 0, exit: Promise.resolve(0), running: () => false, stop: () => undefined };
    const deps: LaneRunDeps = {
        adapterFor: () => adapter,
        aborted: options.aborted ?? (() => false),
        stateDir: state,
        runStamp: 'run1',
        repoRoot: state,
        lockDir: path.join(state, 'locks'),
        baseEnv: {},
        acquireLock: () => Promise.resolve(acquireHostLock(lockFile, process.pid, alive, 'boot-a', 'maestro:lanes')),
        selectFlows: () => Promise.resolve({ flows: ['a'], notes: [], owed: [], spine: [] }),
        pack: () => Promise.resolve(['a']),
        identityCap: () => Promise.resolve(8),
        startServices: () => Promise.resolve({ resetLanes: () => Promise.resolve(), stop: () => Promise.resolve() }),
        createRunUsers: () => Promise.resolve(),
        removeRunUsers: () => Promise.resolve(),
        setupLane: () => Promise.resolve(),
        checkScreens: () => Promise.resolve({ code: 0, results: new Map([['android', new Map([['a', 'passed']])]]) }),
        settleStamp: () => Promise.resolve(),
        spawnLane: () => child,
        recordTextSize: () => undefined,
        recordLocale: () => undefined,
        staggerMs: 0,
        treeMoved: () => Promise.resolve(undefined),
        log: () => undefined,
    };

    return { deps, lockFile, calls, sizes };
}

const request = {
    platforms: ['android'],
    requested: 1,
    selection: 'all',
    iosDevice: 'iphone',
    androidDevice: 'phone',
    textSize: 'largest',
} as const;

describe('runLaneRun over the real host lock', () => {
    it('writes and resets the size only while the lock file is there, and removes the file last', async () => {
        const { deps, lockFile, calls, sizes } = rig();

        expect(await runLaneRun(deps, request)).toBe(0);
        expect(calls.map((entry) => entry.call)).toEqual([
            'read emulator-5556',
            'write emulator-5556 largest',
            'read emulator-5556',
            'read emulator-5556',
            'write emulator-5556 default',
            'read emulator-5556',
        ]);
        expect(calls.every((entry) => entry.locked)).toBe(true);
        expect(existsSync(lockFile)).toBe(false);
        expect(sizes.get('emulator-5556')).toBe('1.0');
    });

    it('resets the size before the lock is released when the operator aborts', async () => {
        let spawned = false;
        const { deps, lockFile, calls } = rig({ aborted: () => spawned });
        const spawn: LaneRunDeps['spawnLane'] = (lane, env) => deps.spawnLane(lane, env);
        const aborting: LaneRunDeps = {
            ...deps,
            spawnLane: (lane, env) => {
                spawned = true;

                return spawn(lane, env);
            },
        };

        expect(await runLaneRun(aborting, request)).toBe(130);
        const reset = calls.find((entry) => entry.call === 'write emulator-5556 default');
        expect(reset?.locked).toBe(true);
        expect(existsSync(lockFile)).toBe(false);
    });

    it('still resets under the lock when the tunnel is lost, and reports the loss', async () => {
        const { deps, lockFile, calls } = rig({ lost: Promise.resolve(new Error('tunnel lost')) });

        await expect(runLaneRun(deps, request)).rejects.toThrow('tunnel lost');
        const reset = calls.find((entry) => entry.call === 'write emulator-5556 default');
        expect(reset?.locked).toBe(true);
        expect(existsSync(lockFile)).toBe(false);
    });

    it('refuses a second orchestrator while the first holds the lock, and touches no device', async () => {
        const first = rig();
        const lock = await first.deps.acquireLock();

        try {
            const second = rig();
            let caught: unknown;

            try {
                await runLaneRun(
                    {
                        ...second.deps,
                        acquireLock: () =>
                            Promise.resolve(
                                acquireHostLock(first.lockFile, process.pid + 1, () => true, 'boot-a', 'maestro:lanes'),
                            ),
                    },
                    request,
                );
            } catch (error) {
                caught = error;
            }

            expect(isHostLockHeldError(caught)).toBe(true);
            expect(second.calls).toEqual([]);
        } finally {
            lock.release();
        }
    });
});
