/**
 * The iOS text-size driver: `simctl ui <udid> content_size`, run on the Mac through the adapter's own ssh session.
 * One of the two files that may name that command (`textSizeScan.test.ts`).
 *
 * @pattern Strategy — the iOS {@link TextSizeDriver}.
 * @sideEffect Runs `xcrun simctl` on the Mac.
 */
import { remote } from './macSession.js';
import type { GuardedTarget, GuardLane } from './deviceSettingGuard.js';
import type { TextSizeDriver } from './textSizeGuard.js';
import { textSizeValue, type TextSize } from './textSizeValues.js';

export interface IosTextSizeOptions {
    /** One command line on the Mac; resolves with its stdout, rejects on a non-zero exit. */
    ssh(command: string): Promise<string>;
    /** The lane's Simulator UDID, or `undefined` before `startDevice` has made it. */
    udidOf(lane: GuardLane): string | undefined;
}

export function createIosTextSizeDriver(options: IosTextSizeOptions): TextSizeDriver {
    const simctl = (target: GuardedTarget, ...rest: string[]): Promise<string> =>
        options.ssh(remote('xcrun', 'simctl', 'ui', target.id, 'content_size', ...rest));

    return {
        platform: 'ios',
        deviceIdOf: (lane) => {
            const udid = options.udidOf(lane);

            if (udid === undefined) {
                throw new Error(
                    `text size: ios lane ${String(lane.index)} has not started, so it has no Simulator yet`,
                );
            }

            return udid;
        },
        read: async (target) => (await simctl(target)).trim(),
        write: async (target, size: TextSize) => {
            await simctl(target, textSizeValue('ios', size));
        },
    };
}
