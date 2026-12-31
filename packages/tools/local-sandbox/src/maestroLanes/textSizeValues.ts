import type { DevicePlatform } from './deviceSettingGuard.js';

/**
 * The two text sizes the lane door can run at, and what each platform calls them. Pure.
 *
 * @pattern Specification — one table of values and one classifier, so no other file spells a platform's size.
 */
export type TextSize = 'default' | 'largest';

export const isTextSize = (value: string): value is TextSize => value === 'default' || value === 'largest';

/** What a readback means: one of the two sizes, or something the door never writes (`other`). */
export type TextSizeReading = TextSize | 'other';

const VALUES: Readonly<Record<DevicePlatform, Readonly<Record<TextSize, string>>>> = {
    ios: { default: 'large', largest: 'accessibility-extra-extra-extra-large' },
    android: { default: '1.0', largest: '2.0' },
};

/** The platform's own value for a size: the iOS content size category, or the Android `font_scale`. */
export const textSizeValue = (platform: DevicePlatform, size: TextSize): string => VALUES[platform][size];

/**
 * What a raw readback means. Android reports an unset `font_scale` as `null` (the default) and may print `1` for `1.0`.
 *
 * @param raw - The raw value, or `null` when Android has none set.
 */
export function classifyTextSize(platform: DevicePlatform, raw: string | null): TextSizeReading {
    if (platform === 'ios') {
        if (raw === VALUES.ios.default) {
            return 'default';
        }

        return raw === VALUES.ios.largest ? 'largest' : 'other';
    }

    if (raw === null) {
        return 'default';
    }

    const scale = /^\d+(?:\.\d+)?$/u.test(raw) ? Number(raw) : Number.NaN;

    if (scale === 1) {
        return 'default';
    }

    return scale === 2 ? 'largest' : 'other';
}
