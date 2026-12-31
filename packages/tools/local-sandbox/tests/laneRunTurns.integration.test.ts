/**
 * A `--platform both` run is two turns, each in its own slot's state folder. Every reader of a turn's results must still
 * see the whole run: the phase records and the screen check read each turn's own lane folders, the stamp is settled once
 * per turn, and the evidence and report come from the one shared ledger. The stamp's start is per turn by design: it
 * comes from the platform's selection in memory, never from a state folder.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { appendLedger } from '@kitchensink/e2e-plan/appendLedger';
import { parseLedger } from '@kitchensink/e2e-plan/runLedger';
import { afterEach, describe, expect, it } from 'vitest';

import { makeUnusedLocaleDriver } from '../src/maestroLanes/__fixtures__/unusedLocaleDriver.js';
import { readDoorEvidence } from '../src/maestroLanes/doorEvidence.js';
import type { LaneChild } from '../src/maestroLanes/laneProcess.js';
import { runLaneRun, type LaneRunDeps } from '../src/maestroLanes/laneRun.js';
import { NEVER_LOST, type DeviceAdapter, type LanePlatform } from '../src/maestroLanes/laneTypes.js';
import { recordedBaseOf, recordedReasonsOf } from '../src/maestroLanes/plannedChoice.js';
import { ledgerSink } from '../src/maestroLanes/ledgerSink.js';
import { detailFromLanes, PHASE_RECORD_FILE } from '../src/maestroLanes/phaseRecord.js';
import { createRunRecorder } from '../src/maestroLanes/runRecorder.js';
import { slotFilesOf, slotOfTurn } from '../src/maestroLanes/slotPlan.js';
import { runTurns } from '../src/maestroLanes/turnRun.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

/** A device that reads back what the text-size guard wrote, as the real ones do. */
const sizes = new Map<string, string>();

const makeAdapter = (platform: LanePlatform): DeviceAdapter => ({
    platform,
    lost: () => NEVER_LOST,
    laneCost: { cpus: 1, memBytes: 1 },
    maxLanes: 1,
    locale: makeUnusedLocaleDriver(platform),
    textSize: {
        platform,
        deviceIdOf: (lane) => lane.device,
        read: (target) => Promise.resolve(sizes.get(target.id) ?? null),
        write: (target) => {
            sizes.set(target.id, platform === 'ios' ? 'large' : '1.0');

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
});

const child: LaneChild = { pid: 0, exit: Promise.resolve(0), running: () => false, stop: () => undefined };

const depsIn = (stateDir: string, root: string): LaneRunDeps => ({
    adapterFor: makeAdapter,
    aborted: () => false,
    stateDir,
    runStamp: 'run1',
    repoRoot: root,
    lockDir: path.join(root, 'locks'),
    baseEnv: {},
    acquireLock: () => Promise.resolve({ holds: () => true, release: () => undefined }),
    selectFlows: () => Promise.resolve({ flows: ['a'], notes: [], owed: [], spine: [] }),
    pack: () => Promise.resolve(['a']),
    identityCap: () => Promise.resolve(1),
    startServices: () => Promise.resolve({ resetLanes: () => Promise.resolve(), stop: () => Promise.resolve() }),
    createRunUsers: () => Promise.resolve(),
    removeRunUsers: () => Promise.resolve(),
    setupLane: () => Promise.resolve(),
    checkScreens: (lanes) =>
        Promise.resolve({
            code: 0,
            results: new Map(lanes.map((lane) => [lane.platform, new Map([['a', 'passed' as const]])])),
        }),
    settleStamp: () => Promise.resolve(),
    spawnLane: () => child,
    recordTextSize: () => undefined,
    recordLocale: () => undefined,
    treeMoved: () => Promise.resolve(undefined),
    staggerMs: 0,
    log: () => undefined,
});

describe('a both run over two slot state folders', () => {
    it('leaves one ledger that holds evidence for both platforms', async () => {
        const root = mkdtempSync(path.join(tmpdir(), 'laneRunTurns-'));
        dirs.push(root);
        const ledger = path.join(root, 'door.jsonl');
        const head = 'a'.repeat(40);
        const append = ledgerSink(ledger, appendLedger, () => undefined);
        let lines: string[] = [];
        const screened: string[] = [];
        const stamped: string[] = [];

        await runTurns({
            turns: [['android'], ['ios']],
            recorderFor: () =>
                createRunRecorder({
                    append,
                    now: () => '2026-12-31T10:00:00.000Z',
                    runId: 'run-1',
                    host: 'host',
                    head,
                    runKind: 'tier',
                    baseOf: () => recordedBaseOf(undefined),
                    reasonsOf: () => recordedReasonsOf(undefined),
                    detailOf: detailFromLanes,
                }),
            runTurn: (platforms, record) => {
                const { stateDir } = slotFilesOf(root, slotOfTurn(platforms));

                const deps = depsIn(stateDir, root);

                return runLaneRun(
                    {
                        ...deps,
                        record,
                        // The runner's part: each lane writes its phase file into its own folder.
                        spawnLane: (lane) => {
                            writeFileSync(path.join(lane.stateDir, PHASE_RECORD_FILE), 'timing\ta\tflow\t42000\n');

                            return child;
                        },
                        checkScreens: (lanes) => {
                            screened.push(...lanes.map((lane) => path.relative(root, lane.stateDir)));

                            return deps.checkScreens(lanes);
                        },
                        settleStamp: (settlement) => {
                            stamped.push(settlement.platform);

                            return Promise.resolve();
                        },
                    },
                    {
                        platforms,
                        requested: 1,
                        selection: 'all',
                        iosDevice: 'iphone',
                        androidDevice: 'phone',
                    },
                );
            },
            aborted: () => false,
            signalCode: () => 0,
            report: async () => {
                lines = await readDoorEvidence(
                    {
                        readFile: (file) => readFileSync(file, 'utf8'),
                        listLedgerFiles: () => [ledger],
                        mergeBase: () => Promise.resolve(undefined),
                    },
                    {
                        runId: 'run-1',
                        ownFile: ledger,
                        platforms: ['android', 'ios'],
                        head,
                        baseRefOid: undefined,
                        ownPassRecordCommit: () => undefined,
                        tierDigest: () => '',
                        owed: () => [],
                    },
                );
            },
            log: () => undefined,
        });

        expect(screened).toEqual(['localMaestro.s2/lanes/android-1', 'localMaestro/lanes/ios-1']);
        expect(stamped).toEqual(['android', 'ios']);
        // mutant: the phase records read from one turn's folder, which leaves the other platform's flow with no time
        const flowSeconds = parseLedger(readFileSync(ledger, 'utf8')).events.flatMap((event) =>
            event.ev === 'flow' ? [[event.runId, event.seconds]] : [],
        );
        expect(flowSeconds).toEqual([
            ['run-1.android', 42],
            ['run-1.ios', 42],
        ]);

        for (const platform of ['android', 'ios']) {
            expect(lines.filter((line) => line.startsWith(`${platform}:`))).not.toEqual([]);
            expect(lines.join('\n')).not.toMatch(new RegExp(`${platform}: the run left no complete record`, 'u'));
        }
    });
});
