/**
 * Where an Android lane's emulator runs. The adapter keeps the content key, the build, the verification, the serial table and
 * the boot polling; a host does the boot, the install, the stop and the host facts (ADR-0088 §5). There are two: the local one
 * (an x86_64 emulator on this machine) and the Mac one (an arm64-v8a emulator over ssh).
 *
 * @pattern Bridge — {@link AndroidHost} is the implementor behind the Android adapter's abstraction
 */
import { cpus, loadavg } from 'node:os';

import type { LaneCost } from '@kitchensink/e2e-plan';
import type { Env } from '@kitchensink/e2e-plan/stampRun';
import { availableMemoryBytes } from '@kitchensink/e2e-plan/hostMemory';

import { consolePort } from './androidSerials.js';
import { notCollectedShots } from './shotFiles.js';
import {
    NEVER_LOST,
    type CommandPort,
    type HostFacts,
    type LaneSpec,
    type RunContext,
    type ShotLister,
} from './laneTypes.js';
import { helperInstallScript, maestroJarOf } from './maestroLocaleHelper.js';

export interface AndroidHost {
    /** The ABI of the emulators this host boots: the test app is built for it. */
    readonly abi: 'x86_64' | 'arm64-v8a';
    readonly laneCost: LaneCost;
    /** Where this host's flows write their screenshots. */
    readonly shots: ShotLister;
    hostFacts(): Promise<HostFacts>;
    /** Once per run, after the app is built and verified and before any lane: make the host ready and stage the APK. */
    prepare(run: RunContext, apk: string, key: string): Promise<void>;
    /** `adb -s <serial> ...` on the machine that holds the emulator. */
    adb(serial: string, ...args: string[]): Promise<{ readonly code: number; readonly stdout: string }>;
    /** Start the lane's emulator. Returns as soon as it is started, not when it has booted. */
    boot(lane: LaneSpec): Promise<void>;
    /** Install the staged APK. `detail` is the error text of a failed install, so the adapter can say why. */
    install(lane: LaneSpec): Promise<{ readonly ok: boolean; readonly detail: string }>;
    /** Install Maestro's own driver app on the serial from the pinned Maestro CLI's jar, and grant it `CHANGE_CONFIGURATION`. */
    installLocaleHelper(serial: string): Promise<void>;
    /** Stop an emulator whose boot never completed. */
    abort(lane: LaneSpec): Promise<void>;
    stop(lane: LaneSpec): Promise<void>;
    /**
     * The lane's run-mode environment. It may be asked at any time, including before the host is prepared, and must not
     * throw; it gives its full answer only once the host is prepared.
     */
    laneEnv(lane: LaneSpec): Readonly<Record<string, string>>;
    teardown(): Promise<void>;
    /**
     * Resolves with the reason when the host loses the tunnel its lanes need.
     * A host with no tunnel returns `NEVER_LOST`.
     */
    lost(): Promise<Error>;
}

export interface LocalAndroidHostOptions {
    readonly commands: CommandPort;
    readonly avd: string;
    /** `localMaestro.sh`, whose `local_maestro_ensure_avd` makes the AVD from the settings: the one place that does it here. */
    readonly localMaestro: string;
    /** The run's environment, with the Android toolchain in it. */
    readonly environment: Env;
    readonly apk: string;
    readonly laneCost: LaneCost;
}

/**
 * The emulator on THIS machine: x86_64, booted and killed through the command port. WSL only on request
 * (`LOCAL_MAESTRO_ANDROID_ON=wsl`): nested emulators crashed Windows twice.
 *
 * @sideEffect Boots and kills emulators.
 */
export function createLocalAndroidHost(options: LocalAndroidHostOptions): AndroidHost {
    const { commands } = options;
    const booted = new Map<string, number>();
    const adb: AndroidHost['adb'] = (serial, ...args) => commands.run('adb', ['-s', serial, ...args]);
    const abi = 'x86_64';

    return {
        abi,
        laneCost: options.laneCost,
        shots: notCollectedShots,
        // Async so a refusal rejects, as the port promises, instead of throwing before a promise exists.
        hostFacts: async (): Promise<HostFacts> => ({
            cpus: cpus().length,
            load1: loadavg()[0] ?? 0,
            memAvailable: availableMemoryBytes(),
        }),
        prepare: async () => {
            const made = await commands.run(
                'bash',
                ['-c', '. "$1" && local_maestro_ensure_avd', 'ensureAvd', options.localMaestro],
                { env: options.environment },
            );

            if (made.code !== 0) {
                // `local_maestro_fail` and the lane host script's `die` write to stderr, so the reason is there first.
                const reason = [made.stderr ?? '', made.stdout]
                    .map((text) => text.trim())
                    .filter(Boolean)
                    .join('\n');

                throw new Error(`maestro:lanes: could not make the lane AVD ${options.avd}: ${reason}`);
            }
        },
        adb,
        boot: (lane) => {
            const { pid } = commands.spawnDetached(
                'emulator',
                [
                    '-avd',
                    options.avd,
                    '-port',
                    consolePort(lane.device),
                    '-read-only',
                    '-no-snapshot',
                    '-no-window',
                    '-no-audio',
                    '-no-boot-anim',
                    '-gpu',
                    'swiftshader_indirect',
                ],
                `${lane.stateDir}/emulator.log`,
            );
            booted.set(lane.device, pid);

            return Promise.resolve();
        },
        install: async (lane) => {
            const result = await adb(lane.device, 'install', '-r', options.apk);

            return { ok: result.code === 0, detail: result.code === 0 ? '' : result.stdout.trim() };
        },
        installLocaleHelper: async (serial) => {
            // The Maestro the lanes run is the one the run environment puts first on PATH (the pinned CLI), so its jar is
            // the one that holds the driver app of the same version.
            const found = await commands.run('bash', ['-c', 'readlink -f "$(command -v maestro)"'], {
                env: options.environment,
            });
            const bin = found.stdout.trim();

            if (found.code !== 0 || bin === '') {
                throw new Error(`locale: no maestro on PATH to take the helper app from, for ${serial}`);
            }

            const result = await commands.run('bash', ['-c', helperInstallScript(maestroJarOf(bin), serial)], {
                env: options.environment,
            });

            if (result.code !== 0) {
                const detail = `${result.stdout}\n${result.stderr ?? ''}`.trim();

                throw new Error(`locale: installing the Maestro helper on ${serial} failed: ${detail}`);
            }
        },
        abort: (lane) => {
            const pid = booted.get(lane.device);

            if (pid !== undefined) {
                commands.killGroup(pid);
                booted.delete(lane.device);
            }

            return Promise.resolve();
        },
        stop: async (lane) => {
            const pid = booted.get(lane.device);

            if (pid === undefined) {
                return;
            }

            await adb(lane.device, 'emu', 'kill');
            commands.killGroup(pid);
            booted.delete(lane.device);
        },
        laneEnv: (lane) => ({
            ANDROID_SERIAL: lane.device,
            MAESTRO_ANDROID_APK: options.apk,
            MAESTRO_SKIP_INSTALL: '1',
        }),
        teardown: () => Promise.resolve(),
        lost: () => NEVER_LOST,
    };
}
