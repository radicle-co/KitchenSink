/**
 * The room on the Mac, for a turn whose lanes run there: its free cores and memory, from the same host facts the lane
 * planner reads. A read that has not answered by the deadline is ended, and the caller treats that as an unreadable
 * machine, which admits nothing.
 *
 * @pattern Adapter — the Mac's host facts onto the `RoomProbe` port of `hostRoom`
 */
import { roomOf, type RoomProbe } from '@kitchensink/e2e-plan/hostRoom';

import type { MacHostFacts } from './iosLane.js';

/**
 * @sideEffect Calls `facts`, which runs `ssh`, and aborts it at the deadline or when `waiting` aborts.
 * @param facts - Reads the Mac's facts, ending when the signal aborts.
 * @param timeoutMs - The longest wait for an answer.
 * @returns What the Mac can give now.
 * @throws {Error} When the Mac does not answer in time, or the read fails.
 */
export async function readMacRoom(
    facts: (signal: AbortSignal) => Promise<MacHostFacts>,
    timeoutMs: number,
    waiting: AbortSignal,
): Promise<RoomProbe> {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([deadline, waiting]);

    try {
        const { cpus, load1, memAvailable } = await facts(signal);

        return roomOf({ cpus, load1, freeBytes: memAvailable });
    } catch (error) {
        throw deadline.aborted ? new Error(`the Mac did not answer within ${String(timeoutMs)} ms`) : error;
    }
}
