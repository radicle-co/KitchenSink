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
import {
    existsSync,
    linkSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    unlinkSync,
    writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** The wait in line for the lock was ended by the caller's abort signal; the run never started. */
export class LockWaitAbortedError extends Error {
    constructor(file: string) {
        super(`waiting for ${file} was aborted`);
        this.name = 'LockWaitAbortedError';
        Object.setPrototypeOf(this, LockWaitAbortedError.prototype);
    }
}

export const isLockWaitAbortedError = (value: unknown): value is LockWaitAbortedError =>
    value instanceof LockWaitAbortedError;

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

/** What a lock file or a ticket holds: the owner's pid, boot id and door. Pure. */
const holderLine = (pid: number, bootId: string, door: string): string => `${String(pid)} ${bootId} ${door}\n`;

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
    writeFileSync(mine, holderLine(pid, bootId, door));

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

interface OrderedAcquireOptions {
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

/** How long a waiter sleeps between looks at the line. No `fs.watch`: it is unreliable on WSL drvfs and macOS. */
const QUEUE_POLL_MS = 2_000;

const TICKET_NAME = /^(\d+)\.(\d+)$/u;

interface Ticket {
    readonly name: string;
    readonly ms: number;
    readonly pid: number;
}

/**
 * The live tickets, oldest first, removing the dead ones. Ordered by the NUMBERS in the name: as text, pid 100 sorts
 * before pid 99. A ticket is dead on another boot or when its pid is gone.
 *
 * shortcut: within one boot a reused pid keeps a dead waiter's ticket live; the lock has the same limit, so
 * upgrade both together.
 *
 * @sideEffect Deletes dead tickets.
 */
function liveTickets(dir: string, isAlive: (pid: number) => boolean, bootId: string): Ticket[] {
    const live: Ticket[] = [];

    let names: string[];

    try {
        names = readdirSync(dir);
    } catch (error) {
        if (isCode(error, 'ENOENT')) {
            return live;
        }

        throw error;
    }

    for (const name of names) {
        const match = TICKET_NAME.exec(name);

        if (match === null) {
            continue;
        }

        const ticket = { name, ms: Number(match[1]), pid: Number(match[2]) };
        let boot: string | undefined;

        try {
            boot = readHolder(path.join(dir, name))?.bootId;
        } catch (error) {
            if (isCode(error, 'ENOENT')) {
                continue;
            }

            throw error;
        }

        if ((boot === undefined || boot === bootId) && isAlive(ticket.pid)) {
            live.push(ticket);
        } else {
            rmSync(path.join(dir, name), { force: true });
        }
    }

    return live.sort((a, b) => a.ms - b.ms || a.pid - b.pid);
}

/**
 * The holder of the lock as people read it (`pid 7 (maestro:lanes)`), or `undefined` when nobody holds it.
 *
 * @sideEffect Reads the lock file.
 */
function describeHolder(file: string): string | undefined {
    try {
        const holder = readHolder(file);

        if (holder === undefined) {
            return undefined;
        }

        const door = holder.door === undefined ? '' : ` (${holder.door})`;

        return `pid ${String(holder.pid)}${door}`;
    } catch (error) {
        if (isCode(error, 'ENOENT')) {
            return undefined;
        }

        throw error;
    }
}

/**
 * Write the ticket to a private file, then link it into place, so a reader never sees it half-written.
 *
 * @sideEffect Creates the queue folder and the ticket, and removes the private file.
 */
function linkTicket(dir: string, ticket: string, pid: number, line: string): void {
    const mine = path.join(dir, `${String(pid)}.tmp`);

    mkdirSync(dir, { recursive: true });
    writeFileSync(mine, line);

    try {
        rmSync(ticket, { force: true });
        linkSync(mine, ticket);
    } finally {
        rmSync(mine, { force: true });
    }
}

interface LineLook {
    readonly file: string;
    readonly dir: string;
    readonly name: string;
    readonly pid: number;
    readonly isAlive: (pid: number) => boolean;
    readonly bootId: string;
    readonly door: string;
}

/**
 * One look at the line: the lock when this waiter is the oldest live ticket and the lock is free, else its place and
 * the holder.
 *
 * @sideEffect Deletes dead tickets; takes the lock.
 */
function lookAtLine(
    look: LineLook,
): { readonly lock: HostLock } | { readonly ahead: number; readonly holder?: string } {
    const ahead = liveTickets(look.dir, look.isAlive, look.bootId).findIndex((entry) => entry.name === look.name);

    if (ahead === 0) {
        try {
            return { lock: acquireHostLock(look.file, look.pid, look.isAlive, look.bootId, look.door) };
        } catch (error) {
            if (!isHostLockHeldError(error)) {
                throw error;
            }
        }
    }

    const holder = describeHolder(look.file);

    return { ahead, ...(holder === undefined ? {} : { holder }) };
}

/** Sleeps one poll, or less when the signal aborts. */
function pause(options: OrderedAcquireOptions): Promise<void> {
    return new Promise<void>((resolve) => {
        const wake = (): void => {
            options.signal?.removeEventListener('abort', wake);
            resolve();
        };

        options.signal?.addEventListener('abort', wake, { once: true });
        void options.sleep(QUEUE_POLL_MS).then(wake);
    });
}

/**
 * Take the host lock in the order runs started waiting (first come, first served).
 *
 * A waiter takes a ticket in `<file>.queue/`, written to a private file and linked into place so it is never seen
 * half-written. Only the oldest live ticket tries the lock, and `acquireHostLock` stays the only mutex: tickets order
 * the waiters, they do not guard anything. The ticket is removed on every way out. A door that takes no ticket (an
 * older branch) can still jump the line: the lock does not refuse it, because that would break every other worktree.
 * A `wait: false` run is try-once, so it can take a lock freed between two polls of the line: by design.
 *
 * @sideEffect Creates and removes tickets and the lock; sleeps between looks.
 * @throws {HostLockHeldError} Only with `wait: false`.
 * @throws {LockWaitAbortedError} When the wait is aborted.
 * @throws {Error} When the lock file holds no pid.
 */
export async function acquireHostLockInOrder(
    file: string,
    pid: number,
    isAlive: (pid: number) => boolean,
    bootId: string,
    door: string,
    options: OrderedAcquireOptions,
): Promise<HostLock> {
    if (options.wait === false) {
        return acquireHostLock(file, pid, isAlive, bootId, door);
    }

    const dir = `${file}.queue`;
    const name = `${String(options.now())}.${String(pid)}`;
    const ticket = path.join(dir, name);
    const line = holderLine(pid, bootId, door);

    linkTicket(dir, ticket, pid, line);

    let told = '';

    try {
        for (;;) {
            if (options.signal?.aborted === true) {
                throw new LockWaitAbortedError(file);
            }

            // A sweep or an rm took our ticket: put it back under the SAME name, so the place in line is kept.
            if (!existsSync(ticket)) {
                linkTicket(dir, ticket, pid, line);
            }

            const seen = lookAtLine({ file, dir, name, pid, isAlive, bootId, door });

            if ('lock' in seen) {
                return seen.lock;
            }

            const place = `${String(seen.ahead)}|${seen.holder ?? ''}`;

            if (place !== told) {
                told = place;
                options.onWait?.({
                    ahead: Math.max(seen.ahead, 0),
                    ...(seen.holder === undefined ? {} : { holder: seen.holder }),
                });
            }

            await pause(options);
        }
    } finally {
        rmSync(ticket, { force: true });
    }
}
