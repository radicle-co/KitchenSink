/** The platforms a lane runs on. */
export type DevicePlatform = 'android' | 'ios';

/**
 * One device setting: its words in logs and errors, its default, and what each platform's raw value means. Pure.
 *
 * @pattern Strategy — the setting's meaning, so the engine holds no text-size or locale word.
 */
export interface DeviceSetting<V extends string> {
    /** The setting's name in lower-case prose: `text size`. */
    readonly label: string;
    /** The setting's tag in FAILED lines: `TEXT-SIZE`. */
    readonly tag: string;
    /** The setting's key in the summary line: `textSize`. */
    readonly key: string;
    /** The file the run's record of this setting is kept in, inside each lane's state folder: `textSize.json`. */
    readonly recordFile: string;
    readonly defaultValue: V;
    /** The platform's own raw value for a value. */
    valueOf(platform: DevicePlatform, value: V): string;
    /** What a raw readback means: one of the values, or `other`. */
    classify(platform: DevicePlatform, raw: string | null): V | 'other';
}

/** The part of a lane the guard reads. A `LaneSpec` fits. */
export interface GuardLane {
    readonly platform: DevicePlatform;
    readonly index: number;
    /** The adapter's name for the device: the emulator serial on Android, the Simulator's name on iOS. */
    readonly device: string;
}

/** Never exported, so no other module can name the key and build a look-alike. */
declare const nominal: unique symbol;

class GuardedTargetImpl {
    declare readonly [nominal]: true;

    constructor(
        readonly platform: DevicePlatform,
        readonly id: string,
    ) {}
}

/** A device the guard has proven to be one of this run's lanes, under the held lock. Only the guard makes one. */
export type GuardedTarget = GuardedTargetImpl;

/** What one platform does to a device for one setting. It takes only a {@link GuardedTarget}. */
export interface DeviceSettingDriver<V extends string> {
    readonly platform: DevicePlatform;
    /** The lane's device id (UDID or serial). Throws before the device has started. */
    deviceIdOf(lane: GuardLane): string;
    /** The raw value, or `null` when the platform has none set. */
    read(target: GuardedTarget): Promise<string | null>;
    write(target: GuardedTarget, value: V): Promise<void>;
}

/** A lane's shot files, or `'not-collected'` when the host could not list them (never an empty list in its place). */
export type ShotList = readonly string[] | 'not-collected';

/** `<lane.stateDir>/<setting>.json`: the run's authority for one lane. */
export interface DeviceSettingLaneRecord {
    readonly runStamp: string;
    readonly device: string;
    readonly requested: string;
    /** What was there before the write; absent when that first read never returned. */
    readonly found?: string | null;
    /** The value written; absent until the write has succeeded. */
    readonly written?: string;
    /** The value read back after the write; absent until then. */
    readonly start?: string | null;
    readonly end?: string | null;
    readonly afterReset?: string | null;
    readonly resetStatus?: 'ok' | 'failed';
    /**
     * Shot files this run wrote (file time after PREPARE and before FINISH, by the lane host's clock), or
     * `'not-collected'` when they could not be listed. Absent until FINISH. A consumer reads it with `Array.isArray`.
     */
    readonly shots?: ShotList;
}

export class DeviceSettingRefusedError extends Error {
    constructor(
        readonly setting: string,
        message: string,
    ) {
        super(message);
        this.name = 'DeviceSettingRefusedError';
        Object.setPrototypeOf(this, DeviceSettingRefusedError.prototype);
    }
}

export const isDeviceSettingRefusedError = (value: unknown): value is DeviceSettingRefusedError =>
    value instanceof DeviceSettingRefusedError;

export interface DeviceSettingSessionDeps<V extends string, L extends GuardLane> {
    /** Proof of the lock: re-read from disk on every guarded call. */
    readonly lock: { holds(): boolean };
    /** The run's own lanes. */
    readonly lanes: readonly L[];
    driverOf(platform: DevicePlatform): DeviceSettingDriver<V>;
    readonly requested: V;
    readonly runStamp: string;
    log(line: string): void;
    /** Persist the lane's record. Called after every phase, so a killed run leaves a record with no `end`. */
    record(lane: L, record: DeviceSettingLaneRecord): void;
    /** The lane host's own clock in milliseconds: the window of a lane's shots is never read across two machines. */
    clockMs(lane: L): Promise<number>;
    /** The shot files written between two instants of that clock. */
    shotsBetween(lane: L, fromMs: number, toMs: number): Promise<ShotList>;
    /** The longest one device call of `finish` may take, and the longest the whole of `prepare` may take. */
    readonly callTimeoutMs: number;
}

