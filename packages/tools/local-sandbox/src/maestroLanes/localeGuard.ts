/**
 * The locale instance of the device-setting guard (LOCALEDOOR). The engine is `deviceSettingGuard.ts`; this file owns the
 * locale's words (log tags, `locale.json`) and its meaning.
 *
 * @pattern Strategy — the {@link LOCALE} descriptor: what the setting is called and what its raw values mean.
 * @sideEffect Calls the drivers, through the engine.
 */
import {
    isDeviceSettingRefusedError,
    openDeviceSettingSession,
    type DeviceSetting,
    type DeviceSettingDriver,
    type DeviceSettingLaneRecord,
    type DeviceSettingSession,
    type DeviceSettingSessionDeps,
    type GuardLane,
} from './deviceSettingGuard.js';
import { classifyLocale, localeTag, type DeviceLocale } from './localeValues.js';

const LOCALE: DeviceSetting<DeviceLocale> = {
    label: 'locale',
    tag: 'LOCALE',
    key: 'locale',
    defaultValue: 'default',
    valueOf: (_platform, locale) => localeTag(locale),
    classify: classifyLocale,
};

export type LocaleDriver = DeviceSettingDriver<DeviceLocale>;

/** `<lane.stateDir>/locale.json`: the run's authority for one lane. */
export type LocaleLaneRecord = DeviceSettingLaneRecord;

export type LocaleSession<L extends GuardLane> = DeviceSettingSession<L>;

export type LocaleSessionDeps<L extends GuardLane> = DeviceSettingSessionDeps<DeviceLocale, L>;

/** Whether a value is the guard's refusal for a locale call. */
export const isLocaleRefusedError = (value: unknown): boolean =>
    isDeviceSettingRefusedError(value) && value.setting === LOCALE.label;

/**
 * Open the locale session for one run.
 *
 * @sideEffect Calls the drivers and the injected record and log.
 */
export function openLocaleSession<L extends GuardLane>(deps: LocaleSessionDeps<L>): LocaleSession<L> {
    return openDeviceSettingSession(LOCALE, deps);
}
