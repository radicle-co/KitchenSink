/**
 * The text-size instance of the device-setting guard (#578). The engine is `deviceSettingGuard.ts`; this file owns the
 * setting's words (log tags, `textSize.json`) and its meaning, and keeps the names the text-size callers use.
 *
 * @pattern Strategy — the {@link TEXT_SIZE} descriptor: what the setting is called and what its raw values mean.
 * @sideEffect Calls the drivers, through the engine.
 */
import {
    isDeviceSettingRefusedError,
    type DeviceSettingRefusedError,
    openDeviceSettingSession,
    type DeviceSetting,
    type DeviceSettingDriver,
    type DeviceSettingLaneRecord,
    type DeviceSettingSession,
    type DeviceSettingSessionDeps,
    type GuardLane,
} from './deviceSettingGuard.js';
import { classifyTextSize, textSizeValue, type TextSize } from './textSizeValues.js';

/** The text-size setting: its words, its record file and the meaning of its raw values. */
export const TEXT_SIZE: DeviceSetting<TextSize> = {
    label: 'text size',
    tag: 'TEXT-SIZE',
    key: 'textSize',
    recordFile: 'textSize.json',
    defaultValue: 'default',
    valueOf: textSizeValue,
    classify: classifyTextSize,
};

export type TextSizeDriver = DeviceSettingDriver<TextSize>;

/** `<lane.stateDir>/textSize.json`: the run's authority for one lane. */
export type TextSizeLaneRecord = DeviceSettingLaneRecord;

export type TextSizeSession<L extends GuardLane> = DeviceSettingSession<L>;

export type TextSizeSessionDeps<L extends GuardLane> = DeviceSettingSessionDeps<TextSize, L>;

/** Whether a value is the guard's refusal for a text-size call. */
export const isTextSizeRefusedError = (value: unknown): value is DeviceSettingRefusedError =>
    isDeviceSettingRefusedError(value) && value.setting === TEXT_SIZE.label;

/**
 * Open the text-size session for one run.
 *
 * @sideEffect Calls the drivers and the injected record and log.
 */
export function openTextSizeSession<L extends GuardLane>(deps: TextSizeSessionDeps<L>): TextSizeSession<L> {
    return openDeviceSettingSession(TEXT_SIZE, deps);
}
