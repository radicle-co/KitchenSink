/**
 * The Android locale driver: the system locale, changed live through Maestro's own driver app, the helper Maestro's
 * `--device-locale` uses (`maestroLocaleHelper.ts`). It reads `persist.sys.locale` and the region in `am get-config`. One of
 * the files that may name those stores (`textSizeScan.test.ts`).
 *
 * @pattern Strategy — the Android {@link LocaleDriver}.
 * @sideEffect Runs `adb shell` on the emulator, and installs the helper app.
 */
import type { AndroidHost } from './androidHost.js';
import type { GuardedTarget } from './deviceSettingGuard.js';
import type { LocaleDriver } from './localeGuard.js';
import { localeTag, type DeviceLocale } from './localeValues.js';
import { HELPER_ACTION, HELPER_RECEIVER } from './maestroLocaleHelper.js';

/** What the Android locale driver needs: the host's adb, and the install of the helper app. */
export interface AndroidLocaleOptions {
    readonly adb: AndroidHost['adb'];
    /** Install the helper on the serial and grant it `CHANGE_CONFIGURATION`. Run before every write. */
    installHelper(serial: string): Promise<void>;
}

/**
 * The Android {@link LocaleDriver}: reads both stores, installs the helper, and writes through its broadcast.
 *
 * @param options - The host's adb and the helper install.
 * @sideEffect The driver it returns runs `adb` commands.
 */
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
                HELPER_ACTION,
                '-n',
                HELPER_RECEIVER,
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
