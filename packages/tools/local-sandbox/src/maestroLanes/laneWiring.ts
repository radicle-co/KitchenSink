/**
 * The lane door's seams to the outside: the lane run's request built from the command line, the record file of each
 * device setting, what a run says while it waits for the host lock, and the exit code a signal gives.
 */
import { renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { DeviceSetting, DeviceSettingLaneRecord } from './deviceSettingGuard.js';
import type { HostLock, LinePlace } from './hostLock.js';
import type { LaneArgs } from './lanePlanning.js';
import type { LaneRunDeps, LaneRunRequest } from './laneRun.js';
import type { LanePlatform, LaneSpec } from './laneTypes.js';
import { LOCALE } from './localeGuard.js';
import { TEXT_SIZE } from './textSizeGuard.js';

/**
 * Write one lane's record of a device setting, in the file the setting names. Written beside and renamed over, so a crash
 * mid-write never leaves truncated JSON in the lane's authority file.
 *
 * @sideEffect Writes and renames a file in the lane's state folder.
 */
function writeSettingRecord(lane: LaneSpec, setting: DeviceSetting<string>, record: DeviceSettingLaneRecord): void {
    const file = path.join(lane.stateDir, setting.recordFile);
    writeFileSync(`${file}.tmp`, `${JSON.stringify(record, null, 2)}\n`);
    renameSync(`${file}.tmp`, file);
}

/**
 * The two record writers the lane run takes: each setting is written to its own file.
 *
 * @pattern Adapter (a setting's record to the file the setting names)
 */
export function settingRecorders(): Pick<LaneRunDeps, 'recordTextSize' | 'recordLocale'> {
    return {
        recordTextSize: (lane, record) => {
            writeSettingRecord(lane, TEXT_SIZE, record);
        },
        recordLocale: (lane, record) => {
            writeSettingRecord(lane, LOCALE, record);
        },
    };
}

/**
 * The lane run's request for one turn of platforms: a setting the command line did not name is left out. Flows the
 * command line named go through as the list itself, which is what the widening guard reads; `all` and `changed` keep
 * the per-platform answer (#662).
 */
export function laneRunRequest(
    args: Pick<LaneArgs, 'requested' | 'textSize' | 'locale' | 'selection' | 'iosDevice' | 'androidDevice'>,
    platforms: readonly LanePlatform[],
    selection: LaneRunRequest['selection'],
): LaneRunRequest {
    return {
        platforms,
        requested: args.requested,
        iosDevice: args.iosDevice,
        androidDevice: args.androidDevice,
        ...(args.textSize === undefined ? {} : { textSize: args.textSize }),
        ...(args.locale === undefined ? {} : { locale: args.locale }),
        selection: Array.isArray(args.selection) ? args.selection : selection,
        ...(args.iosDevice === 'ipad' ? { iosDevice: args.iosDevice } : {}),
    };
}

/** The one line a waiting run prints: its place in the line and who holds the lock. Pure. */
export const waitingLine = (ahead: number, holder: string | undefined): string => {
    const by = holder === undefined ? '' : `, held by ${holder}`;

    return `waiting for the device lock: ${String(ahead)} run(s) ahead${by}`;
};

/**
 * Take the host lock and say what happens while waiting: each place the line reports, and one line when a wait ends.
 *
 * @sideEffect Calls `log`, and whatever `acquire` does.
 * @param acquire - Takes the lock; calls `onWait` with each place it is told.
 * @param log - Where the lines go.
 */
export async function acquireWithWaitLog(
    acquire: (onWait: (place: LinePlace) => void) => Promise<HostLock>,
    log: (line: string) => void,
): Promise<HostLock> {
    let waits = 0;
    const lock = await acquire((place) => {
        waits += 1;
        log(waitingLine(place.ahead, place.holder));
    });

    if (waits > 0) {
        log('the wait is over; the flow selection above was made before the wait began');
    }

    return lock;
}

/** The exit code of a run a signal stopped: 130 for SIGINT, 143 for SIGTERM (128 plus the signal number). Pure. */
export const exitCodeOfSignal = (signal: 'SIGINT' | 'SIGTERM'): number => (signal === 'SIGINT' ? 130 : 143);
