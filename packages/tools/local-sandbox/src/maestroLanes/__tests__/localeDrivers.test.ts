/**
 * The two locale drivers (LOCALEDOOR T4), run through a real session because only the guard can mint the target a driver
 * takes. The fakes record the exact command lines, so a changed command, a missing readback or a write sent before the
 * helper is installed fails a row. This file may name the commands (`textSizeScan.test.ts`).
 */
import { describe, expect, it } from 'vitest';

import { createAndroidLocaleDriver } from '../androidLocale.js';
import { createIosLocaleDriver } from '../iosLocale.js';
import { openLocaleSession, type LocaleDriver } from '../localeGuard.js';
import type { DeviceLocale } from '../localeValues.js';

const android = { platform: 'android', index: 1, device: 'emulator-5560' } as const;
const ios = { platform: 'ios', index: 1, device: 'sim' } as const;

async function prepareThrough(
    driver: LocaleDriver,
    lane: typeof android | typeof ios,
    requested: DeviceLocale,
): Promise<void> {
    const session = openLocaleSession({
        lock: { holds: () => true },
        lanes: [lane],
        driverOf: () => driver,
        requested,
        runStamp: 's',
        log: () => undefined,
        record: () => undefined,
        shotsBetween: () => Promise.resolve([]),
        callTimeoutMs: 50,
        clockMs: () => Promise.resolve(0),
    });

    await session.prepare(lane);
}

describe('the Android driver', () => {
    /** A device that takes the broadcast: `calls` is every adb call and helper install, in order. */
    function fakeDevice(options: { broadcast?: string; region?: string; helperFails?: boolean } = {}) {
        const calls: string[] = [];
        const state = { persist: '', region: 'en-rUS' };

        const adb = (serial: string, ...args: string[]): Promise<{ code: number; stdout: string }> => {
            calls.push(`${serial} ${args.join(' ')}`);

            if (args.join(' ') === 'shell getprop persist.sys.locale') {
                return Promise.resolve({ code: 0, stdout: `${state.persist}\n` });
            }

            if (args.join(' ') === 'shell am get-config') {
                return Promise.resolve({
                    code: 0,
                    stdout:
                        options.region === undefined
                            ? `config: mcc310-${state.region}-ldltr-sw411dp\nabi: x\n`
                            : options.region,
                });
            }

            const country = /--es country (\w+)/u.exec(args.join(' '))?.[1];

            if (country !== undefined) {
                state.persist = `en-${country}`;
                state.region = `en-r${country}`;

                return Promise.resolve({
                    code: 0,
                    stdout: options.broadcast ?? `Broadcast completed: result=0, data="en_${country}"\n`,
                });
            }

            return Promise.resolve({ code: 0, stdout: '' });
        };

        const installHelper = (serial: string): Promise<void> => {
            calls.push(`helper ${serial}`);

            return options.helperFails === true
                ? Promise.reject(new Error('helper install failed'))
                : Promise.resolve();
        };

        return { calls, driver: createAndroidLocaleDriver({ adb, installHelper }) };
    }

    const BROADCAST = (country: string): string =>
        `emulator-5560 shell am broadcast -a dev.mobile.maestro.locale -n dev.mobile.maestro/.receivers.LocaleSettingReceiver --es lang en --es country ${country}`;

    it('reads both stores, installs the helper, broadcasts, and reads both stores back, in that order', async () => {
        const { driver, calls } = fakeDevice();

        await prepareThrough(driver, android, 'en-GB');

        expect(calls).toEqual([
            'emulator-5560 shell getprop persist.sys.locale',
            'emulator-5560 shell am get-config',
            'helper emulator-5560',
            BROADCAST('GB'),
            'emulator-5560 shell getprop persist.sys.locale',
            'emulator-5560 shell am get-config',
        ]);
    });

    const COUNTRIES: Readonly<Record<Exclude<DeviceLocale, 'en-GB'>, string>> = { 'en-DE': 'DE', default: 'US' };

    it.each(['en-DE', 'default'] as const)('writes %s as language en and its country', async (locale) => {
        const country = COUNTRIES[locale];
        const { driver, calls } = fakeDevice();

        await prepareThrough(driver, android, locale);

        expect(calls).toContain(BROADCAST(country));
    });

    it('fails the write when the receiver answers a result other than 0, so a refused broadcast is not a success', async () => {
        const { driver } = fakeDevice({ broadcast: 'Broadcast completed: result=-1\n' });

        await expect(prepareThrough(driver, android, 'en-GB')).rejects.toThrow(/the helper did not confirm en_GB/u);
    });

    it('fails the write when the receiver answers a non-zero result beside the right locale data', async () => {
        const { driver } = fakeDevice({ broadcast: 'Broadcast completed: result=-1, data="en_GB"\n' });

        await expect(prepareThrough(driver, android, 'en-GB')).rejects.toThrow(/the helper did not confirm en_GB/u);
    });

    it('fails the write when the receiver echoes another locale than the one asked', async () => {
        const { driver } = fakeDevice({ broadcast: 'Broadcast completed: result=0, data="en_US"\n' });

        await expect(prepareThrough(driver, android, 'en-GB')).rejects.toThrow(/en_GB/u);
    });

    it('sends no broadcast when the helper cannot be installed', async () => {
        const { driver, calls } = fakeDevice({ helperFails: true });

        await expect(prepareThrough(driver, android, 'en-GB')).rejects.toThrow(/helper install failed/u);
        expect(calls.some((call) => call.includes('am broadcast'))).toBe(false);
    });

    it('fails the readback when am get-config shows no region, instead of reading the default', async () => {
        const { driver } = fakeDevice({ region: 'config: nothing useful here\n' });

        await expect(prepareThrough(driver, android, 'default')).rejects.toThrow(/region/u);
    });

    it('names the lane serial as its device', () => {
        expect(fakeDevice().driver.deviceIdOf(android)).toBe('emulator-5560');
    });
});

