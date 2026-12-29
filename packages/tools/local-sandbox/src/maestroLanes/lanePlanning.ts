/**
 * The pure half of planning a lane run: what each lane is, the runner selector for a selection, and how many lanes the
 * flows can fill. The orchestrator gathers the facts (the selection, the packer's answers) and these functions decide;
 * how many lanes have their Clerk users is `poolAdmin`'s `listLocalLanes`.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';

import { maestroSlotForShard } from '@kitchensink/e2e-fixtures/testPool';

import {
    ANDROID_DEVICES,
    DEFAULT_ANDROID_DEVICE,
    androidAvdOf,
    isAndroidDevice,
    type AndroidAvd,
    type AndroidDevice,
    type AvdSettings,
} from './androidDevice.js';
import { DEFAULT_IOS_DEVICE, IOS_DEVICES, IOS_SIZED, isIosDevice, type IosDevice } from './iosLane.js';
import type { LanePlatform, LaneSpec } from './laneTypes.js';
import { DEVICE_LOCALES, isDeviceLocale, type DeviceLocale } from './localeValues.js';
import { isTextSize, type TextSize } from './textSizeValues.js';

/** The emulator the owner runs by hand. A lane never drives it. */
const FOREIGN_EMULATOR = 'emulator-5554';

/** Below the kernel's ephemeral range on Linux and macOS, one per lane (the runner's driver-port note). */
const DRIVER_PORT_BASE = 7000;

export interface LaneSpecsInput {
    readonly platform: LanePlatform;
    readonly count: number;
    readonly stateDir: string;
    readonly deviceFor: (index: number) => string;
}

/**
 * Every lane of one platform. Pure but for the pool namespace `maestroSlotForShard` reads.
 *
 * @throws When the count is not a positive integer, a lane has no Clerk lane in the roster, the device table cannot
 *   name a lane, or a lane would drive {@link FOREIGN_EMULATOR}. All before any device boots.
 */
export function laneSpecs(input: LaneSpecsInput): readonly LaneSpec[] {
    if (!Number.isInteger(input.count) || input.count < 1) {
        throw new Error(`maestro:lanes: a run needs at least one lane, got ${String(input.count)}`);
    }

    return Array.from({ length: input.count }, (_, offset) => {
        const index = offset + 1;

        for (const role of ['signer', 'coauthor'] as const) {
            maestroSlotForShard(role, input.platform, index);
        }

        const device = input.deviceFor(index);

        if (device === FOREIGN_EMULATOR) {
            throw new Error(`maestro:lanes: lane ${index} would drive ${FOREIGN_EMULATOR}, which is not a lane device`);
        }

        const stateDir = path.join(input.stateDir, 'lanes', `${input.platform}-${index}`);

        return {
            platform: input.platform,
            index,
            count: input.count,
            device,
            driverPort: DRIVER_PORT_BASE + index,
            stateDir,
            fixtureEnvFile: path.join(stateDir, 'fixture.env'),
        };
    });
}

/**
 * The runner's `MAESTRO_FLOW_SELECTOR` for a selection: empty (the full run) for `all`, else one `flow:` key per flow.
 *
 * @throws On an empty list (an empty selector is the FULL run, so it must never stand for "none") or a flow name the
 *   selector would split.
 */
export function flowSelector(selection: 'all' | readonly string[]): string {
    if (selection === 'all') {
        return '';
    }

    if (selection.length === 0) {
        throw new Error('maestro:lanes: no flows to select - a run over no flows is refused before it starts');
    }

    for (const flow of selection) {
        if (!/^[\w./-]+$/u.test(flow)) {
            throw new Error(`maestro:lanes: '${flow}' is not a flow name the runner selector can carry`);
        }
    }

    return selection.map((flow) => `flow:${flow}=true`).join(' ');
}

/**
 * The largest lane count, at most `count`, whose every lane the packer gives at least one flow. Pinned flows all go to
 * lane 1, so "flows minus the spine" can promise more lanes than can be filled. Each packer call is a run of the runner's
 * packer, so it asks lazily: from the planned count down, lane by lane, and it leaves a count at its first empty lane.
 *
 * @param count - The planned count.
 * @param packed - The packer's flows for lane `index` of `count`.
 * @returns The count, or 0 when even one lane would be empty.
 */
