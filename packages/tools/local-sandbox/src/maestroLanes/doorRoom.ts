/**
 * The door's booking of machine room before it starts lanes (SELECT-R1b): it waits through `hostRoom`, and writes the
 * wait it caused as a `loadWait` ledger event of its own, so a wait never goes unrecorded.
 */
import { laneCosts } from '@kitchensink/e2e-plan/laneCosts';
import { bookRoom, type RoomAnswer, type RoomProbe } from '@kitchensink/e2e-plan/hostRoom';
import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';

import type { AndroidHost } from './lanePlanning.js';
import type { LanePlatform } from './laneTypes.js';

/**
 * The cost of the dearest single lane the platforms name: room for one lane is room to start. Pure.
 *
 * @param platforms - The platforms the run names.
 * @param androidHost - Where Android emulators run: the Mac's host GPU costs differently.
 * @returns The cost of one lane.
 */
export function laneNeed(
    platforms: readonly LanePlatform[],
    androidHost: AndroidHost,
): { cpus: number; memBytes: number } {
    const costs = platforms.map((platform) =>
        platform === 'ios' ? laneCosts.iphone : androidHost === 'mac' ? laneCosts.macAndroid : laneCosts.android,
    );

    return {
        cpus: Math.max(...costs.map((cost) => cost.cpus)),
        memBytes: Math.max(...costs.map((cost) => cost.memBytes)),
    };
}

/**
 * @sideEffect Sleeps between polls, and appends one `loadWait` event when it waited.
 * @param input - The run, the machine reader and sleeper, and where events go.
 * @returns The answer from {@link bookRoom}.
 */
export async function bookDoorRoom(input: {
    readonly platforms: readonly LanePlatform[];
    readonly androidHost: AndroidHost;
    readonly read: () => RoomProbe | Promise<RoomProbe>;
    readonly sleep: (seconds: number) => Promise<void>;
    readonly maxWaitSeconds: number;
    readonly pollSeconds: number;
    readonly runId: string;
    readonly host: string;
    now(): string;
    append(event: LedgerEvent): void;
}): Promise<RoomAnswer> {
    const answer = await bookRoom({
        need: laneNeed(input.platforms, input.androidHost),
        read: input.read,
        sleep: input.sleep,
        maxWaitSeconds: input.maxWaitSeconds,
        pollSeconds: input.pollSeconds,
    });

    if (answer.waitedSeconds > 0) {
        input.append({
            v: 1,
            ev: 'loadWait',
            runId: input.runId,
            at: input.now(),
            from: 'door',
            seconds: answer.waitedSeconds,
            host: input.host,
        });
    }

    return answer;
}
