/**
 * The locale instance of the device-setting guard (LOCALEDOOR). The engine is `deviceSettingGuard.ts`; this file owns the
 * locale's words (log tags, `locale.json`) and its meaning.
 *
 * @pattern Strategy — the {@link LOCALE} descriptor: what the setting is called and what its raw values mean.
 * @sideEffect Calls the drivers, through the engine.
 */
import {
    openDeviceSettingSession,
    type DeviceSetting,
    type DeviceSettingDriver,
    type DeviceSettingLaneRecord,
    type DeviceSettingSession,
    type DeviceSettingSessionDeps,
    type GuardLane,
} from './deviceSettingGuard.js';
import { classifyLocale, localeTag, type DeviceLocale } from './localeValues.js';

/** The locale setting: its words, its record file and the meaning of its raw values. */
export const LOCALE: DeviceSetting<DeviceLocale> = {
    label: 'locale',
    tag: 'LOCALE',
    key: 'locale',
    recordFile: 'locale.json',
    defaultValue: 'default',
    valueOf: (_platform, locale) => localeTag(locale),
    classify: classifyLocale,
};

/** What one platform does to a device's locale. */
export type LocaleDriver = DeviceSettingDriver<DeviceLocale>;

/** The record of one lane, in `<lane.stateDir>/locale.json`: the run's authority for it. */
export type LocaleLaneRecord = DeviceSettingLaneRecord;

/** The locale session of a run. */
export type LocaleSession<L extends GuardLane> = DeviceSettingSession<L>;

/** What opening the locale session needs. */
export type LocaleSessionDeps<L extends GuardLane> = DeviceSettingSessionDeps<DeviceLocale, L>;

/**
 * Open the locale session for one run.
 *
 * @sideEffect Calls the drivers and the injected record and log.
 */
export function openLocaleSession<L extends GuardLane>(deps: LocaleSessionDeps<L>): LocaleSession<L> {
    return openDeviceSettingSession(LOCALE, deps);
}
