import { setImmediate } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { createAndroidAdapter } from '../androidAdapter.js';
import type { AndroidHost } from '../androidHost.js';
import { NEVER_LOST, type CommandPort, type LaneSpec } from '../laneTypes.js';

const lane: LaneSpec = {
    platform: 'android',
    index: 1,
    count: 1,
    device: 'emulator-5556',
    driverPort: 7001,
    stateDir: '/state/lanes/android-1',
    fixtureEnvFile: '/state/lanes/android-1/fixture.env',
};

interface Rig {
    readonly adapter: ReturnType<typeof createAndroidAdapter>;
    readonly hostCalls: string[];
    readonly envs: Record<string, string | undefined>[];
    readonly commands: string[];
}

/** An adapter over a recording host and a recording command port: what the adapter keeps and what it hands the host. */
function rig(
    abi: 'x86_64' | 'arm64-v8a',
    manifest = 'contentKey=k1\n',
    lost: Promise<Error> = NEVER_LOST,
    screen = { size: 'Physical size: 640x1136\n', density: 'Physical density: 320\n' },
): Rig {
    const hostCalls: string[] = [];
    const envs: Record<string, string | undefined>[] = [];
    const commands: string[] = [];
    let polls = 0;
    const host: AndroidHost = {
        abi,
        laneCost: { cpus: 5.5, memBytes: 5.5 * 1024 ** 3 },
        shots: { nowMs: () => Promise.resolve(0), between: () => Promise.resolve([]) },
        hostFacts: () => Promise.resolve({ cpus: 10, load1: 0, memAvailable: 1 }),
        prepare: (run, apk, key) => {
            hostCalls.push(`prepare ${run.runId} ${apk} ${key}`);

            return Promise.resolve();
        },
        adb: (serial, ...args) => {
            hostCalls.push(`adb ${serial} ${args.join(' ')}`);
            polls += args.includes('sys.boot_completed') ? 1 : 0;

            const line = args.join(' ');
            const wm = line.endsWith('wm size')
                ? screen.size
                : line.endsWith('wm density')
                  ? screen.density
                  : undefined;

            return Promise.resolve({
                code: 0,
                stdout: wm ?? (args.includes('sys.boot_completed') && polls >= 2 ? '1\n' : ''),
            });
        },
        installLocaleHelper: () => Promise.resolve(),
        boot: (l) => {
            hostCalls.push(`boot ${l.device}`);

            return Promise.resolve();
        },
        install: (l) => {
            hostCalls.push(`install ${l.device}`);

            return Promise.resolve({ ok: true, detail: '' });
        },
        abort: (l) => {
            hostCalls.push(`abort ${l.device}`);

            return Promise.resolve();
        },
        stop: (l) => {
            hostCalls.push(`stop ${l.device}`);

            return Promise.resolve();
        },
        laneEnv: (l) => ({ ANDROID_SERIAL: l.device, FROM_HOST: '1' }),
        teardown: () => {
            hostCalls.push('teardown');

            return Promise.resolve();
        },
        lost: () => lost,
    };
    const port: CommandPort = {
        run: (command, args, options) => {
            commands.push([command, ...args].join(' '));
            envs.push({ ...(options?.env ?? {}) });

            return Promise.resolve({ code: 0, stdout: args.includes('content-key') ? 'k1\n' : '' });
        },
        spawnDetached: () => ({ pid: 1 }),
        killGroup: () => undefined,
        sleep: () => Promise.resolve(),
        readFile: () => manifest,
    };
    const adapter = createAndroidAdapter({
        repoRoot: '/repo',
        device: 'phone-320x568',
        avd: {
            name: 'ks_size_320x568',
            config: ['hw.lcd.width=640', 'hw.lcd.height=1136', 'hw.lcd.density=320'],
        },
        log: (line) => {
            hostCalls.push(`log ${line}`);
        },
        localMaestro: '/repo/packages/tools/local-sandbox/bin/localMaestro.sh',
        recipeOrigin: 'http://localhost:3000',
        identityOrigin: 'http://localhost:3001',
        foodOrigin: 'http://localhost:3002',
        publishableKey: 'pk_test_fake',
        commands: port,
        bootTimeoutMs: 60_000,
        environment: {},
        host,
    });

    return { adapter, hostCalls, envs, commands };
}

