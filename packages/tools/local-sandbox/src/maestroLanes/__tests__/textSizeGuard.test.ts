import { describe, expect, it } from 'vitest';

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

/** A device whose size is `current`; `calls` is every driver call in order. */
function fakeDriver(initial: string | null, options: { onWrite?: (size: TextSize) => void } = {}) {
    const calls: string[] = [];
    let current = initial;
    const driver: TextSizeDriver = {
        platform: 'android',
        deviceIdOf: (lane) => (lane as FakeLane).device,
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
        shotsBetween: () => ['a.png'],
        callTimeoutMs: 50,
        now: () => 1000,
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
            shotsBetween: () => [],
            callTimeoutMs: 50,
            now: () => 0,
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
            shotsBetween: () => [],
            callTimeoutMs: 50,
            now: () => 0,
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
            shotsBetween: () => [],
            callTimeoutMs: 50,
            now: () => 0,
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
            shotsBetween: () => [],
            callTimeoutMs: 50,
            now: () => 0,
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
            shotsBetween: () => [],
            callTimeoutMs: 20,
            now: () => 0,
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
