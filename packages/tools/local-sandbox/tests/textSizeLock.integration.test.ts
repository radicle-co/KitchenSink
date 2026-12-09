/**
 * The text-size guard over the REAL host lock file (no fake lock): a write goes through only while this handle's pid and
 * boot id are in the file, and a second orchestrator is refused while the first holds it.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { acquireHostLock, isHostLockHeldError } from '../src/maestroLanes/hostLock.js';
import { isTextSizeRefusedError, openTextSizeSession, type TextSizeDriver } from '../src/maestroLanes/textSizeGuard.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const lane = { platform: 'android', index: 1, device: 'emulator-5556' } as const;

function setup() {
    const dir = mkdtempSync(path.join(tmpdir(), 'textSizeLock-'));
    dirs.push(dir);
    const file = path.join(dir, 'maestroLanes.lock');
    const alive = (pid: number): boolean => pid === 101 || pid === 202;
    const lock = acquireHostLock(file, 101, alive, 'boot-a', 'maestro:lanes');
    const calls: string[] = [];
    const driver: TextSizeDriver = {
        platform: 'android',
        deviceIdOf: (target) => target.device,
        read: () => {
            calls.push('read');

            return Promise.resolve('2.0');
        },
        write: () => {
            calls.push('write');

            return Promise.resolve();
        },
    };
    const session = openTextSizeSession({
        lock,
        lanes: [lane],
        driverOf: () => driver,
        requested: 'largest',
        runStamp: 's',
        log: () => undefined,
        record: () => undefined,
        shotsBetween: () => Promise.resolve([]),
        callTimeoutMs: 100,
        clockMs: () => Promise.resolve(0),
    });

    return { file, alive, lock, session, calls };
}

describe('the guard over the real host lock', () => {
    it('writes while the lock is held and refuses after it is released, with no driver call', async () => {
        const { lock, session, calls } = setup();

        await session.prepare(lane);
        expect(calls).toEqual(['read', 'write', 'read']);

        lock.release();
        calls.length = 0;
        await expect(session.prepare(lane)).rejects.toSatisfy(isTextSizeRefusedError);
        expect(calls).toEqual([]);
    });

    it('refuses once another process owns the file, even though this handle was never released', async () => {
        const { file, session, calls } = setup();

        writeFileSync(file, '202 boot-a maestro:lanes\n');
        await expect(session.prepare(lane)).rejects.toSatisfy(isTextSizeRefusedError);
        expect(calls).toEqual([]);
    });

    it('refuses a second orchestrator while the first holds the lock', () => {
        const { file, alive } = setup();

        let caught: unknown;

        try {
            acquireHostLock(file, 202, alive, 'boot-a', 'maestro:lanes');
        } catch (error) {
            caught = error;
        }

        expect(isHostLockHeldError(caught)).toBe(true);
    });
});
