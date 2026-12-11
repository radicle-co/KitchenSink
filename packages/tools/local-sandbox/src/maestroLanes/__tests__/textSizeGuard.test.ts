import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    isTextSizeRefusedError,
    openTextSizeSession,
    type GuardedTarget,
    type TextSizeDriver,
    type TextSizeLaneRecord,
} from '../textSizeGuard.js';
import type { TextSize } from '../textSizeValues.js';

interface FakeLane {
    readonly platform: 'android' | 'ios';
    readonly index: number;
    readonly device: string;
}

const lane1: FakeLane = { platform: 'android', index: 1, device: 'emulator-5560' };
const lane2: FakeLane = { platform: 'android', index: 2, device: 'emulator-5562' };

/** Drives the fake clock one millisecond at a time until `work` settles, so timer order is set by the test, not by load. */
async function drive<T>(work: Promise<T>): Promise<T> {
    const state = { settled: false };
    const tracked = work.finally(() => {
        state.settled = true;
    });
    tracked.catch(() => undefined);

    for (let step = 0; step < 10_000 && !state.settled; step += 1) {
        await vi.advanceTimersByTimeAsync(1);
    }

    if (!state.settled) {
        throw new Error('drive: the work did not settle within 10000 fake ms');
    }

    return tracked;
}

function useFakeClock(): void {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });
}

/** A device whose size is `current`; `calls` is every driver call in order. */
function fakeDriver(initial: string | null, options: { onWrite?: (size: TextSize) => void } = {}) {
    const calls: string[] = [];
    let current = initial;
    const driver: TextSizeDriver = {
        platform: 'android',
        deviceIdOf: (lane) => lane.device,
        read: (target: GuardedTarget) => {
            calls.push(`read ${target.id}`);

            return Promise.resolve(current);
        },
        write: (target: GuardedTarget, size) => {
            calls.push(`write ${target.id} ${size}`);
            options.onWrite?.(size);
            current = size === 'largest' ? '2.0' : '1.0';

            return Promise.resolve();
        },
    };

    return { driver, calls, set: (value: string | null) => (current = value) };
}

function setup(
    initial: string | null,
    extra: { held?: () => boolean; requested?: TextSize; lanes?: readonly FakeLane[] } = {},
) {
    const fake = fakeDriver(initial);
    const log: string[] = [];
    const records = new Map<FakeLane, TextSizeLaneRecord>();
    const session = openTextSizeSession<FakeLane>({
        lock: { holds: extra.held ?? (() => true) },
        lanes: extra.lanes ?? [lane1],
        driverOf: () => fake.driver,
        requested: extra.requested ?? 'largest',
        runStamp: 'stamp-1',
        log: (line) => log.push(line),
        record: (lane, record) => records.set(lane, record),
        shotsBetween: () => Promise.resolve(['a.png']),
        callTimeoutMs: 50,
        clockMs: () => Promise.resolve(1000),
    });

    return { ...fake, log, records, session };
}

describe('the guard refuses before any driver call (R2, R6)', () => {
    it('refuses when the lock is not held, with zero driver calls', async () => {
        const { session, calls } = setup('1.0', { held: () => false });

        await expect(session.prepare(lane1)).rejects.toSatisfy(isTextSizeRefusedError);
        expect(calls).toEqual([]);
    });

    it('refuses a lane that is not one of the run lanes (emulator-5554 for example)', async () => {
        const { session, calls } = setup('1.0');
        const foreign: FakeLane = { platform: 'android', index: 9, device: 'emulator-5554' };

        await expect(session.prepare(foreign)).rejects.toSatisfy(isTextSizeRefusedError);
        expect(calls).toEqual([]);
    });

    it.each([['booted'], ['']])('refuses the device id %j', async (id) => {
        const fake = fakeDriver('1.0');
        const driver: TextSizeDriver = { ...fake.driver, deviceIdOf: () => id };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
            clockMs: () => Promise.resolve(0),
        });

        await expect(session.prepare(lane1)).rejects.toSatisfy(isTextSizeRefusedError);
        expect(fake.calls).toEqual([]);
    });
});

