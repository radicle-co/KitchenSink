/**
 * The host lock's waiting line: runs get the lock in the order they started waiting.
 * Written red first; every case runs on a temp dir with an injected clock, liveness and boot id.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers/promises';

import { afterEach, describe, expect, it } from 'vitest';

import { acquireHostLock, acquireHostLockInOrder, isHostLockHeldError } from '../hostLock.js';
import { isLockWaitAbortedError } from '../lockWaitAbortedError.js';

const dirs: string[] = [];

afterEach(() => {
    parked.length = 0;

    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const BOOT = 'boot-a';

const lockPath = (): string => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hostLockQueue-'));
    dirs.push(dir);

    return path.join(dir, 'maestroLanes.lock');
};

const queueDir = (file: string): string => `${file}.queue`;
const tickets = (file: string): string[] =>
    existsSync(queueDir(file)) ? readdirSync(queueDir(file)).sort((a, b) => a.localeCompare(b)) : [];
// A sleep the test steps by hand: each waiter parks here, and `step` wakes every parked waiter for one more look at the
// line, then lets their promises settle. No real time passes, so no case can flake under load.
const parked: (() => void)[] = [];
const sleep = (): Promise<void> =>
    new Promise((resolve) => {
        parked.push(resolve);
    });

const step = async (): Promise<void> => {
    for (const wake of parked.splice(0)) {
        wake();
    }

    await setImmediate();
};

/** Steps the line until `promise` settles (at most 50 looks, no clock), then returns it. */
async function settled<T>(promise: Promise<T>): Promise<T> {
    const state = { done: false };

    const finish = (): void => {
        state.done = true;
    };

    void promise.then(finish, finish);

    for (let looks = 0; looks < 50 && !state.done; looks += 1) {
        await step();
    }

    return promise;
}

function plant(file: string, ms: number, pid: number, boot = BOOT): void {
    mkdirSync(queueDir(file), { recursive: true });
    writeFileSync(path.join(queueDir(file), `${String(ms)}.${String(pid)}`), `${String(pid)} ${boot} maestro:lanes\n`);
}

function join(
    file: string,
    pid: number,
    ms: number,
    isAlive: (pid: number) => boolean,
    extra: Partial<Parameters<typeof acquireHostLockInOrder>[5]> = {},
) {
    return acquireHostLockInOrder(file, pid, isAlive, BOOT, 'maestro:lanes', { now: () => ms, sleep, ...extra });
}

