import * as recipeCore from '@kitchensink/recipe-core/locales/route-locales';
import { describe, expect, it } from 'vitest';

import * as i18n from '../index.js';
import { DEFAULT_LOCALE, DEFAULT_ROUTE_LOCALE } from '../index.js';

describe('the locale lists', () => {
    it('are the recipe-core values themselves, not copies', () => {
        expect(i18n.CATALOG_LANGUAGES).toBe(recipeCore.CATALOG_LANGUAGES);
        expect(DEFAULT_ROUTE_LOCALE).toBe(recipeCore.DEFAULT_ROUTE_LOCALE);
    });

    it('no longer export the old single list, whose one meaning split in two', () => {
        expect('SUPPORTED_LOCALES' in i18n).toBe(false);
        expect('isSupportedLocale' in i18n).toBe(false);
    });

    it('read an Accept-Language header through negotiator and the recipe-core rule', () => {
        const route = (header: string): string =>
            recipeCore.negotiateRouteLocale(i18n.localesFromAcceptLanguage(header));
        expect(route('en, en-GB;q=0.9')).toBe('en-GB');
        expect(route('fr-FR,fr;q=0.9')).toBe('en-FR');
        expect(route('es-419,es;q=0.9')).toBe('en-US');
        expect(route('es-IC, fr-FR')).toBe('en-001');
        expect(route('zh-Hant-TW')).toBe('en-TW');
        expect(route('')).toBe('en-US');
        expect(route('%%%;;;')).toBe('en-US');
    });

    it('keeps the catalog key at en', () => {
        expect(DEFAULT_LOCALE).toBe('en');
    });
});

describe('formatting under the route locale', () => {
    const date = new Date('2026-12-06T12:00:00Z');

    it.each([
        [
            'a date',
            (locale: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(date),
        ],
        ['a decimal number', (locale: string) => new Intl.NumberFormat(locale).format(1234567.891)],
        ['a plural category', (locale: string) => new Intl.PluralRules(locale).select(1)],
        [
            'a relative time',
            (locale: string) => new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-1, 'day'),
        ],
    ])('gives %s the same text under en and en-US', (_name, format) => {
        expect(format('en-US')).toBe(format('en'));
    });

    it('pins the exact en-US strings', () => {
        expect(new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(date)).toBe(
            'Dec 6, 2026',
        );
        expect(new Intl.NumberFormat('en-US').format(1234567.891)).toBe('1,234,567.891');
        expect(new Intl.PluralRules('en-US').select(1)).toBe('one');
        expect(new Intl.RelativeTimeFormat('en-US', { numeric: 'auto' }).format(-1, 'day')).toBe('yesterday');
    });
});
