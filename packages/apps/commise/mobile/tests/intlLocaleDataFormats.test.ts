/**
 * What a phone says once the generated data is loaded (the forced polyfills, as Hermes runs them): the UK forms for
 * `en-GB`, the US forms for `en`. Fails while only `en` data loads. ListFormat and RelativeTimeFormat only.
 */
import '@formatjs/intl-listformat/polyfill-force.js';
import '@formatjs/intl-relativetimeformat/polyfill-force.js';
import '@formatjs/intl-listformat/locale-data/en.js';
import '@formatjs/intl-relativetimeformat/locale-data/en.js';
import '../src/i18n/intlLocaleData.generated';
import { describe, expect, it } from 'vitest';

describe('the polyfilled Intl under the generated data', () => {
    it('lists as a UK phone does, with no serial comma', () => {
        expect(new Intl.ListFormat('en-GB', { type: 'conjunction' }).format(['a', 'b', 'c'])).toBe('a, b and c');
        expect(new Intl.ListFormat('en-US', { type: 'conjunction' }).format(['a', 'b', 'c'])).toBe('a, b, and c');
    });

    it('says narrow relative time as a UK phone does', () => {
        expect(new Intl.RelativeTimeFormat('en-GB', { style: 'narrow' }).format(-3, 'week')).toBe('3 wk ago');
        expect(new Intl.RelativeTimeFormat('en-US', { style: 'narrow' }).format(-3, 'week')).toBe('3w ago');
    });
});