describe('acquireHostLockInOrder', () => {
    it('serves two waiters in the order they started waiting, not the order they polled', async () => {
        const file = lockPath();
        const alive = (pid: number) => [101, 202, 303].includes(pid);
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const order: number[] = [];
        // 202 asks LAST in call order but FIRST on the clock.
        const p303 = join(file, 303, 2000, alive).then((lock) => (order.push(303), lock));
        const p202 = join(file, 202, 1000, alive).then((lock) => (order.push(202), lock));

        await step();
        expect(order).toEqual([]);
        holder.release();
        const second = await settled(p202);
        await step();
        expect(order).toEqual([202]);
        second.release();
        (await settled(p303)).release();
        expect(order).toEqual([202, 303]);
        expect(tickets(file)).toEqual([]);
    });

    it('serves three waiters in order', async () => {
        const file = lockPath();
        const alive = (pid: number) => [101, 1, 2, 3].includes(pid);
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const order: number[] = [];
        const wait = (pid: number, ms: number) =>
            join(file, pid, ms, alive).then((lock) => {
                order.push(pid);
                lock.release();

                return pid;
            });
        const all = Promise.all([wait(3, 30), wait(1, 10), wait(2, 20)]);

        await step();
        holder.release();
        await settled(all);
        expect(order).toEqual([1, 2, 3]);
    });

    it('orders two tickets of one millisecond by pid as a number (99 before 100)', async () => {
        const file = lockPath();
        const alive = (pid: number) => [99, 100, 101].includes(pid);
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const order: number[] = [];
        const wait = (pid: number) =>
            join(file, pid, 5000, alive).then((lock) => {
                order.push(pid);
                lock.release();

                return pid;
            });
        const all = Promise.all([wait(100), wait(99)]);

        await step();
        holder.release();
        await settled(all);
        expect(order).toEqual([99, 100]);
    });

    it('skips and removes a dead-pid ticket and an other-boot ticket', async () => {
        const file = lockPath();
        plant(file, 1, 999);
        plant(file, 2, 101, 'boot-old');
        const lock = await join(file, 202, 3, (pid) => pid === 202 || pid === 101);

        expect(lock.holds()).toBe(true);
        expect(tickets(file)).toEqual([]);
        lock.release();
    });

    it('waits out a holder that took no ticket (an older door)', async () => {
        const file = lockPath();
        const alive = (pid: number) => pid === 101 || pid === 202;
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const pending = join(file, 202, 1, alive);
        let done = false;
        void pending.then(() => (done = true));

        await step();
        expect(done).toBe(false);
        holder.release();
        (await settled(pending)).release();
    });

    it('does not let a chain jump the line: a new run behind a live older ticket waits for it', async () => {
        const file = lockPath();
        const live = new Set([101, 202]);
        plant(file, 100, 202);
        // 101 just finished a run and asks again at t=200, with the lock FREE.
        const again = join(file, 101, 200, (pid) => live.has(pid));
        let done = false;
        void again.then(() => (done = true));

        await step();
        expect(done).toBe(false);
        expect(existsSync(file)).toBe(false);
        live.delete(202);
        (await settled(again)).release();
    });

    it('removes the ticket after the acquire, and after a throw', async () => {
        const file = lockPath();
        const lock = await join(file, 202, 1, () => true);

        expect(tickets(file)).toEqual([]);
        lock.release();
        writeFileSync(file, 'garbage\n');
        await expect(join(file, 202, 2, () => true)).rejects.toThrow(/holds no pid/u);
        expect(tickets(file)).toEqual([]);
    });

    it('removes the ticket when the wait is aborted', async () => {
        const file = lockPath();
        const alive = () => true;
        acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const controller = new AbortController();
        const pending = join(file, 202, 1, alive, { signal: controller.signal });

        await step();
        expect(tickets(file)).toEqual(['1.202']);
        controller.abort();
        const caught = await settled(pending).catch((error: unknown) => error);

        expect(isLockWaitAbortedError(caught)).toBe(true);
        expect(tickets(file)).toEqual([]);
    });

    it('--no-wait throws HostLockHeldError at once and leaves no ticket', async () => {
        const file = lockPath();
        const alive = () => true;
        acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const caught = await join(file, 202, 1, alive, { wait: false }).catch((error: unknown) => error);

        expect(isHostLockHeldError(caught)).toBe(true);
        expect(tickets(file)).toEqual([]);
    });

    it('recovers a crashed holder: the head reclaims a dead holder lock', async () => {
        const file = lockPath();
        acquireHostLock(file, 101, () => true, BOOT, 'maestro:lanes');
        const lock = await join(file, 202, 1, (pid) => pid === 202);

        expect(lock.reclaimedFrom).toBe(101);
        lock.release();
    });

    it("ignores another waiter's private file, and leaves a whole ticket that it removes at the end", async () => {
        const file = lockPath();
        const alive = () => true;
        acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        // A private file mid-write (what a waiter has before it links its ticket) must be ignored.
        mkdirSync(queueDir(file), { recursive: true });
        writeFileSync(path.join(queueDir(file), '303.tmp'), '');
        const controller = new AbortController();
        const pending = join(file, 202, 1, alive, { signal: controller.signal });

        await step();
        expect(readdirSync(queueDir(file)).filter((name) => /^\d+\.\d+$/u.test(name))).toEqual(['1.202']);
        // Whole on arrival: the linked ticket already holds its full content.
        expect(readFileSync(path.join(queueDir(file), '1.202'), 'utf8')).toBe(`202 ${BOOT} maestro:lanes\n`);
        controller.abort();
        await pending.catch(() => undefined);
        // The private file is the waiter's own and is gone; a stray one of another waiter is left alone.
        expect(readdirSync(queueDir(file)).sort((a, b) => a.localeCompare(b))).toEqual(['303.tmp']);
    });

    it('keeps its place when its own ticket vanishes mid-wait (sweep, rm, folder removed)', async () => {
        const file = lockPath();
        const alive = () => true;
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        const pending = join(file, 202, 1000, alive);
        let done = false;
        void pending.then(() => (done = true));

        await step();
        rmSync(queueDir(file), { recursive: true, force: true });
        plant(file, 2000, 303);
        await step();
        expect(tickets(file)).toEqual(['1000.202', '2000.303']);
        holder.release();
        (await settled(pending)).release();
        expect(done).toBe(true);
    });

    it('tells every waiter the holder, once, then only when the place or the holder changes', async () => {
        const file = lockPath();
        const alive = () => true;
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        plant(file, 1, 303);
        const told: string[] = [];
        // Behind 303, so 202 is NOT the head and still has to hear the holder.
        const pending = join(file, 202, 2, alive, {
            onWait: (place: { ahead: number; holder?: string }) =>
                told.push(`${String(place.ahead)} ${place.holder ?? 'none'}`),
        });

        await step();
        expect(told).toEqual(['1 pid 101 (maestro:lanes)']);
        rmSync(path.join(queueDir(file), '1.303'));
        await step();
        expect(told).toEqual(['1 pid 101 (maestro:lanes)', '0 pid 101 (maestro:lanes)']);
        holder.release();
        (await settled(pending)).release();
    });

    it('tells a waiter again when the holder changes and its place does not', async () => {
        const file = lockPath();
        const alive = () => true;
        const holder = acquireHostLock(file, 101, alive, BOOT, 'maestro:lanes');
        plant(file, 1, 303);
        const told: string[] = [];
        const pending = join(file, 202, 2, alive, {
            onWait: (place) => told.push(`${String(place.ahead)} ${place.holder ?? 'none'}`),
        });

        await step();
        holder.release();
        // 404 took the lock without a ticket (an older door): 202 is still second in line behind 303.
        const other = acquireHostLock(file, 404, alive, BOOT, 'maestro:lanes');

        await step();
        expect(told).toEqual(['1 pid 101 (maestro:lanes)', '1 pid 404 (maestro:lanes)']);
        other.release();
        rmSync(path.join(queueDir(file), '1.303'));
        (await settled(pending)).release();
    });

    it('drops a ticket that names no boot id, so it cannot block the line', async () => {
        const file = lockPath();
        mkdirSync(queueDir(file), { recursive: true });
        writeFileSync(path.join(queueDir(file), '1.303'), 'x\n');
        const lock = await join(file, 202, 2, () => true);

        expect(lock.holds()).toBe(true);
        expect(tickets(file)).toEqual([]);
        lock.release();
    });
});
