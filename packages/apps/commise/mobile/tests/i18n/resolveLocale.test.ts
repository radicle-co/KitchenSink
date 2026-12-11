import { resolveMessages } from '@commise/i18n';
import { describe, expect, it } from 'vitest';

import { resolveDeviceLocale } from '../../src/i18n/resolveLocale';

describe('resolveDeviceLocale', () => {
    it.each([
        ['GB', 'en-GB'],
        ['DE', 'en-DE'],
        ['US', 'en-US'],
        ['XK', 'en-XK'],
        // The five regions a phone offers but ISO has not assigned format as world English (R2-KTD2a).
        ['IC', 'en-001'],
        ['EA', 'en-001'],
        ['AC', 'en-001'],
        ['TA', 'en-001'],
        ['DG', 'en-001'],
        // No readable region: the default.
        [null, 'en-US'],
        ['gb', 'en-GB'],
        [undefined, 'en-US'],
        ['', 'en-US'],
        ['ZZ', 'en-US'],
        ['419', 'en-US'],
        ['not a region', 'en-US'],
    ])('resolves the phone region %j to the route locale %s', (regionCode, expected) => {
        expect(resolveDeviceLocale(regionCode)).toBe(expected);
    });

    it('reads the same strings under a regional route locale as under the en catalog key', () => {
        const messages = { en: { title: 'Recent recipes' } };

        expect(resolveMessages(messages, resolveDeviceLocale('GB')).title).toBe('Recent recipes');
    });
});