export async function fitLaneCount(
    count: number,
    packed: (index: number, count: number) => Promise<readonly string[]>,
): Promise<number> {
    for (let candidate = count; candidate >= 1; candidate -= 1) {
        if (await everyLaneHolds(candidate, packed)) {
            return candidate;
        }
    }

    return 0;
}

async function everyLaneHolds(
    count: number,
    packed: (index: number, count: number) => Promise<readonly string[]>,
): Promise<boolean> {
    for (let index = 1; index <= count; index += 1) {
        if ((await packed(index, count)).length === 0) {
            return false;
        }
    }

    return true;
}

/** What `maestro:lanes` was asked to run. */
export interface LaneArgs {
    readonly platforms: readonly LanePlatform[];
    readonly requested?: number;
    /** `changed` asks the impact selector; `all` is the whole suite; a list is the flows named. */
    readonly selection: 'all' | 'changed' | readonly string[];
    /** Seconds between lane starts, so the lanes' first sign-ins do not meet Clerk's per-IP limit at once. */
    readonly staggerSeconds: number;
    /** The class of the iOS lanes of this run: the iPhone default, or another whole device. */
    readonly iosDevice: IosDevice;
    /** The class of the Android lanes of this run: the shared lane AVD by default, or a sized one. */
    readonly androidDevice: AndroidDevice;
    /**
     * Flow files that are not committed (`--one-off <path.yaml>`, repeatable). A run with one runs only these: no
     * selector and no committed flow is involved. Absent when none is named.
     */
    readonly oneOffs?: readonly string[];
    /** `--text-size`: absent when the run did not ask, which the door runs and checks as `default`. */
    readonly textSize?: TextSize;
    /** `--locale`: absent when the run did not ask, which leaves the device's locale alone. */
    readonly locale?: DeviceLocale;
    /** `false` for `--no-wait`: a held host lock refuses at once, as it did before runs waited in line. */
    readonly wait: boolean;
}

const DEFAULT_STAGGER_SECONDS = 20;

/**
 * The only flows a locale may run, or `undefined` when it may run any. `en-DE` prints the day first, so versions.yaml's US
 * branch would fail under it: its one flow is the comma-decimal number flow. Pure.
 *
 * @param locale - The locale a run names.
 */
export const flowsAllowedUnder = (locale: DeviceLocale): readonly string[] | undefined =>
    locale === 'en-DE' ? ['recipes/decimalInput'] : undefined;

/**
 * Read `--platform android|ios|both [--lanes <n>] [--flows <f...> | --one-off <path>...]
 * [--ios-device <class>] [--android-device <class>] [--text-size default|largest | --locale default|en-GB|en-DE]`.
 * The classes are `IOS_DEVICES` and `ANDROID_DEVICES`. `FULL_SUITE=1` runs everything, `MAESTRO_LANE_STAGGER_SECONDS`
 * (whole seconds, default 20) spaces the lane starts. `iphone-se` and the sized phones need their flows named (`--flows`,
 * `--one-off` or `FULL_SUITE=1`). Each device flag beats its variable (`E2E_IOS_DEVICE`,
 * `E2E_ANDROID_DEVICE`), which beats the default (`iphone`, `phone`). A run at any other class is one-off and never
 * evidence, on every platform it names. Pure.
 *
 * @throws On an unknown `--locale`, a text size beside a locale, or `--locale en-DE` with anything but its one flow named
 *   after `--flows` (no selection, another flow, a one-off, or `FULL_SUITE=1`). Also on a missing or unknown platform,
 *   a lane count that is not a positive integer, `--flows` naming nothing,
 *   flow named without `--flows`, any other argument, a stagger that is not a whole number of seconds, a device class that
 *   is not in its list (the flag and the variable are named together), a class other than the default without its
 *   platform, a blank
 *   `--one-off`, or `--one-off` beside `--flows` or `FULL_SUITE=1`.
 */
