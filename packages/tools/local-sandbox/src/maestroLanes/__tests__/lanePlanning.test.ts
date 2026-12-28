import { describe, expect, it } from 'vitest';

import { ANDROID_DEVICES, DEFAULT_ANDROID_DEVICE } from '../androidDevice.js';
import { IOS_DEVICES, IOS_SIZED } from '../iosLane.js';
import {
    fitLaneCount,
    flowSelector,
    laneSpecs,
    flowsBeyondNamed,
    parseLaneArgs,
    refusalForAndroidDevice,
    platformTurns,
} from '../lanePlanning.js';

const ANDROID = (index: number): string => `emulator-${5554 + 2 * index}`;

describe('laneSpecs — what each lane is', () => {
    it('gives lane k its device, port 7000+k and its own state folder and manifest', () => {
        const lanes = laneSpecs({ platform: 'android', count: 3, stateDir: '/state', deviceFor: ANDROID });

        expect(lanes).toEqual(
            [1, 2, 3].map((index) => ({
                platform: 'android',
                index,
                count: 3,
                device: `emulator-${5554 + 2 * index}`,
                driverPort: 7000 + index,
                stateDir: `/state/lanes/android-${index}`,
                fixtureEnvFile: `/state/lanes/android-${index}/fixture.env`,
            })),
        );
    });

    it('refuses a lane on emulator-5554, the emulator that is not ours', () => {
        expect(() =>
            laneSpecs({ platform: 'android', count: 1, stateDir: '/s', deviceFor: () => 'emulator-5554' }),
        ).toThrow(/5554/u);
    });

    it('refuses a lane past the Clerk roster before any device boots', () => {
        expect(() => laneSpecs({ platform: 'ios', count: 6, stateDir: '/s', deviceFor: (k) => `udid-${k}` })).toThrow(
            /ios Maestro shard 6/u,
        );
    });

    it('refuses a lane the device table cannot name', () => {
        const deviceFor = (index: number): string => {
            if (index > 2) {
                throw new Error(`no device for lane ${index}`);
            }

            return ANDROID(index);
        };

        expect(() => laneSpecs({ platform: 'android', count: 3, stateDir: '/s', deviceFor })).toThrow(/lane 3/u);
    });

    it('refuses zero lanes', () => {
        expect(() => laneSpecs({ platform: 'android', count: 0, stateDir: '/s', deviceFor: ANDROID })).toThrow();
    });
});

describe('flowSelector — the runner selector for a selection', () => {
    it('is empty, the full run, for all', () => {
        expect(flowSelector('all')).toBe('');
    });

    it('is one flow key per flow', () => {
        expect(flowSelector(['home', 'recipes/edit'])).toBe('flow:home=true flow:recipes/edit=true');
    });

    it('refuses an empty list, which would mean the full run by accident', () => {
        expect(() => flowSelector([])).toThrow();
    });

    it('refuses a flow name the selector would split', () => {
        expect(() => flowSelector(['recipes/a b'])).toThrow();
        expect(() => flowSelector(['a=b'])).toThrow();
    });
});

