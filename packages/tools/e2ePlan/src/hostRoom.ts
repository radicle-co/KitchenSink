/**
 * Whether the machine has room for one more lane of a run, and how long a caller waited for it.
 *
 * A caller books room through this one module, on `laneCosts.json` (what a lane costs) and `hostMemory.ts`
 * (what the machine can give). The caller writes its own `loadWait` ledger event from the answer. The owner's hook reads
 * the same cost file and refuses on its own, so when the two disagree the stricter refusal stands.
 *
 * @pattern Specification — `hasRoom` is the pure predicate; `bookRoom` polls it through an injected probe and clock
 */
import { cpus, loadavg } from 'node:os';

import { availableMemoryBytes } from './hostMemory.js';
import type { LaneCost } from './lanePlan.js';

/** A caller gave `bookRoom` a poll or a longest wait that would never end or never be measured. */
export class RoomInputError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'RoomInputError';
        Object.setPrototypeOf(this, RoomInputError.prototype);
    }
}

/**
 * Type guard for {@link RoomInputError}.
 *
 * @param error - Any thrown value.
 * @returns Whether it is a {@link RoomInputError}.
 */
export function isRoomInputError(error: unknown): error is RoomInputError {
    return error instanceof RoomInputError;
}

export interface RoomProbe {
    readonly freeCpus: number;
    readonly freeBytes: number;
}

export type RoomAnswer =
    | { readonly kind: 'room'; readonly waitedSeconds: number }
    | { readonly kind: 'noRoom'; readonly waitedSeconds: number }
    | { readonly kind: 'unreadable'; readonly waitedSeconds: number; readonly reason: string };

/**
 * @param need - What one lane costs.
 * @param probe - What the machine can give now.
 * @returns Whether both the cpus and the memory fit.
 */
export const hasRoom = (need: LaneCost, probe: RoomProbe): boolean =>
    probe.freeCpus >= need.cpus && probe.freeBytes >= need.memBytes;

/**
 * The room a machine has: the cores not held by the one-minute load, never below none, and the memory given.
 *
 * @param machine - The core count, the one-minute load and the bytes free.
 * @returns The probe. Pure.
 */
export const roomOf = (machine: {
    readonly cpus: number;
    readonly load1: number;
    readonly freeBytes: number;
}): RoomProbe => ({ freeCpus: Math.max(0, machine.cpus - machine.load1), freeBytes: machine.freeBytes });

/**
 * The machine now: the cores not held by the one-minute load, and the memory `hostMemory` counts.
 *
 * @sideEffect Reads the load average and may run `memory_pressure` on macOS.
 * @returns The probe.
 */
export const readRoom = (): RoomProbe =>
    roomOf({ cpus: cpus().length, load1: loadavg()[0] ?? 0, freeBytes: availableMemoryBytes() });

/**
 * Wait, a poll at a time, until the machine has room or the longest wait has passed. An unreadable machine is not room.
 *
 * @sideEffect Calls `sleep` between polls.
 * @param input - The cost, the probe, the sleeper, and the poll and longest wait in seconds.
 * @returns The answer, with the seconds waited.
 * @throws {RoomInputError} When the poll is not above zero or the longest wait is negative or not a finite number.
 */
export async function bookRoom(input: {
    readonly need: LaneCost;
    /** May answer later: a probe of another machine does. A rejection is an unreadable machine. */
    readonly read: () => RoomProbe | Promise<RoomProbe>;
    readonly sleep: (seconds: number) => Promise<void>;
    readonly maxWaitSeconds: number;
    readonly pollSeconds: number;
}): Promise<RoomAnswer> {
    if (!Number.isFinite(input.pollSeconds) || input.pollSeconds <= 0) {
        throw new RoomInputError(`the poll must be a number of seconds above zero, not ${String(input.pollSeconds)}`);
    }

    if (!Number.isFinite(input.maxWaitSeconds) || input.maxWaitSeconds < 0) {
        throw new RoomInputError(`the longest wait must be zero or more seconds, not ${String(input.maxWaitSeconds)}`);
    }

    let waited = 0;

    for (;;) {
        let probe: RoomProbe;

        try {
            probe = await input.read();
        } catch (error) {
            return {
                kind: 'unreadable',
                waitedSeconds: waited,
                reason: error instanceof Error ? error.message : String(error),
            };
        }

        if (![probe.freeCpus, probe.freeBytes].every((value) => Number.isFinite(value) && value >= 0)) {
            return {
                kind: 'unreadable',
                waitedSeconds: waited,
                reason: 'the machine probe answered a number that is not a finite count',
            };
        }

        if (hasRoom(input.need, probe)) {
            return { kind: 'room', waitedSeconds: waited };
        }

        if (waited >= input.maxWaitSeconds) {
            return { kind: 'noRoom', waitedSeconds: waited };
        }

        const step = Math.min(input.pollSeconds, input.maxWaitSeconds - waited);
        await input.sleep(step);
        waited += step;
    }
}
