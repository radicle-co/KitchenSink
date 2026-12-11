/**
 * The Android text-size driver: `settings get|put system font_scale` through the host's `adb`. One of the two files that
 * may name that setting (`textSizeScan.test.ts`).
 *
 * @pattern Strategy — the Android {@link TextSizeDriver}.
 * @sideEffect Runs `adb shell settings` on the emulator.
 */
import type { AndroidHost } from './androidHost.js';
import type { GuardedTarget } from './deviceSettingGuard.js';
import type { TextSizeDriver } from './textSizeGuard.js';
import { textSizeValue, type TextSize } from './textSizeValues.js';

export function createAndroidTextSizeDriver(adb: AndroidHost['adb']): TextSizeDriver {
    const settings = async (target: GuardedTarget, ...rest: string[]): Promise<string> => {
        const result = await adb(target.id, 'shell', 'settings', ...rest);

        if (result.code !== 0) {
            throw new Error(`text size: adb settings ${rest.join(' ')} on ${target.id} exited ${String(result.code)}`);
        }

        return result.stdout.trim();
    };

    return {
        platform: 'android',
        deviceIdOf: (lane) => lane.device,
        read: async (target) => {
            const raw = await settings(target, 'get', 'system', 'font_scale');

            return raw === 'null' ? null : raw;
        },
        write: async (target, size: TextSize) => {
            await settings(target, 'put', 'system', 'font_scale', textSizeValue('android', size));
        },
    };
}
