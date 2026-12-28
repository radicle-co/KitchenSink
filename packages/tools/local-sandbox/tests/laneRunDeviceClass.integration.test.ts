/**
 * The lane run over the REAL rerun door and its history file, at each device class: a sized run settles no green stamp
 * on its platform and counts its failures under its own key.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { makeUnusedLocaleDriver } from '../src/maestroLanes/__fixtures__/unusedLocaleDriver.js';
import type { LaneChild } from '../src/maestroLanes/laneProcess.js';
import { runLaneRun, type LaneRunDeps, type LaneRunRequest } from '../src/maestroLanes/laneRun.js';
import { NEVER_LOST, type DeviceAdapter, type LanePlatform } from '../src/maestroLanes/laneTypes.js';
import { createRerunDoor } from '../src/maestroLanes/rerunDoor.js';
import { readRerunHistory } from '../src/maestroLanes/rerunHistoryStore.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const makeAdapter = (platform: LanePlatform): DeviceAdapter => {
    const sizes = new Map<string, string>();

    return {
        platform,
        lost: () => NEVER_LOST,
        laneCost: { cpus: 1, memBytes: 1 },
        maxLanes: 1,
        locale: makeUnusedLocaleDriver(platform),
        textSize: {
            platform,
            deviceIdOf: (lane) => lane.device,
            read: (target) => Promise.resolve(sizes.get(target.id) ?? null),
            write: (target, size) => {
                const scale = size === 'largest' ? '2.0' : '1.0';

                sizes.set(target.id, platform === 'ios' ? 'large' : scale);

                return Promise.resolve();
            },
        },
        shots: { nowMs: () => Promise.resolve(0), between: () => Promise.resolve([]) },
        hostFacts: () => Promise.resolve({ cpus: 64, load1: 0, memAvailable: 1024 }),
        prepareHost: () => Promise.resolve(),
        deviceFor: (index) => `${platform}-${String(index)}`,
        startDevice: () => Promise.resolve(),
        laneEnv: () => ({}),
        stopDevice: () => Promise.resolve(),
        teardownHost: () => Promise.resolve(),
    };
};

interface Rig {
    readonly deps: LaneRunDeps;
    readonly stamped: string[];
    readonly historyFile: string;
}

/** Deps whose every flow fails, over a real rerun history. */
function rig(classes: Pick<LaneRunRequest, 'iosDevice' | 'androidDevice'>, flows: readonly string[] = ['a']): Rig {
    const state = mkdtempSync(path.join(tmpdir(), 'laneRunDeviceClass-'));
    dirs.push(state);
    const historyFile = path.join(state, 'rerunHistory.json');
    const stamped: string[] = [];
    const child: LaneChild = { pid: 0, exit: Promise.resolve(1), running: () => false, stop: () => undefined };
    const deps: LaneRunDeps = {
        adapterFor: makeAdapter,
        aborted: () => false,
        stateDir: state,
        runStamp: 'run1',
        repoRoot: state,
        lockDir: path.join(state, 'locks'),
        baseEnv: {},
        acquireLock: () => Promise.resolve({ holds: () => true, release: () => undefined }),
        selectFlows: () => Promise.resolve({ flows, notes: [], owed: [], spine: [] }),
        pack: () => Promise.resolve(flows),
        identityCap: () => Promise.resolve(1),
        startServices: () => Promise.resolve({ resetLanes: () => Promise.resolve(), stop: () => Promise.resolve() }),
        createRunUsers: () => Promise.resolve(),
        removeRunUsers: () => Promise.resolve(),
        setupLane: () => Promise.resolve(),
        checkScreens: (lanes) =>
            Promise.resolve({
                code: 0,
                results: new Map(lanes.map((lane) => [lane.platform, new Map([['a', 'failed' as const]])])),
            }),
        settleStamp: (settlement) => {
            stamped.push(settlement.platform);

            return Promise.resolve();
        },
        spawnLane: () => child,
        ...createRerunDoor({
            historyFile,
            head: 'abc',
            digestOf: () => 'digest',
            ...classes,
            now: () => '2026-12-26T10:00:00.000Z',
            report: () => undefined,
        }),
        recordTextSize: () => undefined,
        recordLocale: () => undefined,
        treeMoved: () => Promise.resolve(undefined),
        staggerMs: 0,
        log: () => undefined,
    };

    return { deps, stamped, historyFile };
}

const request = (classes: Pick<LaneRunRequest, 'iosDevice' | 'androidDevice'>): LaneRunRequest => ({
    platforms: ['android', 'ios'],
    requested: 1,
    selection: 'all',
    ...classes,
});

async function run(classes: Pick<LaneRunRequest, 'iosDevice' | 'androidDevice'>) {
    const { deps, stamped, historyFile } = rig(classes);

    await runLaneRun(deps, request(classes));

    const { entries } = readRerunHistory(historyFile, () => undefined);
    const recorded = Object.keys(entries)
        .map((key) => key.split('|').slice(0, 2).join('|'))
        .sort((a, b) => a.localeCompare(b));

    return { stamped, recorded };
}

describe('runLaneRun at a device class', () => {
    it('settles both stamps and records under the default keys at the default classes', async () => {
        await expect(run({ iosDevice: 'iphone', androidDevice: 'phone' })).resolves.toEqual({
            stamped: ['android', 'ios'],
            recorded: ['android|', 'ios|iphone'],
        });
    });

    it('settles no iOS stamp for an iPhone SE, and still moves the Android one', async () => {
        await expect(run({ iosDevice: 'iphone-se', androidDevice: 'phone' })).resolves.toEqual({
            stamped: ['android'],
            recorded: ['android|', 'ios|iphone-se'],
        });
    });

    it('settles no iOS stamp for an iPad, and keeps its rerun key', async () => {
        await expect(run({ iosDevice: 'ipad', androidDevice: 'phone' })).resolves.toEqual({
            stamped: ['android'],
            recorded: ['android|', 'ios|ipad'],
        });
    });

    it('settles no Android stamp for a sized class, and records it under its own key', async () => {
        await expect(run({ iosDevice: 'iphone', androidDevice: 'phone-320x568' })).resolves.toEqual({
            stamped: ['ios'],
            recorded: ['android|phone-320x568', 'ios|iphone'],
        });
    });
});

describe('runLaneRun at a sized class with nothing to run', () => {
    it('moves no stamp on the sized platform', async () => {
        const classes = { iosDevice: 'iphone', androidDevice: 'phone-360x640' } as const;
        const { deps, stamped } = rig(classes, []);

        await runLaneRun(deps, request(classes));

        expect(stamped).toEqual(['ios']);
    });
});
