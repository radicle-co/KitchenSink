import { describe, expect, it } from 'vitest';

import { createAndroidTextSizeDriver } from '../androidTextSize.js';
import { createIosTextSizeDriver } from '../iosTextSize.js';
import { openTextSizeSession } from '../textSizeGuard.js';

const lane = { platform: 'ios', index: 1, device: 'sim' } as const;

/** Run `work` through a real session, which is the only thing that can mint the target a driver takes. */
async function throughGuard(
    driver: ReturnType<typeof createIosTextSizeDriver>,
    work: 'read' | 'write',
): Promise<string | null | undefined> {
    let out: string | null | undefined;
    const wrapped = {
        ...driver,
        read: async (target: Parameters<typeof driver.read>[0]) => {
            out = await driver.read(target);

            return out;
        },
        write: (target: Parameters<typeof driver.write>[0], size: Parameters<typeof driver.write>[1]) =>
            driver.write(target, size),
    };
    const session = openTextSizeSession({
        lock: { holds: () => true },
        lanes: [lane],
        driverOf: () => wrapped,
        requested: work === 'write' ? 'largest' : 'default',
        runStamp: 's',
        log: () => undefined,
        record: () => undefined,
        shotsBetween: () => Promise.resolve([]),
        callTimeoutMs: 50,
        clockMs: () => Promise.resolve(0),
    });

    await session.prepare(lane).catch(() => undefined);

    return out;
}

describe('the iOS driver', () => {
    it('reads and writes through simctl ui on the lane UDID, never booted', async () => {
        const commands: string[] = [];
        const driver = createIosTextSizeDriver({
            ssh: (command) => {
                commands.push(command);

                return Promise.resolve(
                    command.includes('accessibility') ? 'accessibility-extra-extra-extra-large\n' : 'large\n',
                );
            },
            udidOf: () => 'UDID-1',
        });

        await throughGuard(driver, 'write');

        expect(commands).toEqual([
            'xcrun simctl ui UDID-1 content_size',
            'xcrun simctl ui UDID-1 content_size accessibility-extra-extra-extra-large',
            'xcrun simctl ui UDID-1 content_size',
        ]);
        expect(commands.join(' ')).not.toContain('booted');
    });

    it('refuses to name a device before the lane has started', () => {
        const driver = createIosTextSizeDriver({ ssh: () => Promise.resolve(''), udidOf: () => undefined });

        expect(() => driver.deviceIdOf(lane)).toThrow(/not started/u);
    });
});

describe('the Android driver', () => {
    const android = { platform: 'android', index: 1, device: 'emulator-5560' } as const;

    function fakeHost(values: { get: string; code?: number }) {
        const calls: string[][] = [];

        return {
            calls,
            adb: (serial: string, ...args: string[]) => {
                calls.push([serial, ...args]);

                return Promise.resolve({ code: values.code ?? 0, stdout: args.includes('get') ? values.get : '' });
            },
        };
    }

    it('reads font_scale on the lane serial and maps the string null to unset', async () => {
        const host = fakeHost({ get: 'null\n' });
        const driver = createAndroidTextSizeDriver(host.adb);
        let read: string | null | undefined;
        const session = openTextSizeSession({
            lock: { holds: () => true },
            lanes: [android],
            driverOf: () => ({
                ...driver,
                read: async (target) => {
                    read = await driver.read(target);

                    return read;
                },
            }),
            requested: 'default',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
            clockMs: () => Promise.resolve(0),
        });

        await session.prepare(android);

        expect(read).toBeNull();
        expect(host.calls).toEqual([
            ['emulator-5560', 'shell', 'settings', 'get', 'system', 'font_scale'],
            ['emulator-5560', 'shell', 'settings', 'put', 'system', 'font_scale', '1.0'],
            ['emulator-5560', 'shell', 'settings', 'get', 'system', 'font_scale'],
        ]);
    });

    it('names the lane serial as its device', () => {
        expect(createAndroidTextSizeDriver(fakeHost({ get: '' }).adb).deviceIdOf(android)).toBe('emulator-5560');
    });

    it('throws when adb fails, so a failed write is never read as success', async () => {
        const driver = createAndroidTextSizeDriver(fakeHost({ get: '', code: 1 }).adb);
        const session = openTextSizeSession({
            lock: { holds: () => true },
            lanes: [android],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
            clockMs: () => Promise.resolve(0),
        });

        await expect(session.prepare(android)).rejects.toThrow(/font_scale/u);
    });
});
