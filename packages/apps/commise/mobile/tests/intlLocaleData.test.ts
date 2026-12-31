/**
 * The `Intl.ListFormat` and `Intl.RelativeTimeFormat` polyfills carry data for every format tag the phone can resolve
 * (R2-KTD9), so a phone in Britain says "a, b and c" and "3 wk ago", not the US forms. Hermes has neither constructor,
 * so the polyfills ARE the phone's output. The module that loads the data is generated from recipe-core's `FORMAT_TAGS`
 * and a drift row regenerates it. This file proves ListFormat and RelativeTimeFormat only; the native date and number
 * output is proven on a device (LOCALEDOOR AE9).
 */
import { FORMAT_TAGS } from '@kitchensink/recipe-core/locales/route-locales';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { renderIntlLocaleDataModule } from '../src/i18n/intlLocaleDataSource';

const generatedPath = join(import.meta.dirname, '..', 'src', 'i18n', 'intlLocaleData.generated.ts');

describe('the generated polyfill data module', () => {
    it('is what the generator renders now, so it cannot drift from FORMAT_TAGS', () => {
        expect(readFileSync(generatedPath, 'utf8')).toBe(renderIntlLocaleDataModule(FORMAT_TAGS));
    });

    it.each(['en-001', 'en-GB', 'en-DE', 'en-ZA', 'en-IN'])('loads both data files for %s', (tag) => {
        const source = readFileSync(generatedPath, 'utf8');

        expect(source).toContain(`import '@formatjs/intl-listformat/locale-data/${tag}.js';`);
        expect(source).toContain(`import '@formatjs/intl-relativetimeformat/locale-data/${tag}.js';`);
    });

    it('loads no data for en-US (bare en has it) and none for the pseudo locale', () => {
        const source = readFileSync(generatedPath, 'utf8');

        expect(source).not.toContain('locale-data/en-US');
        expect(source).not.toContain('locale-data/en-XA');
    });

    it('names a data file that exists in both packages for every format tag', () => {
        for (const tag of FORMAT_TAGS) {
            for (const pkg of ['intl-listformat', 'intl-relativetimeformat']) {
                expect(
                    () => import.meta.resolve(`@formatjs/${pkg}/locale-data/${tag}.js`),
                    `${pkg} ${tag}`,
                ).not.toThrow();
            }
        }
    });
});
