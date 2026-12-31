import { makeUnusedLocaleDriver } from './unusedLocaleDriver.js';
import { NEVER_LOST, type DeviceAdapter, type LanePlatform, type ShotLister } from '../laneTypes.js';
import type { TextSizeDriver } from '../textSizeGuard.js';
import { textSizeValue, type TextSize } from '../textSizeValues.js';

/** What each fake device shows, by device name. An unset Android device is `null`; an unset iOS one is `large`. */
export type FakeSizes = Map<string, string | null>;

/** A text-size driver over `sizes`. Every call is an event whose text starts with `log`, so the order tests see it. */
export function fakeTextSize(events: string[], platform: LanePlatform, sizes: FakeSizes): TextSizeDriver {
    return {
        platform,
        deviceIdOf: (lane) => lane.device,
        read: (target) => {
            events.push(`log textsize read ${target.id}`);

            return Promise.resolve(sizes.get(target.id) ?? (platform === 'android' ? null : 'large'));
        },
        write: (target, size: TextSize) => {
            events.push(`log textsize write ${target.id} ${size}`);
            sizes.set(target.id, textSizeValue(platform, size));

            return Promise.resolve();
        },
    };
}

/** A host whose clock is fixed and whose flows wrote one shot named for its platform, so a mix-up shows. */
export const fakeShots = (platform: LanePlatform): ShotLister => ({
    nowMs: () => Promise.resolve(0),
    between: () => Promise.resolve([`${platform}.png`]),
});

export function makeFakeAdapter(
    events: string[],
    platform: LanePlatform = 'android',
    lost: Promise<Error> = NEVER_LOST,
    sizes: FakeSizes = new Map(),
): DeviceAdapter {
    return {
        platform,
        textSize: fakeTextSize(events, platform, sizes),
        locale: makeUnusedLocaleDriver(platform),
        shots: fakeShots(platform),
        lost: () => lost,
        laneCost: { cpus: 1, memBytes: 1 },
        maxLanes: 8,
        hostFacts: () => Promise.resolve({ cpus: 64, load1: 0, memAvailable: 1024 }),
        prepareHost: () => {
            events.push(`prepareHost ${platform}`);

            return Promise.resolve();
        },
        deviceFor: (index) =>
            platform === 'android' ? `emulator-${String(5554 + 2 * index)}` : `ks-maestro-lane-${String(index)}`,
        startDevice: (lane) => {
            events.push(`startDevice ${lane.platform}-${String(lane.index)}`);

            return Promise.resolve();
        },
        laneEnv: (lane) => ({ ANDROID_SERIAL: lane.device, MAESTRO_SKIP_INSTALL: '1' }),
        stopDevice: (lane) => {
            events.push(`stopDevice ${lane.platform}-${String(lane.index)}`);

            return Promise.resolve();
        },
        teardownHost: () => {
            events.push(`teardownHost ${platform}`);

            return Promise.resolve();
        },
    };
}
