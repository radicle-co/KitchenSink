/**
 * The Android lane device: one emulator per lane, booted by the lane and never adopted, driving the embedded-bundle
 * Release test app (`buildTestApp.sh android`) built against the local services' loopback origins.
 *
 * The embedded build removes Metro from a lane: no launch race on a cold bundle, no debug-only Tamagui warning toast,
 * and one binary for every lane, of the shape CI and iOS drive. It is rebuilt only when turbo's content key for it
 * changes, and every run verifies its manifest against the origins this run expects before any lane installs it.
 *
 * @pattern Strategy — the Android {@link DeviceAdapter}
 * @pattern Adapter over the Android emulator, adb and `buildTestApp.sh`, behind the injected {@link CommandPort}
 */
import path from 'node:path';

import type { LaneCost } from '@kitchensink/e2e-plan';
import { laneCosts } from '@kitchensink/e2e-plan/laneCosts';
import type { Env } from '@kitchensink/e2e-plan/stampRun';

import { screenReadback, type AndroidAvd, type AndroidDevice } from './androidDevice.js';
import { createLocalAndroidHost, type AndroidHost } from './androidHost.js';
import { ANDROID_LANE_SERIALS } from './androidSerials.js';
import { createAndroidLocaleDriver } from './androidLocale.js';
import { createAndroidTextSizeDriver } from './androidTextSize.js';
import type { CommandPort, DeviceAdapter, LaneSpec, RunContext } from './laneTypes.js';

/** What one Android lane costs the host at its peak; the measurement is recorded beside the figure in `laneCosts.ts`. */
export const ANDROID_LANE_COST: LaneCost = laneCosts.android;

const BOOT_POLL_MS = 2_000;

export interface AndroidAdapterOptions {
    readonly repoRoot: string;
    /** The class of the run's lanes, and the AVD it boots. */
    readonly device: AndroidDevice;
    readonly avd: AndroidAvd;
    /** Where the lane says which device it got. */
    readonly log: (line: string) => void;
    /** `localMaestro.sh`: this machine's host makes its AVD with the function there, from the settings. */
    readonly localMaestro: string;
    /** The origins and key the app is built with: the local services, on loopback. */
    readonly recipeOrigin: string;
    readonly identityOrigin: string;
    readonly foodOrigin: string;
    readonly publishableKey: string;
    readonly commands: CommandPort;
    readonly bootTimeoutMs: number;
    /** The run's environment, with the Android toolchain in it: the app is built in this, never in the process's own. */
    readonly environment: Env;
    /** Where the emulators run. Omitted: this machine (x86_64). The Mac host is `createMacAndroidHost`. */
    readonly host?: AndroidHost;
}

/**
 * The Android {@link DeviceAdapter}.
 *
 * @sideEffect The returned adapter boots and kills emulators, installs the app, and may build it.
 */
