/**
 * The waiting line over the REAL file system, the real clock and real process liveness: waiters are real child
 * processes (node processes that only wait), so a killed one is a truly dead pid and its ticket is truly stale.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { afterEach, describe, expect, it } from 'vitest';

import { acquireHostLock, acquireHostLockInOrder, currentBootId, pidIsAlive } from '../src/maestroLanes/hostLock.js';

const dirs: string[] = [];
const children: ChildProcess[] = [];

afterEach(() => {
    for (const child of children.splice(0)) {
        child.kill();
    }

    for (const dir of dirs.splice(0)) {
        rmSync(dir, { recursive: true, force: true });
    }
});

const pidOfNewProcess = (): number => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 120000)'], { stdio: 'ignore' });
    children.push(child);

    if (child.pid === undefined) {
        throw new Error('the helper process did not start');
    }

    return child.pid;
};

const lockFile = (): string => {
    const dir = mkdtempSync(path.join(tmpdir(), 'hostLockQueueIt-'));
    dirs.push(dir);

    return path.join(dir, 'maestroLanes.lock');
};

const fast = { now: Date.now, sleep: (ms: number) => delay(Math.min(ms, 20)) };
const join = (file: string, pid: number, clock = Date.now, signal?: AbortSignal) =>
    acquireHostLockInOrder(file, pid, pidIsAlive, currentBootId(), 'maestro:lanes', {
        ...fast,
        now: clock,
        ...(signal === undefined ? {} : { signal }),
    });

describe('the host lock waiting line, for real', () => {
    it('serves three real waiters in the order they asked, skips one killed in line, and a chain cannot jump', async () => {
        const file = lockFile();
        const holder = acquireHostLock(file, process.pid, pidIsAlive, currentBootId(), 'maestro:lanes');
        const [a, b, c, dying] = [pidOfNewProcess(), pidOfNewProcess(), pidOfNewProcess(), pidOfNewProcess()] as const;
        const order: string[] = [];
        // The killed waiter's own call lives in this test process, so it is ended by hand once the others are done.
        const stopDying = new AbortController();

        const run = async (name: string, pid: number, ms: number): Promise<void> => {
            const lock = await join(file, pid, () => ms, name === 'dying' ? stopDying.signal : undefined);
            order.push(name);
            await delay(30);
            lock.release();
        };

        const all = [run('b', b, 2000), run('a', a, 1000), run('dying', dying, 1500), run('c', c, 3000)];
        all[2]?.catch(() => undefined);

        await delay(100);
        // A dying waiter in line: kill it before the lock frees.
        children.find((child) => child.pid === dying)?.kill('SIGKILL');
        await delay(50);
        holder.release();
        // The holder's chain asks again straight away, with the real clock: it is behind every ticket in line.
        const chained = join(file, process.pid).then((lock) => {
            order.push('chain');
            lock.release();

            return order.length;
        });
        await Promise.race([Promise.all([all[0], all[1], all[3], chained]), delay(10_000)]);

        stopDying.abort();
        await delay(50);
        expect(order).toEqual(['a', 'b', 'c', 'chain']);
        expect(existsSync(`${file}.queue`) ? readdirSync(`${file}.queue`) : []).toEqual([]);
        expect(existsSync(file)).toBe(false);
    });
});
