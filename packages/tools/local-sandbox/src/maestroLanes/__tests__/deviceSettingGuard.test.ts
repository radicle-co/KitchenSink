/**
 * The generic device-setting engine (LOCALEDOOR T2), run with a fake two-value setting so no text-size or locale word
 * can hide in it: refusals, call order, the words of every log line, the record, the reset and the timeouts. The
 * text-size suite (`textSizeGuard.test.ts`) keeps proving the real setting through the same engine.
 */
import { describe, expect, it } from 'vitest';

import { drive, installFakeClock } from '../__fixtures__/fakeClock.js';
import {
    isDeviceSettingRefusedError,
    openDeviceSettingSession,
    type DeviceSetting,
    type DeviceSettingDriver,
    type DeviceSettingLaneRecord,
    type GuardedTarget,
} from '../deviceSettingGuard.js';

type Mood = 'calm' | 'loud';

const MOOD: DeviceSetting<Mood> = {
    label: 'mood',
    tag: 'MOOD',
    key: 'mood',
    recordFile: 'mood.json',
    defaultValue: 'calm',
    valueOf: (_platform, value) => (value === 'loud' ? 'L' : 'C'),
    classify: (_platform, raw) => {
        if (raw === 'L') {
            return 'loud';
        }

        return raw === 'C' || raw === null ? 'calm' : 'other';
    },
};

interface FakeLane {
    readonly platform: 'android' | 'ios';
    readonly index: number;
    readonly device: string;
}

const lane1: FakeLane = { platform: 'android', index: 1, device: 'emulator-5560' };

installFakeClock();

function setup(
    initial: string | null,
    extra: {
        held?: () => boolean;
        requested?: Mood;
        stuck?: boolean;
        resetThrows?: boolean;
        write?: (target: GuardedTarget, value: Mood) => Promise<void>;
    } = {},
) {
    const calls: string[] = [];
    let current = initial;
    const driver: DeviceSettingDriver<Mood> = {
        platform: 'android',
        deviceIdOf: (lane) => lane.device,
        read: (target) => {
            calls.push(`read ${target.id}`);

            return Promise.resolve(extra.stuck === true ? 'L' : current);
        },
        write:
            extra.write ??
            ((target, value) => {
                calls.push(`write ${target.id} ${value}`);

                if (extra.resetThrows === true && value === 'calm') {
                    return Promise.reject(new Error('boom'));
                }

                current = MOOD.valueOf('android', value);

                return Promise.resolve();
            }),
    };
    const log: string[] = [];
    const records = new Map<FakeLane, DeviceSettingLaneRecord>();
    const session = openDeviceSettingSession<Mood, FakeLane>(MOOD, {
        lock: { holds: extra.held ?? (() => true) },
        lanes: [lane1],
        driverOf: () => driver,
        requested: extra.requested ?? 'loud',
        runStamp: 'stamp-1',
        log: (line) => log.push(line),
        record: (lane, record) => records.set(lane, record),
        shotsBetween: () => Promise.resolve(['a.png']),
        callTimeoutMs: 50,
        clockMs: () => Promise.resolve(1000),
    });

    return { session, calls, log, records, set: (value: string | null) => (current = value) };
}

describe('the engine refuses before any driver call', () => {
    it('refuses without the lock, naming the setting, with zero driver calls', async () => {
        const { session, calls } = setup('C', { held: () => false });

        const error = await session.prepare(lane1).catch((caught: unknown) => caught);

        expect(isDeviceSettingRefusedError(error)).toBe(true);
        expect(error).toMatchObject({ setting: 'mood' });
        expect(error instanceof Error ? error.message : '').toContain('mood: the host lock');
        expect(calls).toEqual([]);
    });

    it('refuses a lane outside the run', async () => {
        const { session, calls } = setup('C');

        await expect(session.prepare({ platform: 'android', index: 9, device: 'emulator-5554' })).rejects.toSatisfy(
            isDeviceSettingRefusedError,
        );
        expect(calls).toEqual([]);
    });
});

