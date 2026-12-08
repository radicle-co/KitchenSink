import { resolveMessages } from '@commise/i18n';
import { describe, expect, it } from 'vitest';

import { resolveDeviceLocale } from '../../src/i18n/resolveLocale';

describe('resolveDeviceLocale', () => {
    it.each([[['en-US']], [['en-GB']], [['en-US', 'en']], [['fr-FR', 'en-US']], [['fr-FR', 'de-DE']], [['zz']], [[]]])(
        'resolves en-US, the one shipped locale, for the device list %j',
        (languageTags) => {
            expect(resolveDeviceLocale(languageTags)).toBe('en-US');
        },
    );

    it('reads the same strings under en-US as under the en catalog key', () => {
        const messages = { en: { title: 'Recent recipes' } };

        expect(resolveMessages(messages, resolveDeviceLocale(['en-GB'])).title).toBe('Recent recipes');
    });
});