export interface DeviceSettingSession<L extends GuardLane> {
    /**
     * Read what was there, write the requested value, read it back, all within `callTimeoutMs`.
     * @throws When the lock or the lane is refused, a call fails or times out, or the readback is not the requested value.
     */
    prepare(lane: L): Promise<void>;
    /** Read the value at the end of the flows and print a FAILED line when it is not the requested one. Never throws. */
    readEnd(lane: L): Promise<void>;
    /** Read `end` if not yet read, write the default, read it back. Never throws. */
    finish(lane: L): Promise<void>;
    /**
     * Whether any lane had a failed or timed-out prepare, a start or end value other than the requested one, a failed
     * reset or an unwritable record.
     */
    failed(): boolean;
    /** True when no part of the session failed and every prepared lane ended as requested. */
    endsAsRequested(): boolean;
}

const laneName = (lane: GuardLane): string => `${lane.platform}-${String(lane.index)}`;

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
 * The only door to one setting of a device (text size, locale). A lane run opens ONE session per setting; every read
 * and write of it goes through the session, and it refuses unless the host lock is held by this handle and the device is
 * one of the run's own lanes (#578, LOCALEDOOR).
 *
 * The order inside a run: `prepare` (read what was there, write the asked value, read it back) before any lane starts,
 * `readEnd` once every lane has exited, `finish` (write the default, read it back) before the lock is released. `finish`
 * never throws for a setting condition: it records and prints, and the caller turns {@link DeviceSettingSession.failed}
 * into the exit code.
 *
 * @pattern Capability — a {@link GuardedTarget} is minted only here (its class is not exported and carries a
 *   type-only unique-symbol key), so a driver is not called with a raw device id by accident. This is a type-level
 *   convention, not a wall: a plain `as GuardedTarget` cast compiles, and `textSizeScan.test.ts` rejects that cast
 *   outside this file. The runtime refusals in the guard are the defence.
 * @pattern Strategy — one {@link DeviceSettingDriver} per platform, supplied by that platform's adapter; and one
 *   {@link DeviceSetting} descriptor per setting, which owns the setting's words and meaning.
 * @pattern Facade — one session over the driver, the lock proof, the record and the log lines.
 * @param setting - The setting's words and meaning.
 * @param deps - The lock proof, the run's lanes, the driver of each platform and the injected record and log.
 * @sideEffect Calls the drivers, which run commands on devices, and the injected record and log.
 */
