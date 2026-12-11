/** The locale table and its readback classifier (LOCALEDOOR T3): what is a locale, and when two stores agree. */
import { describe, expect, it } from 'vitest';

import { LOCALE } from '../localeGuard.js';
import { TEXT_SIZE } from '../textSizeGuard.js';

import { classifyLocale, DEVICE_LOCALES, isDeviceLocale, localeTag, storedLocale } from '../localeValues.js';

describe('the locale table', () => {
    it('names exactly default, en-GB and en-DE, and nothing else is a locale (AE1)', () => {
        expect([...DEVICE_LOCALES]).toEqual(['default', 'en-GB', 'en-DE']);
        expect(isDeviceLocale('en-GB')).toBe(true);
        expect(isDeviceLocale('fr-FR')).toBe(false);
        expect(isDeviceLocale('en-US')).toBe(false);
        expect(isDeviceLocale('')).toBe(false);
    });

    it('gives the one tag every consumer reads: en-US for the default, the locale itself otherwise', () => {
        expect(DEVICE_LOCALES.map(localeTag)).toEqual(['en-US', 'en-GB', 'en-DE']);
    });
});

describe('what an Android readback means (the system locale | the configuration region)', () => {
    it.each([
        ['en-GB|en-rGB', 'en-GB'],
        ['en-DE|en-rDE', 'en-DE'],
        ['en-US|en-rUS', 'default'],
        ['|en-rUS', 'default'],
    ])('reads %j as %s', (raw, expected) => {
        expect(classifyLocale('android', raw)).toBe(expected);
    });

    it.each([['en-GB|en-rUS'], ['|en-rGB'], ['en-GB|en-rDE'], ['fr-FR|fr-rFR'], ['en-GB'], ['']])(
        'does not count %j as a locale it names: the two stores must agree',
        (raw) => {
            expect(classifyLocale('android', raw)).toBe('other');
        },
    );

    it('reads a missing value as other', () => {
        expect(classifyLocale('android', null)).toBe('other');
    });
});

describe('what an iOS readback means (the language list | the region)', () => {
    it.each([
        ['en-GB|en_GB', 'en-GB'],
        ['en-DE|en_DE', 'en-DE'],
        ['en-US|en_US', 'default'],
    ])('reads %j as %s', (raw, expected) => {
        expect(classifyLocale('ios', raw)).toBe(expected);
    });

    it.each([['en-GB|en_US'], ['en-US|en_GB'], ['en-GB|en_DE'], ['en-GB'], ['The domain/default pair does not exist']])(
        'does not count %j: the language list and the region must agree',
        (raw) => {
            expect(classifyLocale('ios', raw)).toBe('other');
        },
    );
});

describe('storedLocale', () => {
    it.each(['android', 'ios'] as const)(
        'is read back as the same locale by the classifier, for every locale on %s',
        (platform) => {
            for (const locale of DEVICE_LOCALES) {
                const stored = storedLocale(platform, locale);

                expect(classifyLocale(platform, `${stored.language}|${stored.region}`), locale).toBe(locale);
            }
        },
    );

    it.each([
        ['android', 'default', 'en-US', 'en-rUS'],
        ['android', 'en-GB', 'en-GB', 'en-rGB'],
        ['android', 'en-DE', 'en-DE', 'en-rDE'],
        ['ios', 'default', 'en-US', 'en_US'],
        ['ios', 'en-GB', 'en-GB', 'en_GB'],
        ['ios', 'en-DE', 'en-DE', 'en_DE'],
    ] as const)('spells %s %s as %s and %s', (platform, locale, language, region) => {
        expect(storedLocale(platform, locale)).toEqual({ language, region });
    });
});

describe('the device setting descriptors', () => {
    it('keep the record of each setting in its own file, so the two never share one', () => {
        expect(TEXT_SIZE.recordFile).toBe('textSize.json');
        expect(LOCALE.recordFile).toBe('locale.json');
    });
});
