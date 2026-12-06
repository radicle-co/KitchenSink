/**
 * The only door to a device's text size. A lane run opens ONE session; every read and write of a size goes through it,
 * and it refuses unless the host lock is held by this handle and the device is one of the run's own lanes (#578).
 *
 * The order inside a run: `prepare` (read what was there, write the asked size, read it back) before any lane starts,
 * `readEnd` once every lane has exited, `finish` (write the default, read it back) before the lock is released. `finish`
 * never throws for a text-size condition: it records and prints, and the caller turns {@link TextSizeSession.failed}
 * into the exit code.
 *
 * @pattern Capability — a {@link GuardedTarget} is minted only here (a class whose value is not exported, with a
 *   `#private` field, which TypeScript treats as nominal), so a driver cannot be called with a raw device id.
 * @pattern Strategy — one {@link TextSizeDriver} per platform, supplied by that platform's adapter.
 * @pattern Facade — one session over the driver, the lock proof, the record and the log lines.
 * @sideEffect Calls the drivers, which run commands on devices.
 */
import { classifyTextSize, textSizeValue, type TextSize, type TextSizePlatform } from './textSizeValues.js';

/** The part of a lane the guard reads. A `LaneSpec` fits. */
export interface GuardLane {
    readonly platform: TextSizePlatform;
    readonly index: number;
    /** The adapter's name for the device: the emulator serial on Android, the Simulator's name on iOS. */
    readonly device: string;
}

/** Never exported, so no other module can name the key and build a look-alike. */
declare const nominal: unique symbol;

class GuardedTargetImpl {
    declare readonly [nominal]: true;

    constructor(
        readonly platform: TextSizePlatform,
        readonly id: string,
    ) {}
}

/** A device the guard has proven to be one of this run's lanes, under the held lock. Only the guard makes one. */
export type GuardedTarget = GuardedTargetImpl;

/** What one platform does to a device. It takes only a {@link GuardedTarget}. */
export interface TextSizeDriver {
    readonly platform: TextSizePlatform;
    /** The lane's device id (UDID or serial). Throws before the device has started. */
    deviceIdOf(lane: GuardLane): string;
    /** The raw size, or `null` when the platform has none set. */
    read(target: GuardedTarget): Promise<string | null>;
    write(target: GuardedTarget, size: TextSize): Promise<void>;
}

/** `<lane.stateDir>/textSize.json`: the run's authority for one lane. */
export interface TextSizeLaneRecord {
    readonly runStamp: string;
    readonly device: string;
    readonly requested: string;
    readonly found: string | null;
    readonly written: string;
    readonly start: string | null;
    readonly end?: string | null;
    readonly afterReset?: string | null;
    readonly resetStatus?: 'ok' | 'failed';
    /** Shot files this run wrote: file time after PREPARE and before FINISH. */
    readonly shots?: readonly string[];
}

export class TextSizeRefusedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'TextSizeRefusedError';
        Object.setPrototypeOf(this, TextSizeRefusedError.prototype);
    }
}

export const isTextSizeRefusedError = (value: unknown): value is TextSizeRefusedError =>
    value instanceof TextSizeRefusedError;

export interface TextSizeSessionDeps<L extends GuardLane> {
    /** Proof of the lock: re-read from disk on every guarded call. */
    readonly lock: { holds(): boolean };
    /** The run's own lanes. */
    readonly lanes: readonly L[];
    driverOf(platform: TextSizePlatform): TextSizeDriver;
    readonly requested: TextSize;
    readonly runStamp: string;
    log(line: string): void;
    /** Persist the lane's record. Called after every phase, so a killed run leaves a record with no `end`. */
    record(lane: L, record: TextSizeLaneRecord): void;
    /** The lane host's own clock in milliseconds: the window of a lane's shots is never read across two machines. */
    clockMs(lane: L): Promise<number>;
    /** The shot files written between two instants of that clock. */
    shotsBetween(lane: L, fromMs: number, toMs: number): Promise<readonly string[]>;
    /** The longest a read or write of `finish` may take. */
    readonly callTimeoutMs: number;
}

export interface TextSizeSession<L extends GuardLane> {
    /** Read what was there, write the requested size, read it back. @throws When the readback is not the requested size. */
    prepare(lane: L): Promise<void>;
    /** Read the size at the end of the flows and print a FAILED line when it is not the requested one. Never throws. */
    readEnd(lane: L): Promise<void>;
    /** Read `end` if not yet read, write the default, read it back. Never throws. */
    finish(lane: L): Promise<void>;
    /** Whether any lane had a start or end size other than the requested one, or a failed reset. */
    failed(): boolean;
    /** True when every lane that was prepared has an `end` equal to the requested size. */
    endsAsRequested(): boolean;
}

const laneName = (lane: GuardLane): string => `${lane.platform}-${lane.index}`;