describe('fitLaneCount — every lane holds at least one flow', () => {
    /**
     * A fake packer: the given flows go round-robin, except the pinned ones, which all go to lane 1. It records every
     * `index/count` it is asked for, because each real call is a run of the runner's packer.
     */
    const packer = (flows: readonly string[], pinned: readonly string[], asked: string[] = []) => {
        return (index: number, count: number): Promise<readonly string[]> => {
            asked.push(`${index}/${count}`);
            const loose = flows.filter((flow) => !pinned.includes(flow));

            return Promise.resolve([
                ...(index === 1 ? pinned : []),
                ...loose.filter((_, position) => position % count === index - 1),
            ]);
        };
    };

    it('keeps the count when every lane is busy', async () => {
        await expect(fitLaneCount(3, packer(['a', 'b', 'c', 'd'], []))).resolves.toBe(3);
    });

    it('lowers the count until no lane is empty (three pinned flows are one lane, not three)', async () => {
        await expect(fitLaneCount(3, packer(['a', 'b', 'c'], ['a', 'b', 'c']))).resolves.toBe(1);
        await expect(fitLaneCount(4, packer(['p', 'q', 'a', 'b'], ['p', 'q']))).resolves.toBe(2);
    });

    it('answers zero when even one lane would be empty', async () => {
        await expect(fitLaneCount(2, packer([], []))).resolves.toBe(0);
    });

    it('packs lazily: a count whose lanes are all busy costs one call per lane, and nothing below it is asked', async () => {
        const asked: string[] = [];

        await fitLaneCount(3, packer(['a', 'b', 'c', 'd'], [], asked));

        expect(asked).toEqual(['1/3', '2/3', '3/3']);
    });

    it('leaves a count at its first empty lane, without packing the lanes after it', async () => {
        const asked: string[] = [];

        await expect(fitLaneCount(4, packer(['p', 'q', 'a', 'b'], ['p', 'q'], asked))).resolves.toBe(2);

        expect(asked).toEqual(['1/4', '2/4', '3/4', '1/3', '2/3', '3/3', '1/2', '2/2']);
    });
});

