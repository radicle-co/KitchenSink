import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { acquireHostLock, currentBootId, isHostLockHeldError } from '../hostLock.js';

const dirs: string[] = [];

afterEach(() => {
    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

function lockPath(): string {
    const dir = mkdtempSync(path.join(tmpdir(), 'hostLock-'));
    dirs.push(dir);

    return path.join(dir, 'maestroLanes.lock');
}

const alive = (pids: readonly number[]) => (pid: number) => pids.includes(pid);

const BOOT = 'boot-a';

describe('acquireHostLock — one orchestrator per host', () => {
    it('takes a free lock and writes its pid into it', () => {
        const file = lockPath();
        const lock = acquireHostLock(file, 101, alive([101]), BOOT, 'maestro:lanes');

        expect(readFileSync(file, 'utf8').trim()).toBe('101 boot-a maestro:lanes');
        expect(lock.reclaimedFrom).toBeUndefined();
        lock.release();
        expect(existsSync(file)).toBe(false);
    });

    it('refuses a second acquire while the holder lives, and names the holder', () => {
        const file = lockPath();
        acquireHostLock(file, 101, alive([101, 202]), BOOT, 'maestro:lanes');

        let caught: unknown;

        try {
            acquireHostLock(file, 202, alive([101, 202]), BOOT, 'maestro:lanes');
        } catch (error) {
            caught = error;
        }

        expect(isHostLockHeldError(caught)).toBe(true);
        expect(isHostLockHeldError(caught) ? caught.holderPid : 0).toBe(101);
        expect(String(caught)).toMatch(/101/u);
        expect(readFileSync(file, 'utf8').trim()).toBe('101 boot-a maestro:lanes');
    });

    it('reclaims a lock whose holder is dead', () => {
        const file = lockPath();
        writeFileSync(file, '999\n');

        expect(acquireHostLock(file, 202, alive([202]), BOOT, 'maestro:lanes').reclaimedFrom).toBe(999);

        expect(readFileSync(file, 'utf8').trim()).toBe('202 boot-a maestro:lanes');
    });

    it('refuses a lock it cannot read a pid from, rather than guessing it stale', () => {
        const file = lockPath();
        writeFileSync(file, 'not a pid\n');

        expect(() => acquireHostLock(file, 202, alive([202]), BOOT, 'maestro:lanes')).toThrow(/maestroLanes\.lock/u);
        expect(readFileSync(file, 'utf8')).toBe('not a pid\n');
    });

    it('releases only its own lock, never one another process now holds', () => {
        const file = lockPath();
        const lock = acquireHostLock(file, 101, alive([101]), BOOT, 'maestro:lanes');
        writeFileSync(file, '303 boot-a\n');

        lock.release();

        expect(readFileSync(file, 'utf8').trim()).toBe('303 boot-a');
    });

    it('lets exactly one of two reclaimers win a dead lock', () => {
        const file = lockPath();
        writeFileSync(file, '999\n');
        // The second reclaimer read the same dead pid, but runs after the first has already taken the lock.
        acquireHostLock(file, 202, alive([202, 303]), BOOT, 'maestro:lanes');

        expect(() => acquireHostLock(file, 303, alive([202, 303]), BOOT, 'maestro:lanes')).toThrow(/202/u);
        expect(readFileSync(file, 'utf8').trim()).toBe('202 boot-a maestro:lanes');
    });

    /**
     * ⛔ A machine restart mid-run (2026-11-07) leaves the lock behind, and pids start again from low numbers, so the
     * dead holder's pid can belong to a live, unrelated process. The boot id beside the pid is what tells them apart.
     */
    it('reclaims a lock taken in an earlier boot, even when its pid is live now', () => {
        const file = lockPath();
        writeFileSync(file, '101 boot-old\n');

        expect(acquireHostLock(file, 202, alive([101, 202]), BOOT, 'maestro:lanes').reclaimedFrom).toBe(101);

        expect(readFileSync(file, 'utf8').trim()).toBe('202 boot-a maestro:lanes');
    });

    it('treats a pid-only lock (the earlier format) as this boot: a live pid still holds it', () => {
        const file = lockPath();
        writeFileSync(file, '101\n');

        expect(() => acquireHostLock(file, 202, alive([101, 202]), BOOT, 'maestro:lanes')).toThrow(/101/u);
    });

    it('reads the boot id of this machine', () => {
        expect(currentBootId()).toMatch(/^[0-9a-f-]{36}$/u);
    });
});

describe('a held lock names the door of the HOLDER, not the caller', () => {
    it('local:down blocked by a running local:up says local:up', () => {
        const file = lockPath();
        acquireHostLock(file, 101, alive([101, 202]), BOOT, 'local:up');

        expect(() => acquireHostLock(file, 202, alive([101, 202]), BOOT, 'local:down')).toThrow(
            /another local:up run \(pid 101\)/u,
        );
    });

    it('a lock file written before the door was recorded says only "another run"', () => {
        const file = lockPath();
        writeFileSync(file, `101 ${BOOT}\n`);

        expect(() => acquireHostLock(file, 202, alive([101, 202]), BOOT, 'local:down')).toThrow(
            /another run \(pid 101\)/u,
        );
    });
});

describe('HostLock.holds', () => {
    it('is true while this handle owns the file, and false after release', () => {
        const file = lockPath();
        const lock = acquireHostLock(file, 101, alive([101]), BOOT, 'maestro:lanes');

        expect(lock.holds()).toBe(true);
        lock.release();
        expect(lock.holds()).toBe(false);
    });

    it('is false when the file names another pid or another boot', () => {
        const file = lockPath();
        const lock = acquireHostLock(file, 101, alive([101]), BOOT, 'maestro:lanes');

        writeFileSync(file, '202 boot-a maestro:lanes\n');
        expect(lock.holds()).toBe(false);
        writeFileSync(file, '101 boot-b maestro:lanes\n');
        expect(lock.holds()).toBe(false);
        writeFileSync(file, '101 boot-a maestro:lanes\n');
        expect(lock.holds()).toBe(true);
    });

    it('is false when the file is gone', () => {
        const file = lockPath();
        const lock = acquireHostLock(file, 101, alive([101]), BOOT, 'maestro:lanes');

        rmSync(file);
        expect(lock.holds()).toBe(false);
    });
});
