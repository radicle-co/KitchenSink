/**
 * The lane run with a locale (LOCALEDOOR T5), over the REAL host lock file with fakes at the device edge: the locale is
 * written, read and reset only while the lock names this process; the locale is reset before the text size and before the
 * lock goes; a run under a locale is not counted against the rerun limit and moves no stamp; and a run that names no
 * locale makes no locale call at all.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { acquireHostLock } from '../src/maestroLanes/hostLock.js';
import type { LaneChild } from '../src/maestroLanes/laneProcess.js';
import { runLaneRun, type LaneRunDeps } from '../src/maestroLanes/laneRun.js';
import { NEVER_LOST, type DeviceAdapter } from '../src/maestroLanes/laneTypes.js';
import type { LocaleLaneRecord } from '../src/maestroLanes/localeGuard.js';
import { storedLocale } from '../src/maestroLanes/localeValues.js';

type Env = Parameters<LaneRunDeps['spawnLane']>[1];

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const alive = (pid: number): boolean => pid === process.pid || pid === 1;

function rig(
    options: {
        resetSticks?: boolean;
        writeIgnored?: boolean;
        sizeReadFails?: boolean;
        selected?: readonly string[];
    } = {},
) {
    const state = mkdtempSync(path.join(tmpdir(), 'laneRunLocale-'));
    dirs.push(state);
    const lockFile = path.join(state, 'maestroLanes.lock');
    /** Every device call of either setting, in order, with whether the lock file existed at that moment. */
    const calls: { readonly call: string; readonly locked: boolean }[] = [];
    const records: LocaleLaneRecord[] = [];
    const bookkeeping: string[] = [];
    /** The environment each lane's runner was started with. */
    const spawnEnvs: Env[] = [];
    const logs: string[] = [];
    const device = { raw: 'en-US|en_US' };

    const note = (call: string): void => {
        calls.push({ call, locked: existsSync(lockFile) });
    };

    const adapter: DeviceAdapter = {
        platform: 'ios',
        lost: () => NEVER_LOST,
        laneCost: { cpus: 1, memBytes: 1 },
        maxLanes: 8,
        textSize: {
            platform: 'ios',
            deviceIdOf: (lane) => lane.device,
            read: (target) => {
                note(`size read ${target.id}`);

                return options.sizeReadFails === true
                    ? Promise.reject(new Error('size read failed'))
                    : Promise.resolve('large');
            },
            write: (target, size) => {
                note(`size write ${target.id} ${size}`);

                return Promise.resolve();
            },
        },
        locale: {
            platform: 'ios',
            deviceIdOf: (lane) => lane.device,
            read: (target) => {
                note(`locale read ${target.id}`);

                return Promise.resolve(device.raw);
            },
            write: (target, locale) => {
                note(`locale write ${target.id} ${locale}`);
                const stored = storedLocale('ios', locale);

                if (locale === 'default' ? options.resetSticks !== true : options.writeIgnored !== true) {
                    device.raw = `${stored.language}|${stored.region}`;
                }

                return Promise.resolve();
            },
        },
        shots: { nowMs: () => Promise.resolve(0), between: () => Promise.resolve([]) },
        hostFacts: () => Promise.resolve({ cpus: 64, load1: 0, memAvailable: 1024 }),
        prepareHost: () => Promise.resolve(),
        deviceFor: (index) => `sim-${String(index)}`,
        startDevice: () => Promise.resolve(),
        laneEnv: () => ({}),
        stopDevice: () => Promise.resolve(),
        teardownHost: () => Promise.resolve(),
    };
    /** Made when the lane starts, so "lane exited" lands in the order of the device calls. */
    const makeChild = (): LaneChild => ({
        pid: 0,
        exit: Promise.resolve(0).then((code) => {
            note('lane exited');

            return code;
        }),
        running: () => false,
        stop: () => undefined,
    });
    const deps: LaneRunDeps = {
        adapterFor: () => adapter,
        aborted: () => false,
        stateDir: state,
        runStamp: 'run1',
        repoRoot: state,
        lockDir: path.join(state, 'locks'),
        baseEnv: {},
        acquireLock: () => Promise.resolve(acquireHostLock(lockFile, process.pid, alive, 'boot-a', 'maestro:lanes')),
        selectFlows: () =>
            Promise.resolve({ flows: options.selected ?? ['a'], notes: [], owed: [], spine: ['auth/loginFlow'] }),
        pack: () => Promise.resolve(options.selected ?? ['a']),
        identityCap: () => Promise.resolve(8),
        startServices: () => Promise.resolve({ resetLanes: () => Promise.resolve(), stop: () => Promise.resolve() }),
        createRunUsers: () => Promise.resolve(),
        removeRunUsers: () => Promise.resolve(),
        setupLane: () => Promise.resolve(),
        checkScreens: () =>
            Promise.resolve({
                code: 0,
                results: new Map([
                    ['ios', new Map((options.selected ?? ['a']).map((flow) => [flow, 'passed' as const]))],
                ]),
            }),
        settleStamp: () => {
            bookkeeping.push('settleStamp');

            return Promise.resolve();
        },
        checkRerun: () => {
            bookkeeping.push('checkRerun');

            return [];
        },
        recordRerun: () => {
            bookkeeping.push('recordRerun');
        },
        spawnLane: (_lane, env) => {
            spawnEnvs.push(env);

            return makeChild();
        },
        recordTextSize: () => undefined,
        recordLocale: (_lane, record) => {
            records.push(record);
        },
        staggerMs: 0,
        treeMoved: () => Promise.resolve(undefined),
        log: (line) => {
            logs.push(line);
        },
    };

    return { deps, lockFile, calls, records, bookkeeping, device, spawnEnvs, logs };
}