describe('the Android adapter over an injected host', () => {
    it('asks the host for the facts, the cost and the lane environment', async () => {
        const { adapter } = rig('arm64-v8a');

        expect(adapter.laneCost.cpus).toBe(5.5);
        await expect(adapter.hostFacts()).resolves.toMatchObject({ cpus: 10 });
        expect(adapter.laneEnv(lane)).toEqual({ ANDROID_SERIAL: 'emulator-5556', FROM_HOST: '1' });
    });

    it('hands the host ABI to the content key, the build and the verification, so the three agree', async () => {
        const { adapter, envs, commands } = rig('arm64-v8a', 'contentKey=other\n');
        await adapter.prepareHost({ runId: 'r', stateDir: '/state', repoRoot: '/repo' });

        for (const step of ['content-key android', 'buildTestApp.sh android', 'verify-manifest']) {
            const at = commands.findIndex((c) => c.includes(step));

            expect(at, step).toBeGreaterThanOrEqual(0);
            expect(envs[at]?.['TEST_APP_ANDROID_ABIS'], step).toBe('arm64-v8a');
        }
    });

    it('prepares the host with the run, the APK path and the content key, after the app is verified', async () => {
        const { adapter, hostCalls, commands } = rig('arm64-v8a');
        await adapter.prepareHost({ runId: 'r', stateDir: '/state', repoRoot: '/repo' });

        expect(commands.some((c) => c.includes('verify-manifest'))).toBe(true);
        expect(hostCalls).toEqual(['prepare r /repo/packages/apps/commise/mobile/dist-testApp/android/app.apk k1']);
    });

    it('boots through the host, polls boot through the host, then installs through the host', async () => {
        const { adapter, hostCalls } = rig('arm64-v8a');
        await adapter.startDevice(lane);

        expect(hostCalls[0]).toBe('adb emulator-5556 get-state');
        expect(hostCalls).toContain('boot emulator-5556');
        expect(hostCalls.filter((c) => c.includes('sys.boot_completed')).length).toBeGreaterThanOrEqual(2);
        expect(hostCalls[hostCalls.length - 1]).toBe('install emulator-5556');
        expect(hostCalls.indexOf('boot emulator-5556')).toBeLessThan(hostCalls.indexOf('install emulator-5556'));
    });

    it('stops and tears down through the host', async () => {
        const { adapter, hostCalls } = rig('arm64-v8a');
        await adapter.startDevice(lane);
        await adapter.stopDevice(lane);
        await adapter.teardownHost();

        expect(hostCalls).toContain('stop emulator-5556');
        expect(hostCalls[hostCalls.length - 1]).toBe('teardown');
    });

    it("answers its host's loss as its own, so a lost tunnel reaches the run", async () => {
        const loss = new Error('the tunnel ssh exited with code 255 during the run');
        const { adapter } = rig('arm64-v8a', 'contentKey=k1\n', Promise.resolve(loss));

        await expect(adapter.lost()).resolves.toBe(loss);
    });

    it("hands on its host's loss as it is, settled as soon as it happens", async () => {
        // A loss that already happened is settled when it is asked for (see DeviceAdapter.lost).
        const loss = new Error('the tunnel ssh exited with code 255 during the run');
        const { adapter } = rig('arm64-v8a', 'contentKey=k1\n', Promise.resolve(loss));

        await expect(Promise.race([adapter.lost(), setImmediate()])).resolves.toBe(loss);
    });
});

describe('the readback of a booted emulator', () => {
    const size = 'Physical size: 640x1136\n';
    const density = 'Physical density: 320\n';

    it('logs the class asked for and what the device reports, then installs', async () => {
        const { adapter, hostCalls } = rig('arm64-v8a');
        await adapter.startDevice(lane);

        expect(hostCalls).toContain(
            'log emulator-5556: android class phone-320x568, the device reports 640x1136 at density 320',
        );
        expect(hostCalls[hostCalls.length - 1]).toBe('install emulator-5556');
    });

    it.each([
        ['another size', { size: 'Physical size: 720x1600\n', density }],
        ['another density', { size, density: 'Physical density: 280\n' }],
        ['an override size', { size: `${size}Override size: 720x1600\n`, density }],
        ['an override density', { size, density: `${density}Override density: 280\n` }],
        ['no answer', { size: '', density: '' }],
    ])('fails the lane on %s, before the app is installed', async (_label, screen) => {
        const { adapter, hostCalls } = rig('arm64-v8a', undefined, undefined, screen);

        await expect(adapter.startDevice(lane)).rejects.toThrow(/phone-320x568/u);
        expect(hostCalls).not.toContain('install emulator-5556');
    });
});
