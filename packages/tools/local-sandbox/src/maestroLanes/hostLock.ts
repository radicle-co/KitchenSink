/**
 * The host lock: one lane orchestrator per machine.
 *
 * Two orchestrators on one host share the queue consumers, the local database and the Clerk pool lanes, and the second
 * one's exit trap killed the first one's consumer (the "queued reset" defect). So the lock file holds the owner's pid; a
 * second orchestrator is refused and told that pid, and a lock whose pid is dead is reclaimed.
 *
 * ⛔ The pid is written to a private file which is then LINKED into place: `link` fails with `EEXIST` atomically and
 * the lock is never seen half-written, so an unreadable lock is damage, never a holder mid-write, and is refused. A
 * dead lock is reclaimed by RENAMING it aside first: only one process can rename that file, and one that renamed a
 * fresh lock instead (a race it lost) puts it back and refuses.
 *
 * ⛔ The lock holds the pid AND the boot id. A machine restart mid-run leaves the file behind and starts pids again from
 * low numbers, so the dead holder's pid can belong to a live, unrelated process; a lock from another boot is dead
 * whatever its pid says. A lock with no boot id (the earlier format) is judged by its pid alone.
 */
import { existsSync, linkSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';

/** A second orchestrator found the lock held by a live process. */
export class HostLockHeldError extends Error {
    readonly holderPid: number;

    /** @param holderDoor - The door the HOLDER took the lock for, or `undefined` for a lock file that does not say. */
    constructor(file: string, holderPid: number, holderDoor: string | undefined) {
        const who = holderDoor === undefined ? '' : `${holderDoor} `;

        super(`another ${who}run (pid ${holderPid}) holds ${file} - wait for it, or stop it`);
        this.name = 'HostLockHeldError';
        this.holderPid = holderPid;
        Object.setPrototypeOf(this, HostLockHeldError.prototype);
    }
}

export const isHostLockHeldError = (value: unknown): value is HostLockHeldError => value instanceof HostLockHeldError;

export interface HostLock {
    /** The pid of a dead (or earlier-boot) holder this acquire reclaimed the lock from, if any. */
    readonly reclaimedFrom?: number;
    /** Whether the lock file still names this handle's pid and boot id (re-read from disk each call). */
    holds(): boolean;
    /** Removes the lock if it still holds this pid. */
    release(): void;
}

/**
 * Whether a pid is a live process. `EPERM` means it exists under another user, so it is alive.
 *
 * @sideEffect Signals the process with signal 0.
 */
export function pidIsAlive(pid: number): boolean {
    try {
        process.kill(pid, 0);

        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM';
    }
}

/**
 * This machine's boot id (Linux), or `unknown` where the kernel does not state one: then every lock is judged by its pid.
 *
 * @sideEffect Reads `/proc`.
 */
export function currentBootId(): string {
    const file = '/proc/sys/kernel/random/boot_id';

    return existsSync(file) ? readFileSync(file, 'utf8').trim() : 'unknown';
}

interface Holder {
    readonly pid: number;
    readonly bootId?: string;
    /** The door the holder named; a lock written before this field existed has none. */
    readonly door?: string;
}

const readHolder = (file: string): Holder | undefined => {
    const match = /^([1-9]\d*)(?: (\S+))?(?: (\S+))?$/u.exec(readFileSync(file, 'utf8').trim());

    return match === null
        ? undefined
        : {
              pid: Number(match[1]),
              ...(match[2] === undefined ? {} : { bootId: match[2] }),
              ...(match[3] === undefined ? {} : { door: match[3] }),
          };
};

/** Whether an error carries this `errno` code (`ENOENT`, `EEXIST`). Pure. */
export const isCode = (error: unknown, code: string): boolean =>
    (error as NodeJS.ErrnoException | undefined)?.code === code;

/**
 * Take the host lock, or throw.
 *
 * @sideEffect Creates, renames and deletes files beside `file`.
 * @param file - The lock file.
 * @param pid - This process's pid.
 * @param isAlive - Whether a pid is live (injected; {@link pidIsAlive} in production).
 * @param bootId - This boot's id ({@link currentBootId} in production).
 * @param door - The command the lock is taken for, written into the lock file, so a second door can name who holds it.
 * @throws {HostLockHeldError} When a live process holds it; an `Error` when the lock holds no pid.
 */
export function acquireHostLock(
    file: string,
    pid: number,
    isAlive: (pid: number) => boolean,
    bootId: string,
    door: string,
): HostLock {
    const mine = `${file}.${pid}`;
    writeFileSync(mine, `${pid} ${bootId} ${door}\n`);

    let reclaimedFrom: number | undefined;

    try {
        for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
                linkSync(mine, file);

                const holds = (): boolean => {
                    try {
                        const now = readHolder(file);

                        return now?.pid === pid && now.bootId === bootId;
                    } catch (error) {
                        if (isCode(error, 'ENOENT')) {
                            return false;
                        }

                        throw error;
                    }
                };

                return {
                    ...(reclaimedFrom === undefined ? {} : { reclaimedFrom }),
                    holds,
                    release: () => {
                        try {
                            if (holds()) {
                                unlinkSync(file);
                            }
                        } catch (error) {
                            if (!isCode(error, 'ENOENT')) {
                                throw error;
                            }
                        }
                    },
                };
            } catch (error) {
                if (!isCode(error, 'EEXIST')) {
                    throw error;
                }
            }

            const holder = readHolder(file);

            if (holder === undefined) {
                throw new Error(`${file} holds no pid - remove it by hand if no ${door} run is going`);
            }

            const sameBoot = holder.bootId === undefined || holder.bootId === bootId;

            if (sameBoot && isAlive(holder.pid)) {
                throw new HostLockHeldError(file, holder.pid, holder.door);
            }

            const aside = `${file}.stale.${pid}`;
            renameSync(file, aside);
            const renamed = readHolder(aside);

            if (renamed?.pid !== holder.pid || renamed.bootId !== holder.bootId) {
                // Another reclaimer took the lock between the read and the rename: give its lock back.
                renameSync(aside, file);
                throw new HostLockHeldError(file, renamed?.pid ?? holder.pid, renamed?.door ?? holder.door);
            }

            unlinkSync(aside);
            reclaimedFrom = holder.pid;
        }

        throw new Error(`could not take ${file}`);
    } finally {
        rmSync(mine, { force: true });
    }
}

export interface OrderedAcquireOptions {
    /** The clock, in ms since the epoch: the order of the line. */
    readonly now: () => number;
    readonly sleep: (ms: number) => Promise<void>;
    /** Ends the wait: the ticket is removed and the call rejects. */
    readonly signal?: AbortSignal;
    /** `false` is the earlier try-once behaviour: a held lock throws at once and no ticket is taken. Default `true`. */
    readonly wait?: boolean;
    /** Told the place in line and the holder, once, then only when either changes. */
    readonly onWait?: (place: { readonly ahead: number; readonly holder?: string }) => void;
}

/**
 * Take the host lock in the order runs started waiting.
 *
 * @sideEffect Creates and removes tickets and the lock.
 */
export function acquireHostLockInOrder(
    _file: string,
    _pid: number,
    _isAlive: (pid: number) => boolean,
    _bootId: string,
    _door: string,
    _options: OrderedAcquireOptions,
): Promise<HostLock> {
    return Promise.reject(new Error('not implemented'));
}
