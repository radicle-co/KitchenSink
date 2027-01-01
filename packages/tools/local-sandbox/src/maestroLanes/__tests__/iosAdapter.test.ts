import { setImmediate } from 'node:timers/promises';

import { describe, expect, it } from 'vitest';

import { IosAdapter, type IosShell } from '../iosAdapter.js';
import { slotPlanOf } from '../slotPlan.js';
import type { IosDevice } from '../iosLane.js';

const MANIFEST = [
    'platform=ios',
    'contentKey=abc',
    'recipeOrigin=http://localhost:13000',
    'foodOrigin=http://localhost:13002',
    'identityOrigin=http://localhost:13001',
].join('\n');

const FACTS = 'ncpu 14\nmemsize 100\nloadavg { 1.5 1 1 }\nSystem-wide memory free percentage: 50%\n';

interface Recorder {
    readonly shell: IosShell;
    readonly commands: string[];
    readonly tunnels: string[][];
    readonly files: Map<string, string>;
    stopped: number;
    exitTunnel(code: number): void;
}

/** A shell whose answers are scripted by the command line it is asked to run. */
function makeShell(answers: Record<string, string> = {}): Recorder {
    let exitTunnel: (code: number) => void = () => undefined;
    const exited = new Promise<number>((resolve) => {
        exitTunnel = resolve;
    });
    const recorder: Recorder = {
        commands: [],
        tunnels: [],
        files: new Map(),
        stopped: 0,
        exitTunnel: (code) => exitTunnel(code),
        shell: {
            run: (command, args) => {
                const line = [command, ...args].join(' ');
                recorder.commands.push(line);
                const hit = Object.entries({ 'printenv HOME': '/Users/x\n', '/health': '200', ...answers }).find(
                    ([needle]) => line.includes(needle),
                );

                return Promise.resolve(hit === undefined ? '' : hit[1]);
            },
            background: (command, args) => {
                recorder.tunnels.push([command, ...args]);

                return {
                    stop: () => {
                        recorder.stopped += 1;

                        return Promise.resolve();
                    },
                    exited,
                };
            },
            writeFile: (file, content) => {
                recorder.files.set(file, content);

                return Promise.resolve();
            },
            linkFile: () => Promise.resolve(),
        },
    };

    return recorder;
}

/**
 * REWRITTEN 2026-11-19 (LS-PORT, TEST-CHANGE decisions/0044): the adapter takes the host ports the running stack
 * publishes, three different ones, so a swap of two services fails. The old settings origins are gone.
 */
const HOST_PORTS = { recipes: 3110, identity: 3111, food: 3112 };

const options = (
    shell: IosShell,
    env: Record<string, string | undefined> = { LOCAL_MAESTRO_IOS_HOST: 'me@mac' },
    hostPorts = HOST_PORTS,
    device: IosDevice = 'iphone',
) => ({
    device,
    log: () => undefined,
    shell,
    env,
    repoRoot: '/repo',
    hostPorts,
    slot: slotPlanOf('ios'),
});