describe('prepare (R3, R7, R8)', () => {
    it('reads found, writes the requested size, reads start, in that order, and records all three', async () => {
        const { session, calls, records, log } = setup('1.0');

        await session.prepare(lane1);

        expect(calls).toEqual(['read emulator-5560', 'write emulator-5560 largest', 'read emulator-5560']);
        expect(records.get(lane1)).toMatchObject({
            found: '1.0',
            requested: '2.0',
            written: '2.0',
            start: '2.0',
            runStamp: 'stamp-1',
            device: 'emulator-5560',
        });
        expect(log).toContain('lane android-1 text size: found=1.0 wrote=2.0 start=2.0 requested=largest');
    });

    it('writes the default on a default run, and records the size it found (AE3)', async () => {
        const { session, calls, records } = setup('2.0', { requested: 'default' });

        await session.prepare(lane1);

        expect(calls[1]).toBe('write emulator-5560 default');
        expect(records.get(lane1)).toMatchObject({ found: '2.0', start: '1.0' });
    });

    it('fails the run when start is not the requested size, and prints the FAILED line (R7)', async () => {
        const fake = fakeDriver('1.0');
        const log: string[] = [];
        const driver: TextSizeDriver = { ...fake.driver, write: () => Promise.resolve() };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: (line) => log.push(line),
            record: () => undefined,
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
            clockMs: () => Promise.resolve(0),
        });

        await expect(session.prepare(lane1)).rejects.toThrow(/start/u);
        expect(log).toContain(
            'TEXT-SIZE FAILED lane=android-1 device=emulator-5560 phase=start requested=2.0 read=1.0',
        );
        expect(session.failed()).toBe(true);
    });

    it('reads an unset Android size as the default (null passes R7 on a default run)', async () => {
        const fake = fakeDriver(null);
        const driver: TextSizeDriver = { ...fake.driver, write: () => Promise.resolve() };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'default',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
            clockMs: () => Promise.resolve(0),
        });

        await expect(session.prepare(lane1)).resolves.toBeUndefined();
    });
});