describe('parseLaneArgs — the maestro:lanes command line', () => {
    it('reads a platform, a lane count and named flows', () => {
        expect(parseLaneArgs(['--platform', 'android', '--lanes', '3', '--flows', 'home', 'recipes/edit'], {})).toEqual(
            {
                platforms: ['android'],
                requested: 3,
                selection: ['home', 'recipes/edit'],
                staggerSeconds: 20,
                iosDevice: 'iphone',
                androidDevice: 'phone',
                wait: true,
            },
        );
    });

    it('runs iPhone lanes unless the run asks for an iPad, flag first and then E2E_IOS_DEVICE', () => {
        const ios = ['--platform', 'ios'];

        expect(parseLaneArgs(ios, {}).iosDevice).toBe('iphone');
        expect(parseLaneArgs([...ios, '--ios-device', 'ipad'], {}).iosDevice).toBe('ipad');
        expect(parseLaneArgs(ios, { E2E_IOS_DEVICE: 'ipad' }).iosDevice).toBe('ipad');
        expect(parseLaneArgs([...ios, '--ios-device', 'iphone'], { E2E_IOS_DEVICE: 'ipad' }).iosDevice).toBe('iphone');
        expect(parseLaneArgs([...ios, '--ios-device', 'ipad'], { E2E_IOS_DEVICE: 'iphone' }).iosDevice).toBe('ipad');
    });

    it('runs the default phone unless the run names an Android class, flag first and then E2E_ANDROID_DEVICE', () => {
        const android = ['--platform', 'android', '--flows', 'home'];
        const small = ['--android-device', 'phone-320x568'];

        expect(parseLaneArgs(android, {}).androidDevice).toBe('phone');
        expect(parseLaneArgs([...android, ...small], {}).androidDevice).toBe('phone-320x568');
        expect(parseLaneArgs(android, { E2E_ANDROID_DEVICE: 'phone-360x640' }).androidDevice).toBe('phone-360x640');
        expect(parseLaneArgs([...android, ...small], { E2E_ANDROID_DEVICE: 'phone' }).androidDevice).toBe(
            'phone-320x568',
        );
    });

    it('runs a sized class at the largest text size: a class is a device, not a device setting', () => {
        const args = parseLaneArgs(
            ['--platform', 'android', '--android-device', 'phone-320x568', '--text-size', 'largest', '--flows', 'home'],
            {},
        );

        expect(args).toMatchObject({ androidDevice: 'phone-320x568', textSize: 'largest' });
    });

    it.each(['tablet', '', 'Phone'])('refuses the Android class %j and names the flag and the variable', (raw) => {
        const android = ['--platform', 'android'];
        const refusal = /--android-device\/E2E_ANDROID_DEVICE .* phone\|phone-320x568\|phone-360x640/u;

        expect(() => parseLaneArgs([...android, '--android-device', raw], {})).toThrow(refusal);
        expect(() => parseLaneArgs(android, { E2E_ANDROID_DEVICE: raw })).toThrow(refusal);
    });

    it('refuses a sized Android class when the run has no Android platform, and accepts it beside iOS', () => {
        const small = ['--android-device', 'phone-320x568'];

        expect(() => parseLaneArgs(['--platform', 'ios', ...small], {})).toThrow(/Android only/u);
        expect(() => parseLaneArgs(['--platform', 'ios'], { E2E_ANDROID_DEVICE: 'phone-360x640' })).toThrow(
            /Android only/u,
        );
        expect(parseLaneArgs(['--platform', 'both', ...small, '--flows', 'home'], {}).androidDevice).toBe(
            'phone-320x568',
        );
    });

    it('refuses an iPhone SE when the run has no iOS platform', () => {
        expect(() => parseLaneArgs(['--platform', 'android', '--ios-device', 'iphone-se'], {})).toThrow(/iOS only/u);
        expect(parseLaneArgs(['--platform', 'ios', '--ios-device', 'iphone-se', '--flows', 'home'], {}).iosDevice).toBe(
            'iphone-se',
        );
    });

    const CLASSES = [
        ['ios', '--ios-device', 'iphone-se', '--ios-device/E2E_IOS_DEVICE'],
        ['android', '--android-device', 'phone-320x568', '--android-device/E2E_ANDROID_DEVICE'],
        ['android', '--android-device', 'phone-360x640', '--android-device/E2E_ANDROID_DEVICE'],
    ] as const;

    it.each(CLASSES)('refuses on %s the run %s %s that names no flows', (platform, flag, device, names) => {
        expect(() => parseLaneArgs(['--platform', platform, flag, device], {})).toThrow(
            new Error(
                `maestro:lanes: ${names} ${device} with no named flows can select nothing and pass: name them after ` +
                    '--flows or --one-off, or set FULL_SUITE=1',
            ),
        );
    });

    it.each(['iphone', 'ipad'])('accepts the default phone beside an %s with no named flows', (device) => {
        const argv = ['--platform', 'both', '--ios-device', device, '--android-device', 'phone'];

        expect(parseLaneArgs(argv, {}).selection).toBe('changed');
    });

    it.each(CLASSES)('accepts a %s run %s %s with flows, a one-off or the whole suite', (platform, flag, device) => {
        const argv = ['--platform', platform, flag, device];

        expect(parseLaneArgs([...argv, '--flows', 'home'], {}).selection).toEqual(['home']);
        expect(parseLaneArgs([...argv, '--one-off', 'x.yaml'], {}).oneOffs).toEqual(['x.yaml']);
        expect(parseLaneArgs(argv, { FULL_SUITE: '1' }).selection).toBe('all');
    });

    it('refuses a sized Android class on the WSL host, and no other run', () => {
        expect(refusalForAndroidDevice('phone-320x568', 'wsl')).toMatch(/Mac/u);
        expect(refusalForAndroidDevice('phone-360x640', 'wsl')).toMatch(/LOCAL_MAESTRO_ANDROID_ON/u);
        expect(refusalForAndroidDevice('phone', 'wsl')).toBeUndefined();
        expect(refusalForAndroidDevice('phone-320x568', 'mac')).toBeUndefined();
    });

    it('reads --no-wait as wait false, waits by default, and refuses --no-wait with a value', () => {
        const android = ['--platform', 'android'];

        expect(parseLaneArgs([...android, '--no-wait'], {}).wait).toBe(false);
        expect(parseLaneArgs(android, {}).wait).toBe(true);
        expect(() => parseLaneArgs([...android, '--no-wait=x'], {})).toThrow(/maestro:lanes/u);
    });

    it('reads --text-size default|largest, and leaves it absent when the run does not ask', () => {
        const android = ['--platform', 'android'];

        expect(parseLaneArgs(android, {}).textSize).toBeUndefined();
        expect(parseLaneArgs([...android, '--text-size', 'largest'], {}).textSize).toBe('largest');
        expect(parseLaneArgs([...android, '--text-size', 'default'], {}).textSize).toBe('default');
    });

    it.each(['huge', '', 'Largest', '2.0'])('refuses the text size %j and names the flag', (raw) => {
        expect(() => parseLaneArgs(['--platform', 'android', '--text-size', raw], {})).toThrow(
            /--text-size .* default\|largest/u,
        );
    });

    it.each(['banana', '', 'iPad'])('refuses the device %j and names the flag and the variable', (raw) => {
        const ios = ['--platform', 'ios'];

        expect(() => parseLaneArgs([...ios, '--ios-device', raw], {})).toThrow(/--ios-device\/E2E_IOS_DEVICE/u);
        expect(() => parseLaneArgs(ios, { E2E_IOS_DEVICE: raw })).toThrow(/--ios-device\/E2E_IOS_DEVICE/u);
    });

    it('refuses an iPad when the run has no iOS platform, and accepts it beside Android', () => {
        expect(() => parseLaneArgs(['--platform', 'android', '--ios-device', 'ipad'], {})).toThrow(/iOS only/u);
        expect(() => parseLaneArgs(['--platform', 'android'], { E2E_IOS_DEVICE: 'ipad' })).toThrow(/iOS only/u);
        expect(parseLaneArgs(['--platform', 'both', '--ios-device', 'ipad'], {}).iosDevice).toBe('ipad');
    });

    it('reads the lane stagger from MAESTRO_LANE_STAGGER_SECONDS, whole seconds, zero allowed', () => {
        expect(parseLaneArgs(['--platform', 'android'], { MAESTRO_LANE_STAGGER_SECONDS: '5' }).staggerSeconds).toBe(5);
        expect(parseLaneArgs(['--platform', 'android'], { MAESTRO_LANE_STAGGER_SECONDS: '0' }).staggerSeconds).toBe(0);
    });

    /** `Number('')` is 0 and `Number('abc')` is NaN: either used to reach the stagger timer unannounced. */
    it.each(['', 'abc', '-1', '1.5', '20s', ' 5'])('refuses MAESTRO_LANE_STAGGER_SECONDS=%j by name', (raw) => {
        expect(() => parseLaneArgs(['--platform', 'android'], { MAESTRO_LANE_STAGGER_SECONDS: raw })).toThrow(
            /MAESTRO_LANE_STAGGER_SECONDS/u,
        );
    });

    it('expands both to both platforms', () => {
        expect(parseLaneArgs(['--platform', 'both'], {}).platforms).toEqual(['android', 'ios']);
    });

    it('asks the impact selector when no flow is named, and runs everything under FULL_SUITE=1', () => {
        expect(parseLaneArgs(['--platform', 'android'], {}).selection).toBe('changed');
        expect(parseLaneArgs(['--platform', 'android', '--flows', 'home'], { FULL_SUITE: '1' }).selection).toBe('all');
    });

    it.each([
        [['--lanes', '2']],
        [['--platform', 'tvos']],
        [['--platform', 'android', '--lanes', '0']],
        [['--platform', 'android', '--lanes', '2x']],
        [['--platform', 'android', '--flows']],
        [['--platform', 'android', 'home']],
        [['--platform', 'android', '--nonsense']],
    ])('refuses %j', (argv) => {
        expect(() => parseLaneArgs(argv, {})).toThrow(/maestro:lanes/u);
    });
});

