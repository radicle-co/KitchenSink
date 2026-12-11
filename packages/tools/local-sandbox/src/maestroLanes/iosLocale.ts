/**
 * The iOS locale driver: `defaults` in the lane Simulator's own preferences, through `simctl spawn <udid>`, which can
 * never reach the Mac's own setting. `AppleLanguages` sets the language list and `AppleLocale` the region; the app reads
 * its region from the second, so the driver writes and reads both (T0 item 7). One of the files that may name them
 * (`textSizeScan.test.ts`).
 *
 * @pattern Strategy — the iOS {@link LocaleDriver}.
 * @sideEffect Runs `xcrun simctl spawn` on the Mac.
 */
import type { GuardedTarget, GuardLane } from './deviceSettingGuard.js';
import type { LocaleDriver } from './localeGuard.js';
import { storedLocale, type DeviceLocale } from './localeValues.js';
import { remote } from './macSession.js';

/** What the iOS locale driver needs: one command line on the Mac, and the lane's Simulator. */
export interface IosLocaleOptions {
    /** One command line on the Mac; resolves with its stdout, rejects on a non-zero exit. */
    ssh(command: string): Promise<string>;
    /** The lane's Simulator UDID, or `undefined` before `startDevice` has made it. */
    udidOf(lane: GuardLane): string | undefined;
}

/**
 * The iOS {@link LocaleDriver}: writes and reads the language list and the region of the lane Simulator.
 *
 * @param options - The Mac command line and the lane's UDID.
 * @sideEffect The driver it returns runs `xcrun simctl spawn` on the Mac.
 */
export function createIosLocaleDriver(options: IosLocaleOptions): LocaleDriver {
    const defaults = (target: GuardedTarget, ...rest: string[]): Promise<string> =>
        options.ssh(remote('xcrun', 'simctl', 'spawn', target.id, 'defaults', ...rest));

    return {
        platform: 'ios',
        deviceIdOf: (lane) => {
            const udid = options.udidOf(lane);

            if (udid === undefined) {
                throw new Error(`locale: ios lane ${String(lane.index)} has not started, so it has no Simulator yet`);
            }

            return udid;
        },
        read: async (target) => {
            // `defaults read` prints the list as `(\n    "en-GB"\n)`: the first entry is the language the app resolves.
            const language = /"?([A-Za-z]{2,3}(?:-[A-Za-z0-9]+)*)"?\s*[,)]/u.exec(
                await defaults(target, 'read', '-g', 'AppleLanguages'),
            )?.[1];

            if (language === undefined) {
                throw new Error(`locale: could not read AppleLanguages on ${target.id}`);
            }

            return `${language}|${(await defaults(target, 'read', '-g', 'AppleLocale')).trim()}`;
        },
        write: async (target, locale: DeviceLocale) => {
            const stored = storedLocale('ios', locale);

            await defaults(target, 'write', '-g', 'AppleLanguages', '-array', stored.language);
            await defaults(target, 'write', '-g', 'AppleLocale', '-string', stored.region);
        },
    };
}