export function createAndroidAdapter(options: AndroidAdapterOptions): DeviceAdapter {
    const { commands } = options;
    const mobileDir = path.join(options.repoRoot, 'packages/apps/commise/mobile');
    const apk = path.join(mobileDir, 'dist-testApp/android/app.apk');
    const manifest = path.join(mobileDir, 'dist-testApp/android/testApp.manifest');
    const script = path.join(mobileDir, 'scripts/buildTestApp.sh');
    const host =
        options.host ??
        createLocalAndroidHost({
            commands,
            avd: options.avd.name,
            localMaestro: options.localMaestro,
            environment: options.environment,
            apk,
            laneCost: ANDROID_LANE_COST,
        });
    const buildEnv: Env = {
        ...options.environment,
        // The ABI the host's emulators run: the content key, the build and the verification all read it, so they agree.
        TEST_APP_ANDROID_ABIS: host.abi,
        EXPO_PUBLIC_RECIPE_API_URL: options.recipeOrigin,
        EXPO_PUBLIC_IDENTITY_API_URL: options.identityOrigin,
        EXPO_PUBLIC_FOOD_API_URL: options.foodOrigin,
        EXPO_PUBLIC_IDP_PUBLISHABLE_KEY: options.publishableKey,
        TEST_APP_CACHE_EPOCH: options.environment['TEST_APP_CACHE_EPOCH'] ?? '1',
    };

    const deviceFor = (index: number): string => {
        const serial = ANDROID_LANE_SERIALS[index - 1];

        if (!Number.isInteger(index) || serial === undefined) {
            throw new Error(
                `maestro:lanes: Android has no emulator for lane ${index} (the table holds ${ANDROID_LANE_SERIALS.length})`,
            );
        }

        return serial;
    };

    return {
        platform: 'android',
        laneCost: host.laneCost,
        textSize: createAndroidTextSizeDriver((serial, ...args) => host.adb(serial, ...args)),
        locale: createAndroidLocaleDriver({
            adb: (serial, ...args) => host.adb(serial, ...args),
            installHelper: (serial) => host.installLocaleHelper(serial),
        }),
        shots: host.shots,
        maxLanes: ANDROID_LANE_SERIALS.length,
        hostFacts: () => host.hostFacts(),
        prepareHost: async (run: RunContext) => {
            const keyed = await commands.run('bash', [script, 'content-key', 'android'], {
                env: buildEnv,
                cwd: options.repoRoot,
            });
            const key = keyed.stdout.trim();

            if (keyed.code !== 0 || key === '') {
                throw new Error('maestro:lanes: could not compute the Android test app content key');
            }

            const builtKey = /^contentKey=(.*)$/mu.exec(commands.readFile(manifest) ?? '')?.[1];

            if (builtKey !== key) {
                const built = await commands.run('bash', [script, 'android'], {
                    env: { ...buildEnv, TEST_APP_CONTENT_KEY: key },
                    cwd: options.repoRoot,
                });

                if (built.code !== 0) {
                    const tail = `${built.stdout}\n${built.stderr ?? ''}`.trim().split('\n').slice(-15).join('\n');

                    throw new Error(`maestro:lanes: the Android test app build failed - no lane started:\n${tail}`);
                }
            }

            const verified = await commands.run('bash', [script, 'verify-manifest', manifest, 'android'], {
                env: {
                    ...buildEnv,
                    EXPECT_CONTENT_KEY: key,
                    EXPECT_RECIPE_ORIGIN: options.recipeOrigin,
                    EXPECT_FOOD_ORIGIN: options.foodOrigin,
                    EXPECT_IDENTITY_ORIGIN: options.identityOrigin,
                    EXPECT_PUBLISHABLE_KEY: options.publishableKey,
                },
                cwd: options.repoRoot,
            });

            if (verified.code !== 0) {
                throw new Error(
                    'maestro:lanes: the Android test app is not the one this run expects - refusing to drive it',
                );
            }

            await host.prepare(run, apk, key);
        },
        deviceFor,
        startDevice: async (lane: LaneSpec) => {
            const attached = await host.adb(lane.device, 'get-state');

            if (attached.code === 0 && attached.stdout.trim() === 'device') {
                throw new Error(
                    `maestro:lanes: ${lane.device} is already attached, and this run did not boot it - stop it first`,
                );
            }

            await host.boot(lane);

            const polls = Math.max(1, Math.ceil(options.bootTimeoutMs / BOOT_POLL_MS));
            let up = false;

            for (let poll = 0; poll < polls && !up; poll += 1) {
                await commands.sleep(BOOT_POLL_MS);
                up = (await host.adb(lane.device, 'shell', 'getprop', 'sys.boot_completed')).stdout.trim() === '1';
            }

            if (!up) {
                await host.abort(lane);
                throw new Error(
                    `maestro:lanes: ${lane.device} did not finish booting - log: ${lane.stateDir}/emulator.log`,
                );
            }

            const wm = async (what: string) => (await host.adb(lane.device, 'shell', 'wm', what)).stdout;
            const screen = screenReadback(options.avd, { size: await wm('size'), density: await wm('density') });
            const line = `${lane.device}: android class ${options.device}, the device reports ${screen.reports}`;
            options.log(line);

            if (!screen.matches) {
                throw new Error(`maestro:lanes: ${line}, not the screen of its class - no flow ran on it`);
            }

            const installed = await host.install(lane);

            if (!installed.ok) {
                throw new Error(
                    `maestro:lanes: installing the test app on ${lane.device} failed${installed.detail === '' ? '' : `:\n${installed.detail}`}`,
                );
            }
        },
        laneEnv: (lane: LaneSpec) => host.laneEnv(lane),
        stopDevice: (lane: LaneSpec) => host.stop(lane),
        teardownHost: () => host.teardown(),
        lost: () => host.lost(),
    };
}