/**
 * ⛔ THE MAC DOES NOT HOST TWO PLATFORMS AT ONCE (ADR-0088 §5). Both would open a tunnel on the same Mac ports and both lane 1s
 * would take driver port 7001, so with the Mac running Android and iOS they run as two turns, Android first.
 */
describe('platformTurns — which platforms run together', () => {
    it('runs Android then iOS as two turns when the Mac hosts both', () => {
        expect(platformTurns(['android', 'ios'], 'mac')).toEqual([['android'], ['ios']]);
    });

    it('runs both together when Android is on WSL, because they share no machine', () => {
        expect(platformTurns(['android', 'ios'], 'wsl')).toEqual([['android', 'ios']]);
    });

    it('keeps the order Android first even when asked in the other order', () => {
        expect(platformTurns(['ios', 'android'], 'mac')).toEqual([['android'], ['ios']]);
    });

    it.each([
        [['android'], 'mac'],
        [['ios'], 'mac'],
        [['android'], 'wsl'],
        [['ios'], 'wsl'],
    ] as const)('is one turn for the single platform %j on %s', (platforms, host) => {
        expect(platformTurns(platforms, host)).toEqual([platforms]);
    });
});

describe('parseLaneArgs: one-off flows', () => {
    const android = ['--platform', 'android'];

    it('reads each --one-off path, in order', () => {
        const args = parseLaneArgs([...android, '--one-off', '/flows/a.yaml', '--one-off', 'b.yaml'], {});

        expect(args.oneOffs).toEqual(['/flows/a.yaml', 'b.yaml']);
    });

    it('has no one-offs unless one is named', () => {
        expect(parseLaneArgs(android, {})).not.toHaveProperty('oneOffs');
    });

    it('refuses a one-off beside --flows, because a one-off run runs only its own flows', () => {
        expect(() => parseLaneArgs([...android, '--flows', 'home', '--one-off', 'a.yaml'], {})).toThrow(
            /--one-off.*--flows/u,
        );
    });

    it('refuses a one-off under FULL_SUITE=1, which asks for every committed flow', () => {
        expect(() => parseLaneArgs([...android, '--one-off', 'a.yaml'], { FULL_SUITE: '1' })).toThrow(/FULL_SUITE/u);
    });

    it('refuses a blank --one-off path', () => {
        expect(() => parseLaneArgs([...android, '--one-off', '  '], {})).toThrow(/--one-off/u);
    });
});

