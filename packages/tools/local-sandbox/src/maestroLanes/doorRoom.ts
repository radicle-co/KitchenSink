/**
 * The door's booking of machine room before it starts lanes (SELECT-R1b): it waits through `hostRoom`, and writes a
 * wait that ends in room or in a refusal as a `loadWait` ledger event of its own.
 */
import { setTimeout as delay } from 'node:timers/promises';

import { laneCosts } from '@kitchensink/e2e-plan/laneCosts';
import { bookRoom, type RoomAnswer, type RoomProbe } from '@kitchensink/e2e-plan/hostRoom';
import type { LedgerEvent } from '@kitchensink/e2e-plan/runLedger';

import { IOS_LANE_COSTS } from './iosAdapter.js';
import type { IosDevice } from './iosLane.js';
import type { AndroidHost } from './lanePlanning.js';
import { hasWork, type Selection } from './laneRun.js';
import type { LanePlatform } from './laneTypes.js';
import { RoomWaitAbortedError } from './roomWaitAbortedError.js';

/**
 * How often room is read again, and the longest a run waits for it. A run told not to wait reads once.
 */
export const ROOM_POLL_SECONDS = 30;
export const ROOM_MAX_WAIT_SECONDS = 1800;

/**
 * The longest one read of the Mac may take: more than the 20 s ssh gives itself to connect, so a slow connection is
 * not cut off, and less than one poll, so a read never outlasts the wait between reads.
 */
export const MAC_ROOM_TIMEOUT_MS = 25_000;

/**
 * The sleep between two reads of room, which a signal ends.
 *
 * @sideEffect The returned function waits.
 * @param signal - Aborts the wait.
 * @returns The sleeper {@link bookDoorRoom} takes.
 * @throws {RoomWaitAbortedError} From the sleeper, when the signal aborts it.
 */
export const roomSleep =
    (signal: AbortSignal) =>
    async (seconds: number): Promise<void> => {
        try {
            await delay(seconds * 1000, undefined, { signal });
        } catch (error) {
            throw signal.aborted ? new RoomWaitAbortedError() : error;
        }
    };

/** The platforms that have something to run: room is booked, and the Mac read, for those only. Pure. */
export const platformsWithWork = (
    platforms: readonly LanePlatform[],
    selectionOf: (platform: LanePlatform) => Selection,
): LanePlatform[] => platforms.filter((platform) => hasWork(selectionOf(platform)));

/** How long a run may wait for room: not at all under `--no-wait`. Pure. */
export const roomWaitSeconds = (wait: boolean): number => (wait ? ROOM_MAX_WAIT_SECONDS : 0);

/**
 * The cost of the dearest single lane the platforms name: room for one lane is room to start. Pure.
 *
 * @param platforms - The platforms the run names.
 * @param androidHost - Where Android emulators run: the Mac's host GPU costs differently.
 * @param iosDevice - The simulator an iOS lane runs on.
 * @returns The cost of one lane.
 */
export function laneNeed(
    platforms: readonly LanePlatform[],
    androidHost: AndroidHost,
    iosDevice: IosDevice = 'iphone',
): { cpus: number; memBytes: number } {
    const androidCost = androidHost === 'mac' ? laneCosts.macAndroid : laneCosts.android;
    const costs = platforms.map((platform) => (platform === 'ios' ? IOS_LANE_COSTS[iosDevice] : androidCost));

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
    readonly iosDevice?: IosDevice;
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
        need: laneNeed(input.platforms, input.androidHost, input.iosDevice),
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

type BookInput = Parameters<typeof bookDoorRoom>[0];
type Read = BookInput['read'];

/**
 * Room for one turn, asked of each machine the turn starts lanes on: the Mac for iOS and for Android when Android runs
 * there, this machine otherwise. The first machine without room, or that cannot be read, is the answer. No platform
 * means nothing to start, so no machine is read. The machines are waited for one after the other, so a turn that needs
 * both can wait twice the longest wait, and room found on the first may be gone when the second answers.
 *
 * @sideEffect Calls {@link bookDoorRoom} once per machine.
 * @param input - As {@link bookDoorRoom}, with a probe for each machine.
 * @returns The answer, with the seconds waited over all machines.
 */
export async function bookTurnRoom(
    input: Omit<BookInput, 'read'> & { readonly readers: { readonly local: Read; readonly mac: Read } },
): Promise<RoomAnswer> {
    const onMac = (platform: LanePlatform): boolean => platform === 'ios' || input.androidHost === 'mac';
    const machines = [
        { read: input.readers.local, platforms: input.platforms.filter((platform) => !onMac(platform)) },
        { read: input.readers.mac, platforms: input.platforms.filter(onMac) },
    ];
    let waitedSeconds = 0;

    for (const { read, platforms } of machines) {
        if (platforms.length === 0) {
            continue;
        }

        const answer = await bookDoorRoom({ ...input, platforms, read });
        waitedSeconds += answer.waitedSeconds;

        if (answer.kind !== 'room') {
            return { ...answer, waitedSeconds };
        }
    }

    return { kind: 'room', waitedSeconds };
}