const request = {
    platforms: ['ios'],
    requested: 1,
    selection: 'all',
    iosDevice: 'iphone',
    androidDevice: 'phone',
} as const;

describe('a run under --locale en-GB', () => {
    it('writes the locale after the text-size prepare and before the lane, resets it before the text size, all under the lock (AE3)', async () => {
        const { deps, lockFile, calls, records } = rig();

        expect(await runLaneRun(deps, { ...request, locale: 'en-GB' })).toBe(0);

        expect(calls.map((entry) => entry.call)).toEqual([
            'size read sim-1',
            'size write sim-1 default',
            'size read sim-1',
            'locale read sim-1',
            'locale write sim-1 en-GB',
            'locale read sim-1',
            'lane exited',
            'size read sim-1',
            'locale read sim-1',
            'locale write sim-1 default',
            'locale read sim-1',
            'size write sim-1 default',
            'size read sim-1',
        ]);
        expect(calls.every((entry) => entry.locked)).toBe(true);
        expect(existsSync(lockFile)).toBe(false);
        expect(records.at(-1)).toMatchObject({
            found: 'en-US|en_US',
            written: 'en-GB',
            start: 'en-GB|en_GB',
            end: 'en-GB|en_GB',
            afterReset: 'en-US|en_US',
            resetStatus: 'ok',
        });
    });

    it('hands the runner the locale as MAESTRO_DEVICE_LOCALE, and a run with no locale hands it nothing (R9a)', async () => {
        const named = rig();
        const unnamed = rig();

        await runLaneRun(named.deps, { ...request, locale: 'en-GB' });
        await runLaneRun(unnamed.deps, request);

        expect(named.spawnEnvs.map((env) => env['MAESTRO_DEVICE_LOCALE'])).toEqual(['en-GB']);
        expect(unnamed.spawnEnvs.map((env) => 'MAESTRO_DEVICE_LOCALE' in env)).toEqual([false]);
    });

    it('logs one locale line for a locale run and none for a run that names none', async () => {
        const named = rig();
        const unnamed = rig();

        await runLaneRun(named.deps, { ...request, locale: 'en-GB' });
        await runLaneRun(unnamed.deps, request);

        expect(named.logs.filter((line) => line.startsWith('locale:'))).toEqual([
            'locale: requested=en-GB runStamp=run1',
        ]);
        expect(unnamed.logs.filter((line) => line.startsWith('locale:'))).toEqual([]);
    });

    it('counts the run against no rerun limit and moves no stamp (R6)', async () => {
        const { deps, bookkeeping } = rig();

        await runLaneRun(deps, { ...request, locale: 'en-GB' });

        expect(bookkeeping).toEqual([]);
    });

    it('fails the run, names the lane, and still resets and releases the lock when the start readback is not en-GB (AE4)', async () => {
        const { deps, lockFile, calls } = rig({ writeIgnored: true });

        await expect(runLaneRun(deps, { ...request, locale: 'en-GB' })).rejects.toThrow(/LOCALE FAILED lane=ios-1/u);

        expect(calls.some((entry) => entry.call === 'locale write sim-1 default' && entry.locked)).toBe(true);
        expect(existsSync(lockFile)).toBe(false);
    });

    it('refuses --locale en-DE when the runner widened the selection, before any device call, naming the extra flows', async () => {
        const { deps, lockFile, calls } = rig({ selected: ['recipes/decimalInput', 'recipes/versions'] });

        await expect(runLaneRun(deps, { ...request, locale: 'en-DE' })).rejects.toThrow(/recipes\/versions/u);

        expect(calls).toEqual([]);
        expect(existsSync(lockFile)).toBe(false);
    });

    it('runs --locale en-DE when the selection is exactly its flow, with or without the spine', async () => {
        for (const selected of [['recipes/decimalInput'], ['auth/loginFlow', 'recipes/decimalInput']]) {
            const { deps, calls } = rig({ selected });

            expect(await runLaneRun(deps, { ...request, locale: 'en-DE' })).toBe(0);
            expect(calls.some((entry) => entry.call === 'locale write sim-1 en-DE')).toBe(true);
        }
    });

    it('does not apply the en-DE rule to en-GB: a wide selection runs', async () => {
        const { deps } = rig({ selected: ['recipes/decimalInput', 'recipes/versions'] });

        expect(await runLaneRun(deps, { ...request, locale: 'en-GB' })).toBe(0);
    });

    it('refuses en-DE for a widened list that holds only the extra flows beside no allowed one', async () => {
        const { deps, calls } = rig({ selected: ['recipes/versions', 'recipes/rating'] });

        await expect(runLaneRun(deps, { ...request, locale: 'en-DE' })).rejects.toThrow(
            /recipes\/versions.*recipes\/rating/su,
        );
        expect(calls).toEqual([]);
    });

    it('makes no locale call when the text-size prepare fails, and still releases the lock', async () => {
        const { deps, lockFile, calls } = rig({ sizeReadFails: true });

        await expect(runLaneRun(deps, { ...request, locale: 'en-GB' })).rejects.toThrow(/size read failed/u);

        expect(calls.some((entry) => entry.call.startsWith('size read'))).toBe(true);
        expect(calls.filter((entry) => entry.call.startsWith('locale'))).toEqual([]);
        expect(existsSync(lockFile)).toBe(false);
    });

    it('fails the run, and releases the lock, when the reset does not read back as the default (AE5)', async () => {
        const { deps, lockFile } = rig({ resetSticks: true });

        expect(await runLaneRun(deps, { ...request, locale: 'en-GB' })).toBe(1);
        expect(existsSync(lockFile)).toBe(false);
    });
});

describe('a run that names no locale', () => {
    it('makes no locale call at all, and still counts against the rerun limit', async () => {
        const { deps, calls, bookkeeping } = rig();

        expect(await runLaneRun(deps, request)).toBe(0);

        expect(calls.filter((entry) => entry.call.startsWith('locale'))).toEqual([]);
        expect(bookkeeping).toEqual(['checkRerun', 'recordRerun', 'settleStamp']);
    });
});