describe('flowsBeyondNamed: the flows a named run holds beyond what was asked', () => {
    it('returns the selected flows that are neither named nor spine', () => {
        expect(flowsBeyondNamed(['a'], ['a', 'b', 's'], ['s'])).toEqual(['b']);
    });

    it('holds when the runner answers the named flows plus the spine', () => {
        expect(flowsBeyondNamed(['a'], ['a', 's'], ['s'])).toEqual([]);
    });

    it('holds when the platform filter dropped a named flow, because fewer is not wider', () => {
        expect(flowsBeyondNamed(['a', 'c'], ['a', 's'], ['s'])).toEqual([]);
    });

    it('holds for an exact answer with no spine', () => {
        expect(flowsBeyondNamed(['a'], ['a'], [])).toEqual([]);
    });

    it('does not take a spine flow for a named one: a widened answer with the spine still returns the extras', () => {
        expect(flowsBeyondNamed(['a'], ['a', 'b', 'c'], ['b'])).toEqual(['c']);
    });
});

describe('parseLaneArgs — every class that is not the usual one names its flows', () => {
    const sized = [
        ...IOS_DEVICES.filter((device) => IOS_SIZED[device]).map((device) => ['ios', '--ios-device', device] as const),
        ...ANDROID_DEVICES.filter((device) => device !== DEFAULT_ANDROID_DEVICE).map(
            (device) => ['android', '--android-device', device] as const,
        ),
    ];

    it.each(sized)('refuses on %s %s %s with no named flows', (platform, flag, device) => {
        expect(() => parseLaneArgs(['--platform', platform, flag, device], {})).toThrow(/can select nothing/u);
    });
});