describe('end readback and finish (R4, R9, R12)', () => {
    it('reads end before the reset, then the reset, then afterReset', async () => {
        const { session, calls, records } = setup('1.0');

        await session.prepare(lane1);
        calls.length = 0;
        await session.readEnd(lane1);
        await session.finish(lane1);

        expect(calls).toEqual(['read emulator-5560', 'write emulator-5560 default', 'read emulator-5560']);
        expect(records.get(lane1)).toMatchObject({
            end: '2.0',
            afterReset: '1.0',
            resetStatus: 'ok',
            shots: ['a.png'],
        });
        expect(session.failed()).toBe(false);
        expect(session.endsAsRequested()).toBe(true);
    });

    it('finish reads end itself when readEnd did not run (abort path)', async () => {
        const { session, calls, records } = setup('1.0');

        await session.prepare(lane1);
        calls.length = 0;
        await session.finish(lane1);

        expect(calls[0]).toBe('read emulator-5560');
        expect(records.get(lane1)?.end).toBe('2.0');
    });

    it('an end that differs from the request is a FAILED line and marks the run failed (AE9)', async () => {
        const { session, log, set } = setup('1.0');

        await session.prepare(lane1);
        set('1.0');
        await session.readEnd(lane1);

        expect(log).toContain('TEXT-SIZE FAILED lane=android-1 device=emulator-5560 phase=end requested=2.0 read=1.0');
        expect(session.failed()).toBe(true);
        expect(session.endsAsRequested()).toBe(false);
    });

    it('a reset whose write succeeds but whose readback is still largest is failed (M5)', async () => {
        const fake = fakeDriver('1.0');
        const log: string[] = [];
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        const driver: TextSizeDriver = {
            ...fake.driver,
            // The default write resolves and changes nothing: the device stays large.
            write: (target, size) => (size === 'default' ? Promise.resolve() : fake.driver.write(target, size)),
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: (line) => log.push(line),
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
        });

        await session.prepare(lane1);
        await session.readEnd(lane1);
        await session.finish(lane1);

        expect(records.get(lane1)?.resetStatus).toBe('failed');
        expect(records.get(lane1)?.afterReset).toBe('2.0');
        expect(session.failed()).toBe(true);
        expect(log.some((line) => line.startsWith('TEXT-SIZE RESET FAILED lane=android-1'))).toBe(true);
    });

    it('a failed reset is RESET FAILED, not thrown (AE8)', async () => {
        const fake = fakeDriver('1.0');
        const log: string[] = [];
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        let writes = 0;
        const driver: TextSizeDriver = {
            ...fake.driver,
            write: (target, size) => {
                writes += 1;

                return writes === 1 ? fake.driver.write(target, size) : Promise.reject(new Error('ssh dropped'));
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: (line) => log.push(line),
            record: (lane, record) => records.set(lane, record),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
            clockMs: () => Promise.resolve(0),
        });

        await session.prepare(lane1);
        await session.readEnd(lane1);
        await expect(session.finish(lane1)).resolves.toBeUndefined();

        expect(records.get(lane1)?.resetStatus).toBe('failed');
        expect(log.some((line) => line.startsWith('TEXT-SIZE RESET FAILED lane=android-1 device=emulator-5560'))).toBe(
            true,
        );
        expect(session.failed()).toBe(true);
    });

    it('a hung driver call times out and counts as a failed reset', async () => {
        const fake = fakeDriver('1.0');
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        let writes = 0;
        const driver: TextSizeDriver = {
            ...fake.driver,
            write: (target, size) => {
                writes += 1;

                return writes === 1 ? fake.driver.write(target, size) : new Promise<void>(() => undefined);
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
            clockMs: () => Promise.resolve(0),
        });

        await session.prepare(lane1);
        await session.finish(lane1);

        expect(records.get(lane1)?.resetStatus).toBe('failed');
    });

    it('skips a lane whose write was never attempted', async () => {
        const { session, calls } = setup('1.0', { lanes: [lane1, lane2] });

        await session.finish(lane2);

        expect(calls).toEqual([]);
    });

    it('records no end for a killed run, so the lane is not valid', async () => {
        const { session, records } = setup('1.0');

        await session.prepare(lane1);

        expect(records.get(lane1)?.end).toBeUndefined();
        expect(session.endsAsRequested()).toBe(false);
    });
});

describe('the shot window (K3, N7)', () => {
    function withClock(listing: (from: number, to: number) => Promise<readonly string[]>) {
        const fake = fakeDriver('1.0');
        const log: string[] = [];
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        let ticks = 100;
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: (line) => log.push(line),
            record: (lane, record) => records.set(lane, record),
            clockMs: () => {
                ticks += 100;

                return Promise.resolve(ticks);
            },
            shotsBetween: (_lane, from, to) => listing(from, to),
            callTimeoutMs: 50,
        });

        return { session, log, records };
    }

    it('lists shots between the host clock at PREPARE and at FINISH, both read from the lane host', async () => {
        const windows: [number, number][] = [];
        const { session, records } = withClock((from, to) => {
            windows.push([from, to]);

            return Promise.resolve(['inside.png']);
        });

        await session.prepare(lane1);
        await session.finish(lane1);

        expect(windows).toEqual([[200, 300]]);
        expect(records.get(lane1)?.shots).toEqual(['inside.png']);
    });

    it('a listing that fails is logged and never blocks the reset', async () => {
        const { session, log, records } = withClock(() => Promise.reject(new Error('ssh dropped')));

        await session.prepare(lane1);
        await session.finish(lane1);

        expect(log).toContain('lane android-1 shots not listed: ssh dropped');
        expect(records.get(lane1)).toMatchObject({ resetStatus: 'ok' });
        expect(records.get(lane1)?.shots).toBe('not-collected');
    });
});

