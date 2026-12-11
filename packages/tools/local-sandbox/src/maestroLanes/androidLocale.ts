/**
 * The Android locale driver: the system locale, changed live through Maestro's own driver app (`dev.mobile.maestro`), the
 * helper Maestro's `--device-locale` uses. The app holds `CHANGE_CONFIGURATION`, so a broadcast to its receiver changes
 * the locale with no restart, and a system locale survives `pm clear` (a per-app one does not). One of the files that may
 * name these commands (`textSizeScan.test.ts`).
 *
 * @pattern Strategy — the Android {@link LocaleDriver}.
 * @sideEffect Runs `adb shell` on the emulator, and installs the helper app.
 */
import type { AndroidHost } from './androidHost.js';
import type { GuardedTarget } from './deviceSettingGuard.js';
import type { LocaleDriver } from './localeGuard.js';
import { localeTag, type DeviceLocale } from './localeValues.js';

/** The helper's package, receiver and broadcast action. */
const HELPER = 'dev.mobile.maestro';
const RECEIVER = `${HELPER}/.receivers.LocaleSettingReceiver`;
const ACTION = 'dev.mobile.maestro.locale';

export interface AndroidLocaleOptions {
    readonly adb: AndroidHost['adb'];
    /** Install the helper on the serial and grant it `CHANGE_CONFIGURATION`. Run before every write. */
    installHelper(serial: string): Promise<void>;
}

/**
 * The shell that installs the helper from the pinned Maestro CLI's own jar and grants it the permission. Never a copy of
 * the APK in the repository. `adb` is whatever the host puts on PATH.
 *
 * @param jar - Path of `maestro-client.jar`, which holds `maestro-app.apk`.
 * @param serial - The emulator serial, as `emulator-5560`.
 */
export function helperInstallScript(jar: string, serial: string): string {
    if (!/^emulator-\d{4}$/u.test(serial) || !/^[A-Za-z0-9._/@%+=:,-]+\.jar$/u.test(jar)) {
        throw new Error(`locale helper: refusing a serial or jar path that is not plain (${serial}, ${jar})`);
    }

    return [
        'set -euo pipefail',
        'dir="$(mktemp -d)"',
        'trap \'rm -rf "$dir"\' EXIT',
        `unzip -p ${jar} maestro-app.apk >"$dir/maestro-app.apk"`,
        `adb -s ${serial} install -r -t "$dir/maestro-app.apk"`,
        `adb -s ${serial} shell pm grant ${HELPER} android.permission.CHANGE_CONFIGURATION`,
    ].join('\n');
}

export function createAndroidLocaleDriver(options: AndroidLocaleOptions): LocaleDriver {
    const shell = async (target: GuardedTarget, ...rest: string[]): Promise<string> => {
        const result = await options.adb(target.id, ...rest);

        if (result.code !== 0) {
            throw new Error(`locale: adb ${rest.join(' ')} on ${target.id} exited ${String(result.code)}`);
        }

        return result.stdout;
    };

    return {
        platform: 'android',
        deviceIdOf: (lane) => lane.device,
        read: async (target) => {
            const persisted = (await shell(target, 'shell', 'getprop', 'persist.sys.locale')).trim();
            const region = /\b[a-z]{2}-r[A-Z]{2}\b/u.exec(await shell(target, 'shell', 'am', 'get-config'))?.[0];

            if (region === undefined) {
                throw new Error(`locale: no region in am get-config on ${target.id}`);
            }

            return `${persisted}|${region}`;
        },
        write: async (target, locale: DeviceLocale) => {
            const [language = '', country = ''] = localeTag(locale).split('-');

            await options.installHelper(target.id);

            const answer = await shell(
                target,
                'shell',
                'am',
                'broadcast',
                '-a',
                ACTION,
                '-n',
                RECEIVER,
                '--es',
                'lang',
                language,
                '--es',
                'country',
                country,
            );

            if (!answer.includes('result=0') || !answer.includes(`data="${language}_${country}"`)) {
                throw new Error(
                    `locale: the helper did not confirm ${language}_${country} on ${target.id}: ${answer.trim()}`,
                );
            }
        },
    };
}