const show = (raw: string | null | undefined): string => (raw === undefined ? 'missing' : (raw ?? 'unset'));

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
    let timer: NodeJS.Timeout | undefined;

    try {
        return await Promise.race([
            work,
            new Promise<never>((_resolve, reject) => {
                timer = setTimeout(() => {
                    reject(new Error(`${what} timed out after ${String(ms)} ms`));
                }, ms);
            }),
        ]);
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Open the session for one run.
 *
 * @sideEffect Calls the drivers and the injected record and log.
 */
export function openTextSizeSession<L extends GuardLane>(deps: TextSizeSessionDeps<L>): TextSizeSession<L> {
    const records = new Map<L, TextSizeLaneRecord>();
    const attempted = new Set<L>();
    const endRead = new Set<L>();
    const preparedAt = new Map<L, number>();
    const state = { failed: false };

    const guard = (lane: L): { target: GuardedTarget; driver: TextSizeDriver } => {
        const driver = deps.driverOf(lane.platform);

        if (!deps.lock.holds()) {
            throw new TextSizeRefusedError(`text size: the host lock is not held - refusing ${laneName(lane)}`);
        }

        if (!deps.lanes.includes(lane) || driver.platform !== lane.platform) {
            throw new TextSizeRefusedError(`text size: ${laneName(lane)} is not one of this run's lanes`);
        }

        const id = driver.deviceIdOf(lane);

        if (id.trim() === '' || id === 'booted') {
            throw new TextSizeRefusedError(
                `text size: ${laneName(lane)} has no device id of its own (${JSON.stringify(id)})`,
            );
        }

        return { target: new GuardedTargetImpl(lane.platform, id), driver };
    };

    const put = (lane: L, patch: Partial<TextSizeLaneRecord>): TextSizeLaneRecord => {
        const current = records.get(lane);

        if (current === undefined) {
            throw new Error('text size: no record for the lane');
        }

        const next = { ...current, ...patch };
        records.set(lane, next);
        deps.record(lane, next);

        return next;
    };

    const requestedValue = (lane: GuardLane): string => textSizeValue(lane.platform, deps.requested);

    const readEndOf = async (
        lane: L,
        target: GuardedTarget,
        driver: TextSizeDriver,
        bounded: boolean,
    ): Promise<void> => {
        endRead.add(lane);
        let end: string | null | undefined;

        try {
            const read = driver.read(target);
            end = bounded ? await withTimeout(read, deps.callTimeoutMs, 'the end readback') : await read;
        } catch {
            end = undefined;
        }

        put(lane, end === undefined ? {} : { end });

        if (end === undefined || classifyTextSize(lane.platform, end) !== deps.requested) {
            state.failed = true;
            deps.log(
                `TEXT-SIZE FAILED lane=${laneName(lane)} device=${target.id} phase=end ` +
                    `requested=${requestedValue(lane)} read=${show(end)}`,
            );
        }
    };

    return {
        async prepare(lane) {
            const { target, driver } = guard(lane);
            const found = await driver.read(target);
            records.set(lane, {
                runStamp: deps.runStamp,
                device: target.id,
                requested: requestedValue(lane),
                found,
                written: requestedValue(lane),
                start: null,
            });
            attempted.add(lane);
            preparedAt.set(lane, await deps.clockMs(lane));
            await driver.write(target, deps.requested);
            const start = await driver.read(target);
            put(lane, { start });
            deps.log(
                `lane ${laneName(lane)} text size: found=${show(found)} wrote=${requestedValue(lane)} ` +
                    `start=${show(start)} requested=${deps.requested}`,
            );

            if (classifyTextSize(lane.platform, start) !== deps.requested) {
                state.failed = true;
                const line =
                    `TEXT-SIZE FAILED lane=${laneName(lane)} device=${target.id} phase=start ` +
                    `requested=${requestedValue(lane)} read=${show(start)}`;
                deps.log(line);
                throw new Error(line);
            }
        },

        async readEnd(lane) {
            try {
                const { target, driver } = guard(lane);
                await readEndOf(lane, target, driver, true);
            } catch (error) {
                endRead.add(lane);
                state.failed = true;
                deps.log(`TEXT-SIZE FAILED lane=${laneName(lane)} phase=end read=missing (${message(error)})`);
            }
        },

        async finish(lane) {
            if (!attempted.has(lane)) {
                return;
            }

            let device = records.get(lane)?.device ?? '';
            let afterReset: string | null | undefined;
            let problem: string | undefined;

            try {
                const { target, driver } = guard(lane);
                device = target.id;

                if (!endRead.has(lane)) {
                    await readEndOf(lane, target, driver, true);
                }

                await withTimeout(driver.write(target, 'default'), deps.callTimeoutMs, 'the reset');
                afterReset = await withTimeout(driver.read(target), deps.callTimeoutMs, 'the reset readback');
            } catch (error) {
                problem = `error: ${message(error)}`;
            }

            let shots: readonly string[] | undefined;

            try {
                const from = preparedAt.get(lane);
                shots =
                    from === undefined
                        ? undefined
                        : await withTimeout(
                              deps.clockMs(lane).then((to) => deps.shotsBetween(lane, from, to)),
                              deps.callTimeoutMs,
                              'the shot listing',
                          );
            } catch (error) {
                deps.log(`lane ${laneName(lane)} shots not listed: ${message(error)}`);
            }

            const ok = problem === undefined && classifyTextSize(lane.platform, afterReset ?? null) === 'default';
            const record = put(lane, {
                ...(afterReset === undefined ? {} : { afterReset }),
                resetStatus: ok ? 'ok' : 'failed',
                ...(shots === undefined ? {} : { shots }),
            });

            if (!ok) {
                state.failed = true;
                deps.log(
                    `TEXT-SIZE RESET FAILED lane=${laneName(lane)} device=${device} readback=${problem ?? show(afterReset)}`,
                );
            }

            deps.log(
                `lane ${laneName(lane)} textSize=${show(record.start)}->${show(record.end)} found=${show(record.found)} ` +
                    `afterReset=${show(record.afterReset)} reset=${ok ? 'ok' : 'failed'}`,
            );
        },

        failed: () => state.failed,

        endsAsRequested: () =>
            records.size > 0 &&
            [...records.entries()].every(
                ([lane, record]) =>
                    record.end !== undefined && classifyTextSize(lane.platform, record.end) === deps.requested,
            ),
    };
}
