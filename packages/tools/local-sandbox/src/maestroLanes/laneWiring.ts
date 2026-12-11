/**
 * What the door hands the lane run, and where each device setting is recorded (LOCALEDOOR). They were wiring inside the
 * entry file, which no test reaches.
 *
 * @pattern Adapter (command-line arguments to the lane run's request, and a setting to its record file)
 */
import { renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import type { DeviceSetting, DeviceSettingLaneRecord } from './deviceSettingGuard.js';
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

/** The two record writers the lane run takes: each setting is written to its own file. */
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

/** The lane run's request for one turn of platforms: a setting the command line did not name is left out. */
export function laneRunRequest(
    args: Pick<LaneArgs, 'requested' | 'textSize' | 'locale'>,
    platforms: readonly LanePlatform[],
    selection: LaneRunRequest['selection'],
): LaneRunRequest {
    return {
        platforms,
        requested: args.requested,
        ...(args.textSize === undefined ? {} : { textSize: args.textSize }),
        ...(args.locale === undefined ? {} : { locale: args.locale }),
        selection,
    };
}