describe('failures of the bookkeeping never stop the reset (H1)', () => {
    it('a record that cannot be written marks the run failed but the device is still reset', async () => {
        const fake = fakeDriver('1.0');
        const log: string[] = [];
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: (line) => log.push(line),
            record: () => {
                throw new Error('ENOSPC');
            },
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
        });

        await session.prepare(lane1);
        await expect(session.finish(lane1)).resolves.toBeUndefined();

        expect(fake.calls).toContain('write emulator-5560 default');
        expect(session.failed()).toBe(true);
        expect(log.some((line) => line.includes('TEXT-SIZE RECORD FAILED') && line.includes('ENOSPC'))).toBe(true);
    });

    it('a write that throws in prepare still counts as attempted, so finish resets', async () => {
        const fake = fakeDriver('1.0');
        const driver: TextSizeDriver = { ...fake.driver, write: () => Promise.reject(new Error('boom')) };
        const writes: string[] = [];
        const recovering: TextSizeDriver = {
            ...driver,
            write: (target, size) => {
                writes.push(size);

                return writes.length === 1 ? Promise.reject(new Error('boom')) : fake.driver.write(target, size);
            },
        };
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => recovering,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
        });

        await expect(session.prepare(lane1)).rejects.toThrow('boom');
        await session.finish(lane1);

        expect(writes).toEqual(['largest', 'default']);
        expect(records.get(lane1)?.written).toBeUndefined();
    });
});

describe('the guard holds for every driver call (M3, M4)', () => {
    it('refuses the write when the lock is lost after the read', async () => {
        let asked = 0;
        const { session, calls } = setup('1.0', { held: () => (asked += 1) <= 1 });

        await expect(session.prepare(lane1)).rejects.toSatisfy(isTextSizeRefusedError);
        expect(calls).toEqual(['read emulator-5560']);
    });

    it('refuses a lane whose platform is not the driver platform', async () => {
        const fake = fakeDriver('1.0');
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [{ platform: 'ios', index: 1, device: 'sim' }],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
        });

        await expect(session.prepare({ platform: 'ios', index: 1, device: 'sim' })).rejects.toSatisfy(
            isTextSizeRefusedError,
        );
        expect(fake.calls).toEqual([]);
    });

    it('a prepare that hangs times out instead of holding the lock for good', async () => {
        const fake = fakeDriver('1.0');
        const hanging: TextSizeDriver = { ...fake.driver, read: () => new Promise<string | null>(() => undefined) };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => hanging,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await expect(session.prepare(lane1)).rejects.toThrow(/timed out/u);
    });

    it('finish after the lock is lost makes no driver call and reports the failed reset', async () => {
        let held = true;
        const { session, calls, log } = setup('1.0', { held: () => held });

        await session.prepare(lane1);
        held = false;
        calls.length = 0;
        await session.finish(lane1);

        expect(calls).toEqual([]);
        expect(log.some((line) => line.startsWith('TEXT-SIZE RESET FAILED lane=android-1'))).toBe(true);
        expect(session.failed()).toBe(true);
    });
});

describe('what the run prints (H3, N7)', () => {
    it('logs how long prepare and finish took, per lane', async () => {
        const { session, log } = setup('1.0');

        await session.prepare(lane1);
        await session.finish(lane1);

        expect(log.some((line) => /^lane android-1 text size prepare took \d+ ms$/u.test(line))).toBe(true);
        expect(log.some((line) => /^lane android-1 text size finish took \d+ ms$/u.test(line))).toBe(true);
    });

    it('a missing end names the device and the requested value', async () => {
        const fake = fakeDriver('1.0');
        let reads = 0;
        const flaky: TextSizeDriver = {
            ...fake.driver,
            read: (target) => {
                reads += 1;

                return reads <= 2 ? fake.driver.read(target) : Promise.reject(new Error('gone'));
            },
        };
        const log: string[] = [];
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => flaky,
            requested: 'largest',
            runStamp: 's',
            log: (line) => log.push(line),
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
        });

        await session.prepare(lane1);
        await session.readEnd(lane1);

        expect(log).toContain(
            'TEXT-SIZE FAILED lane=android-1 device=emulator-5560 phase=end requested=2.0 read=missing',
        );
    });

    it('endsAsRequested is false when ANY lane ends wrong (two lanes)', async () => {
        const fake = fakeDriver('1.0');
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1, lane2],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 50,
        });

        await session.prepare(lane1);
        await session.prepare(lane2);
        await session.readEnd(lane1);
        fake.set('1.0');
        await session.readEnd(lane2);

        expect(session.endsAsRequested()).toBe(false);
    });
});