export function parseLaneArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): LaneArgs {
    let parsed;

    try {
        parsed = parseArgs({
            args: [...argv],
            strict: true,
            allowPositionals: true,
            options: {
                platform: { type: 'string' },
                lanes: { type: 'string' },
                flows: { type: 'boolean' },
                'ios-device': { type: 'string' },
                'android-device': { type: 'string' },
                'one-off': { type: 'string', multiple: true },
                'text-size': { type: 'string' },
                locale: { type: 'string' },
                'no-wait': { type: 'boolean' },
            },
        });
    } catch (error) {
        throw new Error(`maestro:lanes: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }

    const { platform, lanes, flows } = parsed.values;
    const platforms: Readonly<Record<string, readonly LanePlatform[]>> = {
        android: ['android'],
        ios: ['ios'],
        both: ['android', 'ios'],
    };
    const chosen = platform === undefined ? undefined : platforms[platform];

    if (chosen === undefined) {
        throw new Error('maestro:lanes: --platform android|ios|both is required');
    }

    if (lanes !== undefined && !/^[1-9]\d*$/u.test(lanes)) {
        throw new Error(`maestro:lanes: --lanes '${lanes}' is not a positive integer`);
    }

    if ((flows === true) !== parsed.positionals.length > 0) {
        throw new Error('maestro:lanes: name flows after --flows, and only there');
    }

    const oneOffs = parsed.values['one-off'] ?? [];

    if (oneOffs.some((path) => path.trim() === '')) {
        throw new Error('maestro:lanes: --one-off needs the path of a flow file');
    }

    if (oneOffs.length > 0 && flows === true) {
        throw new Error('maestro:lanes: --one-off runs only its own flows: it cannot be combined with --flows');
    }

    if (oneOffs.length > 0 && env['FULL_SUITE'] === '1') {
        throw new Error('maestro:lanes: --one-off runs only its own flows: it cannot be combined with FULL_SUITE=1');
    }

    const textSize = parsed.values['text-size'];

    if (textSize !== undefined && !isTextSize(textSize)) {
        throw new Error(`maestro:lanes: --text-size '${textSize}' is not default|largest`);
    }

    const locale = parsed.values['locale'];

    if (locale !== undefined && !isDeviceLocale(locale)) {
        throw new Error(`maestro:lanes: --locale '${locale}' is not ${DEVICE_LOCALES.join('|')}`);
    }

    if (locale !== undefined && textSize !== undefined) {
        throw new Error(
            'maestro:lanes: --text-size and --locale name two device settings: a run changes one device setting',
        );
    }

    const onlyFlows = locale === undefined ? undefined : flowsAllowedUnder(locale);

    if (locale !== undefined && onlyFlows !== undefined) {
        const named = flows === true ? parsed.positionals : [];
        const exact = named.length > 0 && named.every((flow) => onlyFlows.includes(flow));

        if (!exact || env['FULL_SUITE'] === '1') {
            throw new Error(
                `maestro:lanes: --locale ${locale} runs only ${onlyFlows.join(', ')}: name it after --flows`,
            );
        }
    }

    const stagger = env['MAESTRO_LANE_STAGGER_SECONDS'];

    if (stagger !== undefined && !/^\d+$/u.test(stagger)) {
        throw new Error(`maestro:lanes: MAESTRO_LANE_STAGGER_SECONDS '${stagger}' is not a whole number of seconds`);
    }

    const iosDevice = iosDeviceOf(parsed.values['ios-device'] ?? env['E2E_IOS_DEVICE'] ?? DEFAULT_IOS_DEVICE);

    if (iosDevice !== DEFAULT_IOS_DEVICE && !chosen.includes('ios')) {
        throw new Error(
            `maestro:lanes: --ios-device/E2E_IOS_DEVICE ${iosDevice} is iOS only: add --platform ios or both`,
        );
    }

    const androidDevice = androidDeviceOf(
        parsed.values['android-device'] ?? env['E2E_ANDROID_DEVICE'] ?? DEFAULT_ANDROID_DEVICE,
    );

    if (androidDevice !== DEFAULT_ANDROID_DEVICE && !chosen.includes('android')) {
        throw new Error(
            `maestro:lanes: --android-device/E2E_ANDROID_DEVICE ${androidDevice} is Android only: add --platform android or both`,
        );
    }

    // A run with no named flows selects from the platform's green stamp, which a run at a new size never moves: it could
    // select nothing and pass, having run no flow at that size. An iPad run starts as it did before the sizes.
    const named = flows === true || oneOffs.length > 0 || env['FULL_SUITE'] === '1';
    const sized = [
        IOS_SIZED[iosDevice] ? `--ios-device/E2E_IOS_DEVICE ${iosDevice}` : undefined,
        androidDevice === DEFAULT_ANDROID_DEVICE ? undefined : `--android-device/E2E_ANDROID_DEVICE ${androidDevice}`,
    ].find((asked) => asked !== undefined);

    if (!named && sized !== undefined) {
        throw new Error(
            `maestro:lanes: ${sized} with no named flows can select nothing and pass: name them after ` +
                '--flows or --one-off, or set FULL_SUITE=1',
        );
    }

    return {
        platforms: chosen,
        iosDevice,
        androidDevice,
        ...(lanes === undefined ? {} : { requested: Number(lanes) }),
        selection: env['FULL_SUITE'] === '1' ? 'all' : flows === true ? parsed.positionals : 'changed',
        staggerSeconds: stagger === undefined ? DEFAULT_STAGGER_SECONDS : Number(stagger),
        wait: parsed.values['no-wait'] !== true,
        ...(oneOffs.length === 0 ? {} : { oneOffs }),
        ...(textSize === undefined ? {} : { textSize }),
        ...(locale === undefined ? {} : { locale }),
    };
}

/** Parse the device class once, at the edge: a word outside the list (an empty value too) is refused. */
function iosDeviceOf(raw: string): IosDevice {
    if (!isIosDevice(raw)) {
        throw new Error(`maestro:lanes: --ios-device/E2E_IOS_DEVICE '${raw}' is not ${IOS_DEVICES.join('|')}`);
    }

    return raw;
}

function androidDeviceOf(raw: string): AndroidDevice {
    if (!isAndroidDevice(raw)) {
        throw new Error(
            `maestro:lanes: --android-device/E2E_ANDROID_DEVICE '${raw}' is not ${ANDROID_DEVICES.join('|')}`,
        );
    }

    return raw;
}

/** Where Android emulators run. The Mac is the default: nested emulators on WSL crashed Windows twice. */
export type AndroidHost = 'mac' | 'wsl';

/** The AVD a host is handed. Only the Mac host makes a sized AVD; the WSL host boots the shared one. Pure. */
export function hostAvdOf(androidOn: AndroidHost, device: AndroidDevice, settings: AvdSettings): AndroidAvd {
    return androidAvdOf(androidOn === 'mac' ? device : DEFAULT_ANDROID_DEVICE, settings);
}

/**
 * Why a run at this Android class cannot use this host, or `undefined` when it can. A sized class is made and deleted by
 * the Mac lane scripts only: the WSL path is a second copy in bash, and nested emulators crash Windows. Pure.
 */
export function refusalForAndroidDevice(device: AndroidDevice, androidHost: AndroidHost): string | undefined {
    return device === DEFAULT_ANDROID_DEVICE || androidHost === 'mac'
        ? undefined
        : `maestro:lanes: --android-device/E2E_ANDROID_DEVICE ${device} runs on the Mac: unset LOCAL_MAESTRO_ANDROID_ON`;
}

/**
 * The runs `--platform` makes, in order. The Mac cannot host two platforms at once (two tunnels on the same Mac ports, and
 * both lane 1s on driver port 7001), so with Android on the Mac the two platforms are two turns, Android first. Pure.
 *
 * @param platforms - The platforms asked for.
 * @param androidHost - Where Android emulators run.
 * @returns One platform list per turn.
 */
export function platformTurns(
    platforms: readonly LanePlatform[],
    androidHost: AndroidHost,
): readonly (readonly LanePlatform[])[] {
    if (androidHost === 'mac' && platforms.includes('android') && platforms.includes('ios')) {
        return [['android'], ['ios']];
    }

    return [platforms];
}

/**
 * The flows a named-flows run is given beyond what its person asked: every selected flow that is neither a named flow nor
 * a spine flow. The runner's selector widens to the whole plan on a key it does not hold, which is right for CI's impact
 * selector and wrong for a person who named flows; the door checks the outcome, so any future widening cause is caught
 * too. A named flow the platform filter dropped is fewer, not wider, so it never shows here. Pure.
 *
 * @pattern Specification - a predicate over the runner's answer, kept apart from the run that acts on it
 * @param named - The flows named on the command line.
 * @param selected - The flows the runner selected.
 * @param spine - The runner's spine flows, which run beside every selection.
 * @returns The extra flows. Empty when the selection holds.
 */
export const flowsBeyondNamed = (
    named: readonly string[],
    selected: readonly string[],
    spine: readonly string[],
): string[] => selected.filter((flow) => !named.includes(flow) && !spine.includes(flow));