describe('prepare, readEnd and finish', () => {
    it('reads, writes, reads back in that order and says so in the setting words', async () => {
        const { session, calls, log, records } = setup('C');

        await session.prepare(lane1);

        expect(calls).toEqual(['read emulator-5560', 'write emulator-5560 loud', 'read emulator-5560']);
        expect(log).toContain('lane android-1 mood: found=C wrote=L start=L requested=loud');
        expect(records.get(lane1)).toMatchObject({ found: 'C', requested: 'L', written: 'L', start: 'L' });
    });

    it('prints the setting tag on a start mismatch and fails the run', async () => {
        const { session, log } = setup('C', { write: () => Promise.resolve() });

        await expect(session.prepare(lane1)).rejects.toThrow(/MOOD FAILED/u);
        expect(log).toContain('MOOD FAILED lane=android-1 device=emulator-5560 phase=start requested=L read=C');
        expect(session.failed()).toBe(true);
    });

    it('writes the default back on finish, reads it back, and records the reset', async () => {
        const { session, calls, log, records } = setup('C');
        await session.prepare(lane1);
        calls.length = 0;

        await session.finish(lane1);

        expect(calls).toEqual(['read emulator-5560', 'write emulator-5560 calm', 'read emulator-5560']);
        expect(records.get(lane1)).toMatchObject({ end: 'L', afterReset: 'C', resetStatus: 'ok', shots: ['a.png'] });
        expect(log).toContain('lane android-1 mood=L->L found=C afterReset=C reset=ok');
        expect(session.failed()).toBe(false);
        expect(session.endsAsRequested()).toBe(true);
    });

    it('prints MOOD RESET FAILED when the reset does not read back as the default', async () => {
        // a device that reads loud whatever is written to it
        const { session, log } = setup('C', { stuck: true });
        await session.prepare(lane1);
        await session.finish(lane1);

        expect(session.failed()).toBe(true);
        expect(log.some((line) => line.startsWith('MOOD RESET FAILED lane=android-1 device=emulator-5560'))).toBe(true);
    });

    it('prints the readback that failed the reset, so the log line is the evidence', async () => {
        const { session, log } = setup('C', { stuck: true });
        await session.prepare(lane1);
        await session.finish(lane1);

        expect(log).toContain('MOOD RESET FAILED lane=android-1 device=emulator-5560 readback=L');
    });

    it('prints the error text when the reset itself throws', async () => {
        const { session, log } = setup('C', { resetThrows: true });
        await session.prepare(lane1);
        await session.finish(lane1);

        expect(log).toContain('MOOD RESET FAILED lane=android-1 device=emulator-5560 readback=error: boom');
    });

    it('does not count a session that prepared no lane as ending as requested', () => {
        const { session } = setup('C');

        expect(session.endsAsRequested()).toBe(false);
    });

    it('fails the run and names MOOD FAILED phase=end when the end readback is not the requested value', async () => {
        const { session, log, set } = setup('C');
        await session.prepare(lane1);
        set('C');

        await session.readEnd(lane1);

        expect(log).toContain('MOOD FAILED lane=android-1 device=emulator-5560 phase=end requested=L read=C');
        expect(session.endsAsRequested()).toBe(false);
    });
});

describe('timeouts', () => {
    it('times a hung prepare out, marks the run failed, refuses a later prepare write, and still resets on finish', async () => {
        const calls: string[] = [];
        const { session } = setup('C', {
            write: (target, value) => {
                calls.push(`write ${target.id} ${value}`);

                return new Promise<void>(() => undefined);
            },
        });

        await expect(drive(session.prepare(lane1))).rejects.toThrow(/timed out/u);

        expect(session.failed()).toBe(true);
        expect(calls).toEqual(['write emulator-5560 loud']);

        await expect(drive(session.prepare(lane1))).rejects.toThrow(/abandoned/u);

        expect(calls).toEqual(['write emulator-5560 loud']);

        await drive(session.finish(lane1));

        expect(calls).toEqual(['write emulator-5560 loud', 'write emulator-5560 calm']);
    });
});
