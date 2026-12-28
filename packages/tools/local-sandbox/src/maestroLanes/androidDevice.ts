/**
 * The device classes of a run's Android lanes. A class is a whole device: the default phone is the shared lane AVD, and
 * each sized class is its own AVD with the same hardware and another screen. The values are `localMaestro.sh`'s; this
 * module holds only the class words.
 *
 * @pattern Value-object helpers over a closed class, the Android counterpart of `IOS_DEVICES`
 */

/** The class words, the usual phone first. */
export const ANDROID_DEVICES = ['phone', 'phone-320x568', 'phone-360x640'] as const;

/** One class word of a run's Android lanes. */
export type AndroidDevice = (typeof ANDROID_DEVICES)[number];

/** The class a run has when it names none: the shared lane AVD. Every other class is sized. */
export const DEFAULT_ANDROID_DEVICE = 'phone' satisfies AndroidDevice;

/** An AVD as `ensure-avd` takes it. */
export interface AndroidAvd {
    readonly name: string;
    /** `key=value` config.ini settings. */
    readonly config: readonly string[];
}

/** What the settings state about the lane AVDs. */
export interface AvdSettings {
    /** The shared lane AVD's name, on the Mac and on WSL. */
    readonly avd: string;
    /** The shared lane AVD's hardware: screen, density, cores, RAM, disk. */
    readonly avdConfig: readonly string[];
    /** Each sized class's AVD name, and only the screen settings it replaces. */
    readonly sizedAvds: Readonly<Record<Exclude<AndroidDevice, typeof DEFAULT_ANDROID_DEVICE>, AndroidAvd>>;
}

/** Whether a word from the command line is a class. Pure. */
export function isAndroidDevice(raw: string): raw is AndroidDevice {
    return ANDROID_DEVICES.some((device) => device === raw);
}

const keyOf = (setting: string): string => setting.slice(0, setting.indexOf('='));

/** The AVD a class runs on: the shared one as stated, or a sized one over the same hardware. Pure. */
export function androidAvdOf(device: AndroidDevice, settings: AvdSettings): AndroidAvd {
    if (device === DEFAULT_ANDROID_DEVICE) {
        return { name: settings.avd, config: settings.avdConfig };
    }

    const sized = settings.sizedAvds[device];
    const screen = new Set(sized.config.map(keyOf));
    const hardware = settings.avdConfig.filter((setting) => !screen.has(keyOf(setting)));

    return { name: sized.name, config: [...sized.config, ...hardware] };
}

/** Every AVD name a run of any class can leave an emulator of, the shared one first. Pure. */
export function androidAvdNames(settings: AvdSettings): readonly string[] {
    return ANDROID_DEVICES.map((device) => androidAvdOf(device, settings).name);
}

/** The value `adb shell wm size|density` reports: an override wins over the physical one, as it does on the screen. */
const reported = (output: string, what: 'size' | 'density'): string =>
    new RegExp(`Override ${what}: (\\S+)`, 'u').exec(output)?.[1] ??
    new RegExp(`Physical ${what}: (\\S+)`, 'u').exec(output)?.[1] ??
    'unknown';

/**
 * A booted emulator's screen beside the one its AVD states. Pure.
 *
 * @param avd - The AVD the lane booted.
 * @param wm - What `wm size` and `wm density` printed.
 * @returns What the device reports, and whether it is what the AVD states.
 */
export function screenReadback(
    avd: AndroidAvd,
    wm: { readonly size: string; readonly density: string },
): { readonly reports: string; readonly matches: boolean } {
    const stated = new Map(avd.config.map((setting) => [keyOf(setting), setting.slice(setting.indexOf('=') + 1)]));
    const size = reported(wm.size, 'size');
    const density = reported(wm.density, 'density');

    return {
        reports: `${size} at density ${density}`,
        matches:
            size === `${stated.get('hw.lcd.width') ?? ''}x${stated.get('hw.lcd.height') ?? ''}` &&
            density === stated.get('hw.lcd.density'),
    };
}