describe('the iOS driver', () => {
    const LANGUAGES = (tag: string): string => `(\n    "${tag}"\n)\n`;

    function fakeSimulator() {
        const commands: string[] = [];
        const state = { language: 'en-US', locale: 'en_US' };

        const ssh = (command: string): Promise<string> => {
            commands.push(command);
            const write = /-g AppleLanguages -array (\S+)/u.exec(command)?.[1];
            const region = /-g AppleLocale -string (\S+)/u.exec(command)?.[1];

            if (write !== undefined) {
                state.language = write;
            }

            if (region !== undefined) {
                state.locale = region;
            }

            if (command.endsWith('read -g AppleLanguages')) {
                return Promise.resolve(LANGUAGES(state.language));
            }

            return Promise.resolve(command.endsWith('read -g AppleLocale') ? `${state.locale}\n` : '');
        };

        return { commands, driver: createIosLocaleDriver({ ssh, udidOf: () => 'UDID-1' }) };
    }

    it('writes AppleLanguages and AppleLocale together through simctl spawn on the UDID, and reads both back', async () => {
        const { driver, commands } = fakeSimulator();

        await prepareThrough(driver, ios, 'en-GB');

        expect(commands).toEqual([
            'xcrun simctl spawn UDID-1 defaults read -g AppleLanguages',
            'xcrun simctl spawn UDID-1 defaults read -g AppleLocale',
            'xcrun simctl spawn UDID-1 defaults write -g AppleLanguages -array en-GB',
            'xcrun simctl spawn UDID-1 defaults write -g AppleLocale -string en_GB',
            'xcrun simctl spawn UDID-1 defaults read -g AppleLanguages',
            'xcrun simctl spawn UDID-1 defaults read -g AppleLocale',
        ]);
        expect(commands.join(' ')).not.toContain('booted');
    });

    it('writes en-DE with an underscore region', async () => {
        const { driver, commands } = fakeSimulator();

        await prepareThrough(driver, ios, 'en-DE');

        expect(commands).toContain('xcrun simctl spawn UDID-1 defaults write -g AppleLocale -string en_DE');
    });

    it('refuses to name a device before the lane has started', () => {
        const driver = createIosLocaleDriver({ ssh: () => Promise.resolve(''), udidOf: () => undefined });

        expect(() => driver.deviceIdOf(ios)).toThrow(/not started/u);
    });

    it('fails a readback it cannot parse, instead of reading it as the default', async () => {
        const driver = createIosLocaleDriver({ ssh: () => Promise.resolve('nonsense'), udidOf: () => 'UDID-1' });

        await expect(prepareThrough(driver, ios, 'default')).rejects.toThrow(/AppleLanguages/u);
    });
});