describe('IosAdapter', () => {
    it('is capped at five lanes', () => {
        expect(new IosAdapter(options(makeShell().shell)).maxLanes).toBe(5);
    });

    it('costs a lane what the 2026-11-08 three-lane run measured: peak 2.05 GiB and under one cpu busy', () => {
        // Measured on the Mac with maestro:macUsage over 3 lanes and 49 minutes: mean 0.5 to 0.6 cpus per lane with a
        // one-cpu burst, peak resident 1.74 to 2.05 GiB per lane (the Simulator, its XCTest driver and the Maestro JVM).
        const { cpus, memBytes } = new IosAdapter(options(makeShell().shell)).laneCost;
        expect(cpus).toBe(1);
        expect(memBytes).toBe(Math.round(2.1 * 1024 ** 3));
    });

    it('names an iPad lane device and sends the iPad class to the Mac, always explicitly', async () => {
        const adapter = (device: IosDevice, recorder: Recorder) =>
            new IosAdapter(options(recorder.shell, undefined, HOST_PORTS, device));
        expect(adapter('ipad', makeShell()).deviceFor(2)).toBe('ks-maestro-ipad-2');
        expect(adapter('iphone', makeShell()).deviceFor(2)).toBe('ks-maestro-lane-2');

        for (const device of ['iphone', 'ipad'] as const) {
            const recorder = makeShell({
                'content-key': 'abc\n',
                'testApp.manifest': MANIFEST,
                'ensure 2': 'UDID-2\n',
            });
            const lanes = adapter(device, recorder);
            await lanes.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
            await lanes.startDevice({
                platform: 'ios',
                index: 2,
                count: 2,
                device: lanes.deviceFor(2),
                driverPort: 7002,
                stateDir: '/s/lanes/ios-2',
                fixtureEnvFile: '/s/lanes/ios-2/fixture.env',
            });
            expect(recorder.commands.join('\n')).toContain(`laneHost.sh ensure 2 ${device}`);
        }
    });

    it('costs an iPad lane what the 2026-11-15 runs measured: peak 2.10 GiB and under one cpu busy', () => {
        // Measured with maestro:macUsage ipad: mean 0.4 to 0.6 cpus per lane, peak resident 1.87 to 2.10 GiB, over a
        // one-lane run and a two-lane run on the Mac.
        const { cpus, memBytes } = new IosAdapter(options(makeShell().shell, undefined, HOST_PORTS, 'ipad')).laneCost;
        expect(cpus).toBe(1);
        expect(memBytes).toBe(Math.round(2.2 * 1024 ** 3));
    });

    it('refuses to be built without a Mac host', () => {
        expect(() => new IosAdapter(options(makeShell().shell, {}))).toThrow(/LOCAL_MAESTRO_IOS_HOST/);
    });

    it('names a lane device by its lane, purely', () => {
        const adapter = new IosAdapter(options(makeShell().shell));
        expect(adapter.deviceFor(2)).toBe('ks-maestro-lane-2');
        expect(() => adapter.deviceFor(6)).toThrow();
    });

    it('reads host facts over ssh and parses them', async () => {
        const adapter = new IosAdapter(options(makeShell({ 'laneHost.sh facts': FACTS }).shell));
        await expect(adapter.hostFacts()).resolves.toEqual({ cpus: 14, load1: 1.5, memAvailable: 40 });
    });

    it('refuses the host when the app for this tree is missing or stale, and never builds it itself', async () => {
        const shell: IosShell = {
            ...makeShell().shell,
            run: (_command, args) => {
                if (args.includes('check')) {
                    return Promise.reject(
                        new Error('buildIosApp: no test app for key abc. Build it: buildIosApp.sh build abc'),
                    );
                }

                return Promise.resolve(args.includes('content-key') ? 'abc\n' : '');
            },
        };
        const adapter = new IosAdapter(options(shell));
        await expect(adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' })).rejects.toThrow(
            /Build it/,
        );
    });

    // Rewritten on purpose (CL-MACLOCK): the iOS app folder is ksIos/apps/ios/<key> now.
    it('hands the build script the app folder MacSession states, so the script builds no Mac path of its own', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        await new IosAdapter(options(recorder.shell)).prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });

        expect(recorder.commands.some((line) => /buildIosApp\.sh check abc ksIos\/apps\/ios\/abc$/u.test(line))).toBe(
            true,
        );
    });

    it('tunnels the origin ports the app was built with, back to the local services', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        const adapter = new IosAdapter(options(recorder.shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        const tunnel = recorder.tunnels[0]?.join(' ') ?? '';
        expect(tunnel).toContain('-R 13000:localhost:3110');
        expect(tunnel).toContain('-R 13001:localhost:3111');
        expect(tunnel).toContain('-R 13002:localhost:3112');
    });

    it('tunnels to the host ports the stack publishes when they have moved, and to no default port', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        const moved = { recipes: 3210, identity: 3211, food: 3212 };
        const adapter = new IosAdapter(options(recorder.shell, { LOCAL_MAESTRO_IOS_HOST: 'me@mac' }, moved));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        const tunnel = recorder.tunnels[0]?.join(' ') ?? '';
        expect(tunnel).toContain('-R 13000:localhost:3210');
        expect(tunnel).toContain('-R 13001:localhost:3211');
        expect(tunnel).toContain('-R 13002:localhost:3212');
        expect(tunnel).not.toContain('localhost:3000');
    });

    it('gives a lane its own simulator, boots it fresh and installs the checked app', async () => {
        const recorder = makeShell({
            'content-key': 'abc\n',
            'testApp.manifest': MANIFEST,
            'laneHost.sh ensure 2': 'UDID-2\n',
        });
        const adapter = new IosAdapter(options(recorder.shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        await adapter.startDevice({
            platform: 'ios',
            index: 2,
            count: 2,
            device: adapter.deviceFor(2),
            driverPort: 7002,
            stateDir: '/s/lanes/ios-2',
            fixtureEnvFile: '/s/lanes/ios-2/fixture.env',
        });
        const joined = recorder.commands.join('\n');
        expect(joined).toContain('laneHost.sh ensure 2 iphone');
        expect(joined).toContain('laneHost.sh erase UDID-2');
        expect(joined).toContain('laneHost.sh boot UDID-2');
        // A Simulator that kept a killed run's locale or app data must be erased BEFORE it boots, never after.
        expect(joined.indexOf('laneHost.sh erase UDID-2')).toBeLessThan(joined.indexOf('laneHost.sh boot UDID-2'));
        // Rewritten on purpose (CL-MACLOCK): the iOS app folder is ksIos/apps/ios/<key> now.
        expect(joined).toContain('laneHost.sh install UDID-2 ksIos/apps/ios/abc');
    });

    it('hands its text-size driver the lane UDID once the lane has started, and refuses before', async () => {
        const recorder = makeShell({
            'content-key': 'abc\n',
            'testApp.manifest': MANIFEST,
            'laneHost.sh ensure 2': 'UDID-2\n',
        });
        const adapter = new IosAdapter(options(recorder.shell));
        const lane = {
            platform: 'ios',
            index: 2,
            count: 2,
            device: adapter.deviceFor(2),
            driverPort: 7002,
            stateDir: '/s/lanes/ios-2',
            fixtureEnvFile: '/s/lanes/ios-2/fixture.env',
        } as const;

        expect(adapter.textSize.platform).toBe('ios');
        expect(() => adapter.textSize.deviceIdOf(lane)).toThrow(/not started/u);
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        await adapter.startDevice(lane);
        expect(adapter.textSize.deviceIdOf(lane)).toBe('UDID-2');
    });

    it('switches password AutoFill off on the booted Simulator through the runner own function, through the shims', async () => {
        const calls: { line: string; env: Record<string, string> | undefined }[] = [];
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST, 'ensure 1': 'UDID-1\n' });
        const shell: IosShell = {
            ...recorder.shell,
            run: (command, args, env) => {
                calls.push({ line: [command, ...args].join(' '), env: env as Record<string, string> | undefined });

                return recorder.shell.run(command, args, env);
            },
        };
        const adapter = new IosAdapter(options(shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        await adapter.startDevice({
            platform: 'ios',
            index: 1,
            count: 1,
            device: adapter.deviceFor(1),
            driverPort: 7001,
            stateDir: '/s/lanes/ios-1',
            fixtureEnvFile: '/s/lanes/ios-1/fixture.env',
        });
        const call = calls.find((c) => c.line.includes('maestro_disable_password_autofill_ios'));
        expect(call?.line).toContain('/repo/packages/apps/commise/mobile/tests/e2e/runMaestroFlows.sh');
        expect(call?.env?.['MAESTRO_IOS_UDID']).toBe('UDID-1');
        expect(call?.env?.['PATH']?.startsWith('/s/shims:')).toBe(true);
    });

    it('switches the Apple Intelligence banner off after the AutoFill step (its reboot comes first) and before any flow', async () => {
        const calls: string[] = [];
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST, 'ensure 1': 'UDID-1\n' });
        const shell: IosShell = {
            ...recorder.shell,
            run: (command, args, env) => {
                calls.push([command, ...args].join(' '));

                return recorder.shell.run(command, args, env);
            },
        };
        const adapter = new IosAdapter(options(shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        await adapter.startDevice({
            platform: 'ios',
            index: 1,
            count: 1,
            device: adapter.deviceFor(1),
            driverPort: 7001,
            stateDir: '/s/lanes/ios-1',
            fixtureEnvFile: '/s/lanes/ios-1/fixture.env',
        });
        const setup = calls.find((c) => c.includes('maestro_disable_apple_intelligence_banner_ios')) ?? '';

        // One `&&` chain: the banner step runs only after AutoFill's shutdown and reboot succeed.
        expect(setup).toMatch(
            /maestro_disable_password_autofill_ios && maestro_disable_apple_intelligence_banner_ios/u,
        );
    });

    it('hands the runner the lane Simulator, skips its own install and puts the shims first on PATH', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST, 'ensure 1': 'UDID-1\n' });
        const adapter = new IosAdapter(options(recorder.shell, { LOCAL_MAESTRO_IOS_HOST: 'me@mac', PATH: '/usr/bin' }));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        const lane = {
            platform: 'ios' as const,
            index: 1,
            count: 1,
            device: adapter.deviceFor(1),
            driverPort: 7001,
            stateDir: '/s/lanes/ios-1',
            fixtureEnvFile: '/s/lanes/ios-1/fixture.env',
        };
        await adapter.startDevice(lane);
        const env = adapter.laneEnv(lane);
        expect(env['MAESTRO_IOS_UDID']).toBe('UDID-1');
        expect(env['MAESTRO_SKIP_INSTALL']).toBe('1');
        expect(env['PATH']?.startsWith('/s/shims:')).toBe(true);
        expect(env['KS_MAC_LANE_HOME']).toContain('lane1');
    });

    it('answers an empty environment for a lane that has not started, because the orchestrator asks while provisioning users', () => {
        const adapter = new IosAdapter(options(makeShell().shell));
        const lane = {
            platform: 'ios' as const,
            index: 1,
            count: 1,
            device: adapter.deviceFor(1),
            driverPort: 7001,
            stateDir: '/s/lanes/ios-1',
            fixtureEnvFile: '/s/lanes/ios-1/fixture.env',
        };
        expect(adapter.laneEnv(lane)).toEqual({});
    });

    it('keeps the ssh control socket path short enough for a unix socket, however long the state folder is', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        const adapter = new IosAdapter(options(recorder.shell));
        const stateDir = `/home/brandon/.local/state/kitchensink/localMaestro/${'run-'.repeat(12)}`;
        await adapter.prepareHost({ runId: 'r', stateDir, repoRoot: '/repo' });
        const config = recorder.files.get(`${stateDir}/ssh.conf`) ?? '';
        const controlPath = /ControlPath (\S+)/.exec(config)?.[1] ?? '';
        // ssh replaces %C with a 40 character hash; a unix socket path may hold at most 103 characters.
        expect(controlPath.replace('%C', 'x'.repeat(40)).length).toBeLessThanOrEqual(103);
    });

    it('stops the tunnel on teardown', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        const adapter = new IosAdapter(options(recorder.shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        await adapter.teardownHost();
        expect(recorder.stopped).toBe(1);
    });

    it('answers the loss of its tunnel, so the run learns of it', async () => {
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        const adapter = new IosAdapter(options(recorder.shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        recorder.exitTunnel(255);

        await expect(adapter.lost()).resolves.toEqual(new Error('the tunnel ssh exited with code 255 during the run'));
    });

    it('has its loss settled as soon as the tunnel exits', async () => {
        // A loss that already happened is settled when it is asked for (see DeviceAdapter.lost).
        const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
        const adapter = new IosAdapter(options(recorder.shell));
        await adapter.prepareHost({ runId: 'r', stateDir: '/s', repoRoot: '/repo' });
        recorder.exitTunnel(255);

        await expect(Promise.race([adapter.lost(), setImmediate()])).resolves.toEqual(
            new Error('the tunnel ssh exited with code 255 during the run'),
        );
    });
    describe('preflight', () => {
        const run = { runId: 'r', stateDir: '/s', repoRoot: '/repo' };
        const isCheck = (line: string): boolean => /buildIosApp\.sh check abc /u.test(line);
        const isContentKey = (line: string): boolean => /buildIosApp\.sh content-key/u.test(line);

        it('checks the built app for the content key and opens no tunnel', async () => {
            const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
            await new IosAdapter(options(recorder.shell)).preflight(run);

            expect(recorder.commands.filter(isCheck)).toHaveLength(1);
            expect(recorder.tunnels).toEqual([]);
        });

        it("refuses with the script's own words when no app is built for the key, and opens no tunnel", async () => {
            const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
            const refusing: IosShell = {
                ...recorder.shell,
                run: (command, args) =>
                    args.includes('check')
                        ? Promise.reject(
                              new Error('buildIosApp: no test app for key abc. Build it: buildIosApp.sh build abc'),
                          )
                        : recorder.shell.run(command, args),
            };

            await expect(new IosAdapter(options(refusing)).preflight(run)).rejects.toThrow('no test app for key abc');
            expect(recorder.tunnels).toEqual([]);
        });

        it('leaves prepareHost to open the tunnel, with no second key or check', async () => {
            const recorder = makeShell({ 'content-key': 'abc\n', 'testApp.manifest': MANIFEST });
            const adapter = new IosAdapter(options(recorder.shell));

            await adapter.preflight(run);
            await adapter.prepareHost(run);

            expect(recorder.commands.filter(isContentKey)).toHaveLength(1);
            expect(recorder.commands.filter(isCheck)).toHaveLength(1);
            expect(recorder.tunnels).toHaveLength(1);
        });
    });
});

describe('IosAdapter and a Simulator class of its own', () => {
    const run = { runId: 'r', stateDir: '/s', repoRoot: '/repo' };
    const answers = { 'content-key': 'abc\n', 'testApp.manifest': MANIFEST, 'ensure 1': 'UDID-1\n' };
    const lane = {
        platform: 'ios' as const,
        index: 1,
        count: 1,
        device: 'ks-maestro-se-1',
        driverPort: 7001,
        stateDir: '/s/lanes/ios-1',
        fixtureEnvFile: '/s/lanes/ios-1/fixture.env',
    };

    async function started(device: IosDevice, extra: Record<string, string> = {}) {
        const recorder = makeShell({ ...answers, ...extra });
        const logged: string[] = [];
        const lanes = new IosAdapter({
            ...options(recorder.shell, undefined, HOST_PORTS, device),
            log: (line) => logged.push(line),
        });
        await lanes.prepareHost(run);
        await lanes.startDevice(lane);

        return { recorder, logged, lanes, sent: () => recorder.commands.join('\n') };
    }

    it('logs the class asked for and the device type the Simulator reports', async () => {
        const { logged, sent } = await started('iphone-se', { 'check-type': 'type.se\n' });

        expect(sent()).toContain('laneHost.sh check-type UDID-1 iphone-se');
        expect(logged).toEqual(['ks-maestro-se-1: ios class iphone-se, the device reports type.se']);
    });

    it('deletes the Simulators of its own class at teardown, and closes the session', async () => {
        const { recorder, lanes, sent } = await started('iphone-se');
        await lanes.teardownHost();

        expect(sent()).toContain('laneHost.sh delete-class iphone-se');
        expect(recorder.stopped).toBe(1);
    });

    it.each(['iphone', 'ipad'] as const)('never deletes the shared %s Simulators', async (device) => {
        const { lanes, sent } = await started(device);
        await lanes.teardownHost();

        expect(sent()).not.toContain('delete-class');
    });

    it('deletes nothing when the run made no Simulator', async () => {
        const recorder = makeShell(answers);
        const lanes = new IosAdapter(options(recorder.shell, undefined, HOST_PORTS, 'iphone-se'));
        await lanes.prepareHost(run);
        await lanes.teardownHost();

        expect(recorder.commands.join('\n')).not.toContain('delete-class');
    });

    /** The recorder's shell, rejecting every command that holds `failing`. */
    const rejecting = (recorder: Recorder, failing: string): IosShell => ({
        ...recorder.shell,
        run: (command, args, env) => {
            if (args.join(' ').includes(failing)) {
                return Promise.reject(new Error(`${failing} failed`));
            }

            return recorder.shell.run(command, args, env);
        },
    });

    it('deletes a class whose first Simulator was only half made', async () => {
        const recorder = makeShell(answers);
        const lanes = new IosAdapter(options(rejecting(recorder, 'ensure 1'), undefined, HOST_PORTS, 'iphone-se'));
        await lanes.prepareHost(run);
        await expect(lanes.startDevice(lane)).rejects.toThrow('ensure 1 failed');
        await lanes.teardownHost();

        expect(recorder.commands.join('\n')).toContain('laneHost.sh delete-class iphone-se');
    });

    it('neither erases, boots nor installs a Simulator of another type', async () => {
        const recorder = makeShell(answers);
        const lanes = new IosAdapter(options(rejecting(recorder, 'check-type'), undefined, HOST_PORTS, 'iphone-se'));
        await lanes.prepareHost(run);

        await expect(lanes.startDevice(lane)).rejects.toThrow('check-type failed');
        expect(recorder.commands.join('\n')).not.toMatch(/laneHost\.sh (erase|boot|install)/u);
    });

    it('closes the session even when the delete fails, and reports the failure', async () => {
        const recorder = makeShell(answers);
        const shell: IosShell = {
            ...recorder.shell,
            run: (command, args, env) =>
                args.join(' ').includes('delete-class')
                    ? Promise.reject(new Error('delete failed'))
                    : recorder.shell.run(command, args, env),
        };
        const lanes = new IosAdapter(options(shell, undefined, HOST_PORTS, 'iphone-se'));
        await lanes.prepareHost(run);
        await lanes.startDevice(lane);

        await expect(lanes.teardownHost()).rejects.toThrow('delete failed');
        expect(recorder.stopped).toBe(1);
    });
});