export function openDeviceSettingSession<V extends string, L extends GuardLane>(
    setting: DeviceSetting<V>,
    deps: DeviceSettingSessionDeps<V, L>,
): DeviceSettingSession<L> {
    const records = new Map<L, DeviceSettingLaneRecord>();
    const attempted = new Set<L>();
    const endRead = new Set<L>();
    const preparedAt = new Map<L, number>();
    const begun = new Set<L>();
    /** Lanes whose prepare timed out or failed while its body may still be running: they may no longer write. */
    const abandoned = new Set<L>();
    const bodies = new Map<L, Promise<void>>();
    /** Lanes with a write sent and not yet returned. */
    const writing = new Set<L>();
    const state = { failed: false };

    /** A fresh proof for ONE driver call: the lock is re-read from disk each time (never reused across calls). */
    const guard = (lane: L, finishing = false): { target: GuardedTarget; driver: DeviceSettingDriver<V> } => {
        const driver = deps.driverOf(lane.platform);

        if (!finishing && abandoned.has(lane)) {
            throw new DeviceSettingRefusedError(
                setting.label,
                `${setting.label}: the prepare of ${laneName(lane)} was abandoned`,
            );
        }

        if (!deps.lock.holds()) {
            throw new DeviceSettingRefusedError(
                setting.label,
                `${setting.label}: the host lock is not held - refusing ${laneName(lane)}`,
            );
        }

        if (!deps.lanes.includes(lane) || driver.platform !== lane.platform) {
            throw new DeviceSettingRefusedError(
                setting.label,
                `${setting.label}: ${laneName(lane)} is not one of this run's lanes`,
            );
        }

        const id = driver.deviceIdOf(lane);

        if (id.trim() === '' || id === 'booted') {
            throw new DeviceSettingRefusedError(
                setting.label,
                `${setting.label}: ${laneName(lane)} has no device id of its own (${JSON.stringify(id)})`,
            );
        }

        return { target: new GuardedTargetImpl(lane.platform, id), driver };
    };

    const safeLog = (line: string): void => {
        try {
            deps.log(line);
        } catch {
            // The log itself is broken: the run is already marked failed where it matters.
        }
    };

    /** Keep the lane's record. A record that cannot be written fails the run and is printed; it never throws. */
    const put = (lane: L, next: DeviceSettingLaneRecord): void => {
        records.set(lane, next);

        try {
            deps.record(lane, next);
        } catch (error) {
            state.failed = true;
            safeLog(`${setting.tag} RECORD FAILED lane=${laneName(lane)} device=${next.device}: ${message(error)}`);
        }
    };

    const patch = (lane: L, change: Partial<DeviceSettingLaneRecord>): DeviceSettingLaneRecord | undefined => {
        const current = records.get(lane);

        if (current === undefined) {
            return undefined;
        }

        const next = { ...current, ...change };
        put(lane, next);

        return next;
    };

    const requestedValue = (lane: GuardLane): string => setting.valueOf(lane.platform, deps.requested);

    const deviceOf = (lane: L): string => {
        const known = records.get(lane)?.device;

        if (known !== undefined) {
            return known;
        }

        try {
            return deps.driverOf(lane.platform).deviceIdOf(lane);
        } catch {
            return lane.device;
        }
    };

    const failedEnd = (lane: L, read: string | null | undefined): void => {
        state.failed = true;
        safeLog(
            `${setting.tag} FAILED lane=${laneName(lane)} device=${deviceOf(lane)} phase=end ` +
                `requested=${requestedValue(lane)} read=${show(read)}`,
        );
    };

    const prepareBody = async (lane: L): Promise<void> => {
        const first = guard(lane);
        // Attempted from the first driver call on: a read that hangs may still be followed by a write, and finish must reset.
        attempted.add(lane);
        const found = await first.driver.read(first.target);

        if (abandoned.has(lane)) {
            return;
        }

        put(lane, {
            runStamp: deps.runStamp,
            device: first.target.id,
            requested: requestedValue(lane),
            found,
        });
        const openedAt = await deps.clockMs(lane);

        if (abandoned.has(lane)) {
            return;
        }

        preparedAt.set(lane, openedAt);

        const writer = guard(lane);
        writing.add(lane);

        try {
            await writer.driver.write(writer.target, deps.requested);
        } finally {
            writing.delete(lane);
        }

        if (abandoned.has(lane)) {
            return;
        }

        patch(lane, { written: requestedValue(lane) });

        const reader = guard(lane);
        const start = await reader.driver.read(reader.target);

        if (abandoned.has(lane)) {
            return;
        }

        patch(lane, { start });
        safeLog(
            `lane ${laneName(lane)} ${setting.label}: found=${show(found)} wrote=${requestedValue(lane)} ` +
                `start=${show(start)} requested=${deps.requested}`,
        );

        if (setting.classify(lane.platform, start) !== deps.requested) {
            state.failed = true;
            const line =
                `${setting.tag} FAILED lane=${laneName(lane)} device=${first.target.id} phase=start ` +
                `requested=${requestedValue(lane)} read=${show(start)}`;
            safeLog(line);
            throw new Error(line);
        }
    };

    /** The value at the end of the flows. Never throws; a read that cannot be made is a missing end. */
    const readEndOf = async (lane: L): Promise<void> => {
        if (endRead.has(lane)) {
            return;
        }

        endRead.add(lane);
        let end: string | null | undefined;

        try {
            const { target, driver } = guard(lane, true);
            end = await withTimeout(driver.read(target), deps.callTimeoutMs, 'the end readback');
        } catch {
            end = undefined;
        }

        if (end !== undefined) {
            patch(lane, { end });
        }

        if (end === undefined || setting.classify(lane.platform, end) !== deps.requested) {
            failedEnd(lane, end);
        }
    };

    const finishBody = async (lane: L): Promise<void> => {
        // An abandoned prepare may still be running: give it a bounded moment, so its late write cannot follow the reset.
        const pending = bodies.get(lane);

        if (pending !== undefined && abandoned.has(lane)) {
            await Promise.race([
                pending,
                new Promise<void>((resolve) => setTimeout(resolve, deps.callTimeoutMs).unref()),
            ]);
        }

        // A write already sent and still in flight when the wait ends may land after the reset: decided now, before it.
        const writeInFlight = abandoned.has(lane) && writing.has(lane);

        if (!records.has(lane)) {
            // The first read never came back: the record still names the run and the device.
            put(lane, { runStamp: deps.runStamp, device: deviceOf(lane), requested: requestedValue(lane) });
        }

        await readEndOf(lane);

        // The reset and its readback come before the record of them and the shot listing: neither may leave the
        // device on the asked value.
        let afterReset: string | null | undefined;
        let problem: string | undefined;

        try {
            const writer = guard(lane, true);
            await withTimeout(
                writer.driver.write(writer.target, setting.defaultValue),
                deps.callTimeoutMs,
                'the reset',
            );
            const reader = guard(lane, true);
            afterReset = await withTimeout(reader.driver.read(reader.target), deps.callTimeoutMs, 'the reset readback');
        } catch (error) {
            problem = `error: ${message(error)}`;
        }

        if (problem === undefined && writeInFlight) {
            problem = 'an abandoned write may still land';
        }

        const ok =
            problem === undefined && setting.classify(lane.platform, afterReset ?? null) === setting.defaultValue;

        if (!ok) {
            state.failed = true;
            safeLog(
                `${setting.tag} RESET FAILED lane=${laneName(lane)} device=${deviceOf(lane)} readback=${problem ?? show(afterReset)}`,
            );
        }

        let shots: ShotList;

        try {
            const from = preparedAt.get(lane);
            shots =
                from === undefined
                    ? 'not-collected'
                    : await withTimeout(
                          deps.clockMs(lane).then((to) => deps.shotsBetween(lane, from, to)),
                          deps.callTimeoutMs,
                          'the shot listing',
                      );
        } catch (error) {
            shots = 'not-collected';
            safeLog(`lane ${laneName(lane)} shots not listed: ${message(error)}`);
        }

        const record = patch(lane, {
            ...(afterReset === undefined ? {} : { afterReset }),
            resetStatus: ok ? 'ok' : 'failed',
            shots,
        });

        safeLog(
            `lane ${laneName(lane)} ${setting.key}=${show(record?.start)}->${show(record?.end)} found=${show(record?.found)} ` +
                `afterReset=${show(record?.afterReset)} reset=${ok ? 'ok' : 'failed'}`,
        );
    };

    return {
        async prepare(lane) {
            const began = performance.now();
            begun.add(lane);
            const body = prepareBody(lane);
            bodies.set(
                lane,
                body.then(
                    () => undefined,
                    () => undefined,
                ),
            );

            try {
                await withTimeout(body, deps.callTimeoutMs, `the ${setting.label} prepare`);
            } catch (error) {
                // The body may still be running (a hung call): it cannot send another write, and finish waits for it.
                abandoned.add(lane);
                state.failed = true;
                throw error;
            } finally {
                safeLog(
                    `lane ${laneName(lane)} ${setting.label} prepare took ${String(Math.round(performance.now() - began))} ms`,
                );
            }
        },

        readEnd: (lane) => readEndOf(lane),

        async finish(lane) {
            if (!attempted.has(lane)) {
                return;
            }

            const began = performance.now();

            try {
                await finishBody(lane);
            } catch (error) {
                // Nothing here may escape into the teardown that releases the lock, not even a log that throws.
                state.failed = true;
                safeLog(
                    `${setting.tag} FINISH FAILED lane=${laneName(lane)} device=${deviceOf(lane)}: ${message(error)}`,
                );
            }

            safeLog(
                `lane ${laneName(lane)} ${setting.label} finish took ${String(Math.round(performance.now() - began))} ms`,
            );
        },

        failed: () => state.failed,

        endsAsRequested: () =>
            !state.failed &&
            begun.size > 0 &&
            [...begun].every((lane) => {
                const end = records.get(lane)?.end;

                return end !== undefined && setting.classify(lane.platform, end) === deps.requested;
            }),
    };
}