describe('an abandoned prepare cannot write after the reset (N1)', () => {
    useFakeClock();

    it('a read that resolves after the timeout is followed by no write, and finish still resets', async () => {
        const fake = fakeDriver('1.0');
        const calls: string[] = [];
        let first = true;
        const slow: TextSizeDriver = {
            ...fake.driver,
            read: (target) => {
                calls.push('read');

                if (first) {
                    first = false;

                    return new Promise((resolve) => {
                        setTimeout(() => {
                            resolve('1.0');
                        }, 60);
                    });
                }

                return fake.driver.read(target);
            },
            write: (target, size) => {
                calls.push(`write ${size}`);

                return fake.driver.write(target, size);
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => slow,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await expect(drive(session.prepare(lane1))).rejects.toThrow(/timed out/u);
        await drive(session.finish(lane1));
        await vi.advanceTimersByTimeAsync(80);

        expect(calls).toContain('write default');
        expect(calls).not.toContain('write largest');
    });

    it('platform mismatch is refused for the very lane object that is in the run', async () => {
        const ios = { platform: 'ios', index: 1, device: 'sim' } as const;
        const fake = fakeDriver('1.0');
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [ios],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await expect(session.prepare(ios)).rejects.toThrow(/not one of this run's lanes/u);
        expect(fake.calls).toEqual([]);
    });

    it('a lane refused before its first record makes endsAsRequested false', async () => {
        const { session } = setup('1.0', { held: () => false });

        await drive(session.prepare(lane1).catch(() => undefined));

        expect(session.endsAsRequested()).toBe(false);
    });

    it('resets before the record of the reset and before the shot listing', async () => {
        const fake = fakeDriver('1.0');
        const order: string[] = [];
        const driver: TextSizeDriver = {
            ...fake.driver,
            write: (target, size) => {
                order.push(`write ${size}`);

                return fake.driver.write(target, size);
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (_lane, record) => order.push(`record ${record.resetStatus ?? '-'}`),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => {
                order.push('list');

                return Promise.resolve([]);
            },
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1));
        await drive(session.readEnd(lane1));
        order.length = 0;
        await drive(session.finish(lane1));

        expect(order).toEqual(['write default', 'list', 'record ok']);
    });

    it('reads end once even if readEnd and finish both ask', async () => {
        const { session, calls } = setup('1.0');

        await drive(session.prepare(lane1));
        await drive(session.readEnd(lane1));
        const reads = calls.filter((call) => call.startsWith('read')).length;
        await drive(session.finish(lane1));

        expect(calls.filter((call) => call.startsWith('read'))).toHaveLength(reads + 1);
    });
});

describe('an abandoned prepare after the run is over (P1, P2, P4)', () => {
    useFakeClock();

    function slowFirstRead(delayMs: number, options: { sendWrite?: boolean } = {}) {
        const readDelay = options.sendWrite === true ? 0 : delayMs;
        const fake = fakeDriver('1.0');
        const calls: string[] = [];
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        let reads = 0;
        const driver: TextSizeDriver = {
            ...fake.driver,
            read: (target) => {
                reads += 1;
                calls.push(`read ${String(reads)}`);

                if (reads === 1) {
                    return new Promise((resolve) => {
                        setTimeout(() => {
                            resolve('1.0');
                        }, readDelay);
                    });
                }

                return fake.driver.read(target);
            },
            write: (target, size) => {
                calls.push(`write ${size} sent`);

                if (options.sendWrite === true && size === 'largest') {
                    return new Promise<void>((resolve) =>
                        setTimeout(() => {
                            calls.push('write largest landed');
                            resolve();
                        }, delayMs),
                    );
                }

                return fake.driver.write(target, size).then(() => {
                    calls.push(`write ${size} landed`);

                    return undefined;
                });
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        return { session, calls, records };
    }

    it('a read that returns after finish does not overwrite the finished record', async () => {
        const { session, records } = slowFirstRead(120);

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));
        const finished = records.get(lane1);
        await vi.advanceTimersByTimeAsync(200);

        expect(finished?.resetStatus).toBe('ok');
        expect(records.get(lane1)).toBe(finished);
    });

    it('a write sent before the timeout that is still in flight at the reset fails the lane closed', async () => {
        const { session, records } = slowFirstRead(120, { sendWrite: true });

        // The first read returns at once; the first write is sent, then hangs well past the 20 ms timeout and the wait.
        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));

        expect(records.get(lane1)?.resetStatus).toBe('failed');
        expect(session.failed()).toBe(true);
        await vi.advanceTimersByTimeAsync(150);
    });

    it('a write that lands during the reset readback still fails the reset (R1)', async () => {
        const fake = fakeDriver('1.0');
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        let landLargest: () => void = () => undefined;
        let resetSent = false;
        const driver: TextSizeDriver = {
            ...fake.driver,
            write: (target, size) => {
                if (size === 'largest') {
                    // The first write is sent and stays stuck until the test lands it.
                    return new Promise<void>((resolve) => {
                        landLargest = resolve;
                    });
                }

                resetSent = true;

                return fake.driver.write(target, size);
            },
            read: async (target) => {
                if (resetSent) {
                    // The reset readback: the stuck write lands before this read settles.
                    landLargest();
                    await new Promise((resolve) => setImmediate(resolve));
                }

                return fake.driver.read(target);
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));

        expect(records.get(lane1)?.resetStatus).toBe('failed');
        expect(session.failed()).toBe(true);
    });

    it('the baseline record of a lane whose first read hung names the driver device id (S4)', async () => {
        const fake = fakeDriver('1.0');
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        const driver: TextSizeDriver = {
            ...fake.driver,
            deviceIdOf: () => 'UDID-1',
            read: (target) =>
                target.id === 'UDID-1' && records.size === 0 ? new Promise(() => undefined) : fake.driver.read(target),
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });
        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));

        expect(records.get(lane1)?.device).toBe('UDID-1');
    });

    it('a deviceIdOf that throws at finish still gets the baseline record and a failed reset (S4)', async () => {
        const fake = fakeDriver('1.0');
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        let asked = 0;
        const driver: TextSizeDriver = {
            ...fake.driver,
            // The guard for the first read succeeds; the device then goes away.
            deviceIdOf: (lane) => {
                asked += 1;

                if (asked > 1) {
                    throw new Error('device gone');
                }

                return lane.device;
            },
            read: () => new Promise(() => undefined),
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));

        expect(records.get(lane1)?.device).toBe('emulator-5560');
        expect(records.get(lane1)?.resetStatus).toBe('failed');
    });

    it('a throwing log cannot stop the reset when the end readback is wrong (GATE)', async () => {
        const fake = fakeDriver('1.0');
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => {
                throw new Error('stdout closed');
            },
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1));
        fake.set('1.0');
        await drive(session.finish(lane1));

        expect(fake.calls).toContain('write emulator-5560 default');
    });

    it('a record that cannot be written means the run does not end as requested (GATE)', async () => {
        const fake = fakeDriver('1.0');
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => {
                throw new Error('disk full');
            },
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1));
        await drive(session.readEnd(lane1));

        expect(session.failed()).toBe(true);
        expect(session.endsAsRequested()).toBe(false);
    });

    it('a start that was never read is absent from the record, not null (GATE)', async () => {
        const fake = fakeDriver('1.0');
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        const driver: TextSizeDriver = {
            ...fake.driver,
            write: () => Promise.reject(new Error('adb offline')),
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1).catch(() => undefined));

        expect(records.get(lane1)).toBeDefined();
        expect('start' in (records.get(lane1) ?? {})).toBe(false);
    });

    it('a prepare that times out leaves the session failed even when the end and reset read fine (GATE)', async () => {
        const fake = fakeDriver('1.0');
        let reads = 0;
        const driver: TextSizeDriver = {
            ...fake.driver,
            // The start read (the second read) hangs; the end and reset reads answer.
            read: (target) => {
                reads += 1;

                return reads === 2 ? new Promise(() => undefined) : fake.driver.read(target);
            },
        };
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.readEnd(lane1));
        await drive(session.finish(lane1));

        expect(session.failed()).toBe(true);
        expect(session.endsAsRequested()).toBe(false);
    });

    it('a hung write that returns after finish leaves the finished record unchanged (P1)', async () => {
        const { session, records, calls } = slowFirstRead(120, { sendWrite: true });

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));
        const finished = records.get(lane1);
        await vi.advanceTimersByTimeAsync(200);

        expect(calls).toContain('write largest landed');
        expect(records.get(lane1)).toBe(finished);
        expect(finished?.written).toBeUndefined();
    });

    it('a hung start read that returns after finish leaves the finished record unchanged (P1)', async () => {
        const fake = fakeDriver('1.0');
        let reads = 0;
        const driver: TextSizeDriver = {
            ...fake.driver,
            read: (target) => {
                reads += 1;

                if (reads === 2) {
                    return new Promise((resolve) => {
                        setTimeout(() => {
                            resolve('2.0');
                        }, 120);
                    });
                }

                return fake.driver.read(target);
            },
        };
        const records = new Map<FakeLane, TextSizeLaneRecord>();
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: (lane, record) => records.set(lane, record),
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        // Read 1 and the write return at once; read 2 (the start read) hangs past the timeout and the finish wait.
        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));
        const finished = records.get(lane1);
        await vi.advanceTimersByTimeAsync(200);

        expect(records.get(lane1)).toBe(finished);
        expect(finished?.start).not.toBe('2.0');
    });

    it('a write that lands inside the finish wait is reset after it lands, and the reset is ok', async () => {
        const { session, calls, records } = slowFirstRead(30, { sendWrite: true });

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));

        expect(records.get(lane1)?.resetStatus).toBe('ok');
        expect(calls.indexOf('write largest landed')).toBeGreaterThan(-1);
        expect(calls.indexOf('write largest landed')).toBeLessThan(calls.indexOf('write default sent'));
    });

    it('waits for an abandoned body that settles inside the wait, so its last write comes before the reset', async () => {
        const { session, calls } = slowFirstRead(30);

        await drive(session.prepare(lane1).catch(() => undefined));
        await drive(session.finish(lane1));

        expect(calls).not.toContain('write largest sent');
        expect(calls.indexOf('write default sent')).toBeGreaterThan(calls.indexOf('read 1'));
    });

    it('two lanes: one ends as requested and one is refused before its first record, so the run is not held', async () => {
        const fake = fakeDriver('1.0');
        let asked = 0;
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => (asked += 1) <= 4 },
            lanes: [lane1, lane2],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => undefined,
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1));
        await drive(session.readEnd(lane1));
        await drive(session.prepare(lane2).catch(() => undefined));

        expect(session.endsAsRequested()).toBe(false);
    });

    it('a log that throws cannot stop finish', async () => {
        const fake = fakeDriver('1.0');
        const session = openTextSizeSession<FakeLane>({
            lock: { holds: () => true },
            lanes: [lane1],
            driverOf: () => fake.driver,
            requested: 'largest',
            runStamp: 's',
            log: () => {
                throw new Error('stdout closed');
            },
            record: () => undefined,
            clockMs: () => Promise.resolve(0),
            shotsBetween: () => Promise.resolve([]),
            callTimeoutMs: 20,
        });

        await drive(session.prepare(lane1).catch(() => undefined));
        await expect(drive(session.finish(lane1))).resolves.toBeUndefined();
    });
});
