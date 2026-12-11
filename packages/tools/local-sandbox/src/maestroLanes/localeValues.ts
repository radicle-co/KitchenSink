/**
 * The device locales the lane door can run under, and what each platform's readback of them means. Pure.
 *
 * @pattern Specification — one table of locales and one classifier, so no other file spells a locale's raw value.
 */
export const DEVICE_LOCALES = ['default', 'en-GB', 'en-DE'] as const;

export type DeviceLocale = (typeof DEVICE_LOCALES)[number];

export const isDeviceLocale = (value: string): value is DeviceLocale =>
    DEVICE_LOCALES.some((locale) => locale === value);

/**
 * The only flows a locale may run, or `undefined` when it may run any. `en-DE` prints the day first, so versions.yaml's
 * US branch would fail under it: its one flow is the comma-decimal number flow, which 003A U12 S4 writes under this name.
 */
export const flowsAllowedUnder = (locale: DeviceLocale): readonly string[] | undefined =>
    locale === 'en-DE' ? ['recipes/decimalInput.yaml'] : undefined;

export type LocalePlatform = 'android' | 'ios';

/** What a readback means: one of the locales, or something the door never writes (`other`). */
export type LocaleReading = DeviceLocale | 'other';

/** The language tag a locale is written as, and the value the flows read as `DEVICE_LOCALE`: `default` is `en-US`. */
export const localeTag = (locale: DeviceLocale): string => (locale === 'default' ? 'en-US' : locale);

/**
 * What a raw readback means. Both platforms read two stores, joined by `|`, and a locale counts only when they agree:
 * Android reads `persist.sys.locale` and the region in `am get-config` (`en-rGB`); iOS reads `AppleLanguages` (the
 * first entry) and `AppleLocale` (`en_GB`), because the region follows the second and a write of the first alone leaves
 * the US form (T0 item 7). An Android with no `persist.sys.locale` set and an `en-rUS` configuration is the default.
 *
 * @param raw - The joined readback, or `null` when nothing was read.
 */
export function classifyLocale(platform: LocalePlatform, raw: string | null): LocaleReading {
    const parts = raw?.split('|');

    if (parts?.length !== 2) {
        return 'other';
    }

    const [language = '', region = ''] = parts;

    return (
        DEVICE_LOCALES.find((locale) => {
            const tag = localeTag(locale);
            const regionOf = platform === 'android' ? tag.replace('-', '-r') : tag.replace('-', '_');
            const androidDefault = platform === 'android' && locale === 'default' && language === '';

            return (language === tag || androidDefault) && region === regionOf;
        }) ?? 'other'
    );
}
