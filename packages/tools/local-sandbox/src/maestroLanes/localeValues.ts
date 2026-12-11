import type { DevicePlatform } from './deviceSettingGuard.js';

/**
 * The device locales the lane door can run under, and what each platform's readback of them means. Pure.
 *
 * @pattern Specification — one table of locales and one classifier, so no other file spells a locale's raw value.
 */
export const DEVICE_LOCALES = ['default', 'en-GB', 'en-DE'] as const;

/** One of the locales the door can run under. */
export type DeviceLocale = (typeof DEVICE_LOCALES)[number];

/** Whether a string names one of the {@link DEVICE_LOCALES}. Pure. */
export const isDeviceLocale = (value: string): value is DeviceLocale =>
    DEVICE_LOCALES.some((locale) => locale === value);

/** What a readback means: one of the locales, or something the door never writes (`other`). */
export type LocaleReading = DeviceLocale | 'other';

/** The language tag a locale is written as, and the value the flows read as `DEVICE_LOCALE`: `default` is `en-US`. */
export const localeTag = (locale: DeviceLocale): string => (locale === 'default' ? 'en-US' : locale);

/** The two stores a locale is kept in on a device: the language tag, and the region form of the platform. */
export interface StoredLocale {
    /** `en-GB`: Android `persist.sys.locale`, iOS the first `AppleLanguages` entry. */
    readonly language: string;
    /** Android `en-rGB` (the region in `am get-config`), iOS `en_GB` (`AppleLocale`). */
    readonly region: string;
}

/**
 * How a locale is stored on a platform: the one place the stored forms are spelled, read by the classifier and the iOS
 * write. Pure.
 *
 * @param platform - The device platform.
 * @param locale - The locale the door writes.
 */
export function storedLocale(platform: DevicePlatform, locale: DeviceLocale): StoredLocale {
    const tag = localeTag(locale);

    return { language: tag, region: platform === 'android' ? tag.replace('-', '-r') : tag.replace('-', '_') };
}

/**
 * What a raw readback means. Both platforms read two stores, joined by `|`, and a locale counts only when they agree:
 * Android reads `persist.sys.locale` and the region in `am get-config` (`en-rGB`); iOS reads `AppleLanguages` (the
 * first entry) and `AppleLocale` (`en_GB`), because the region follows the second and a write of the first alone leaves
 * the US form (T0 item 7). An Android with no `persist.sys.locale` set and an `en-rUS` configuration is the default.
 *
 * @param raw - The joined readback, or `null` when nothing was read.
 */
export function classifyLocale(platform: DevicePlatform, raw: string | null): LocaleReading {
    const parts = raw?.split('|');

    if (parts?.length !== 2) {
        return 'other';
    }

    const [language = '', region = ''] = parts;

    return (
        DEVICE_LOCALES.find((locale) => {
            const stored = storedLocale(platform, locale);
            const androidDefault = platform === 'android' && locale === 'default' && language === '';

            return (language === stored.language || androidDefault) && region === stored.region;
        }) ?? 'other'
    );
}
