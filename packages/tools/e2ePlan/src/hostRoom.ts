/**
 * Whether the machine has room for one more lane of a run, and how long a caller waited for it (SELECT-R1b).
 *
 * The door and the story tier book through this one module, on `laneCosts.json` (what a lane costs) and `hostMemory.ts`
 * (what the machine can give). The caller writes its own `loadWait` ledger event from the answer. The owner's hook reads
 * the same cost file and refuses on its own, so when the two disagree the stricter refusal stands.
 *
 * @pattern Specification — `hasRoom` is the pure predicate; `bookRoom` polls it through an injected probe and clock
 */
import { cpus, loadavg } from 'node:os';

import { availableMemoryBytes } from './hostMemory.js';
import type { LaneCost } from './lanePlan.js';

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
 * The machine now: the cores not held by the one-minute load, and the memory `hostMemory` counts.
 *
 * @sideEffect Reads the load average and may run `memory_pressure` on macOS.
 * @returns The probe.
 */
export const readRoom = (): RoomProbe => ({
    freeCpus: cpus().length - (loadavg()[0] ?? 0),
    freeBytes: availableMemoryBytes(),
});

/**
 * Wait, a poll at a time, until the machine has room or the longest wait has passed. An unreadable machine is not room.
 *
 * @sideEffect Calls `sleep` between polls.
 * @param input - The cost, the probe, the sleeper, and the poll and longest wait in seconds.
 * @returns The answer, with the seconds waited.
 */
export async function bookRoom(input: {
    readonly need: LaneCost;
    readonly read: () => RoomProbe;
    readonly sleep: (seconds: number) => Promise<void>;
    readonly maxWaitSeconds: number;
    readonly pollSeconds: number;
}): Promise<RoomAnswer> {
    let waited = 0;

    for (;;) {
        let probe: RoomProbe;

        try {
            probe = input.read();
        } catch (error) {
            return {
                kind: 'unreadable',
                waitedSeconds: waited,
                reason: error instanceof Error ? error.message : String(error),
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
