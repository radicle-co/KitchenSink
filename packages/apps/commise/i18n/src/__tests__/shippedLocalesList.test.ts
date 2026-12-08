import {
    DEFAULT_ROUTE_LOCALE as recipeCoreRouteLocale,
    SHIPPED_LOCALES,
} from '@kitchensink/recipe-core/locales/shipped-locales';
import { describe, expect, it } from 'vitest';

import { DEFAULT_LOCALE, DEFAULT_ROUTE_LOCALE, SUPPORTED_LOCALES } from '../index.js';

describe('the shared shipped-locale list', () => {
    it('is the recipe-core list itself, not a copy', () => {
        expect(SUPPORTED_LOCALES).toBe(SHIPPED_LOCALES);
        expect(DEFAULT_ROUTE_LOCALE).toBe(recipeCoreRouteLocale);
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
