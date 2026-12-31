import { afterEach, describe, expect, it, vi } from 'vitest';

import {
    CATALOG_LANGUAGES,
    DEFAULT_ROUTE_LOCALE,
    formatTagFor,
    formatTagFromMap,
    isRouteLocale,
    FORMAT_TAGS,
    negotiateRouteLocale,
    type RouteLocale,
} from '../routeLocales.js';
import { ENGLISH_FORMAT_REGIONS, ROUTE_REGIONS } from '../routeRegions.generated.js';

const INSTANT = new Date(Date.UTC(2026, 11, 8, 15, 4));
const DATE_OPTIONS: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' };

describe('the catalog languages and the route default', () => {
    it('holds en as the one catalog language and en-US as the route default', () => {
        expect(CATALOG_LANGUAGES).toEqual(['en']);
        expect(DEFAULT_ROUTE_LOCALE).toBe('en-US');
    });
});

describe('isRouteLocale', () => {
    it.each(['en-GB', 'en-BR', 'en-XK', 'en-001', 'en-US'])('is true for %s', (tag) => {
        expect(isRouteLocale(tag)).toBe(true);
    });

    it.each([
        'en-UK',
        'en-150',
        'en-gb',
        'EN-GB',
        'en',
        'en-',
        'fr-FR',
        'en-GB-x',
        ...['AC', 'CP', 'CQ', 'DG', 'EA', 'IC', 'TA', 'EU', 'QO', 'AN', 'AA', 'XX', 'ZZ'].map((r) => `en-${r}`),
    ])('is false for %s', (tag) => {
        expect(isRouteLocale(tag)).toBe(false);
    });

    it('routes en-XA only in a pseudo build', () => {
        expect(isRouteLocale('en-XA')).toBe(false);
        expect(isRouteLocale('en-XA', { pseudo: false })).toBe(false);
        expect(isRouteLocale('en-XA', { pseudo: true })).toBe(true);
    });
});

describe('negotiateRouteLocale', () => {
    it.each([
        [['en-GB'], 'en-GB'],
        [['fr-FR'], 'en-FR'],
        [['en', 'en-GB'], 'en-GB'],
        [['es-419'], 'en-US'],
        [['zh-Hant-TW'], 'en-TW'],
        [['sq-XK'], 'en-XK'],
        [['es-419', 'de-DE'], 'en-DE'],
        [['en', 'fr'], 'en-US'],
        [[], 'en-US'],
        [['not a tag!!', 'en-AU'], 'en-AU'],
        // Intl.Locale canonicalizes the reserved UK to GB, so a browser that sends en-UK is read as Britain.
        [['en-UK'], 'en-GB'],
    ])('reads %j as %s', (tags, expected) => {
        expect(negotiateRouteLocale(tags)).toBe(expected);
    });

    it.each(['IC', 'EA', 'AC', 'TA', 'DG'])('sends the unassigned phone region %s to en-001', (region) => {
        expect(negotiateRouteLocale([`es-${region}`])).toBe('en-001');
        expect(negotiateRouteLocale([`es-${region}`, 'fr-FR'])).toBe('en-001');
    });

    it('never throws on a malformed list, and answers en-US when nothing in it names a region', () => {
        expect(negotiateRouteLocale(['not a tag!!'])).toBe('en-US');
        expect(negotiateRouteLocale(['', '-', 'en-'])).toBe('en-US');
    });

    it('answers a locale of the supported set whatever is asked', () => {
        for (const tags of [['zz'], ['en-ZZ'], ['fr-XX'], ['en-EU'], ['x-private'], ['en-QO'], ['en-AN']]) {
            expect(isRouteLocale(negotiateRouteLocale(tags))).toBe(true);
        }
    });

    it('never maximizes: a bare language has no region, so en alone is en-US', () => {
        expect(negotiateRouteLocale(['en'])).toBe('en-US');
        expect(negotiateRouteLocale(['zh'])).toBe('en-US');
    });
});

describe('FORMAT_TAGS', () => {
    it('is every tag the map can give a format: en-001 and each English-format region but the US', () => {
        expect(FORMAT_TAGS).toContain('en-001');
        expect(FORMAT_TAGS).toContain('en-GB');
        expect(FORMAT_TAGS).toContain('en-DE');
        expect(FORMAT_TAGS).not.toContain('en-US');
        expect(FORMAT_TAGS).not.toContain('en-XA');
        expect(FORMAT_TAGS).not.toContain('en-BR');
    });

    it('is exactly the set formatTagFromMap answers over every route locale, with en-US left out', () => {
        const answered = new Set(ROUTE_REGIONS.map((region) => formatTagFromMap(`en-${region}`)));
        answered.delete('en-US');
        answered.add('en-001');

        expect(new Set(FORMAT_TAGS)).toEqual(answered);
        expect(new Set(FORMAT_TAGS).size).toBe(FORMAT_TAGS.length);
    });
});

describe('formatTagFor', () => {
    it('gives each region its own CLDR English formats, and en-001 where CLDR has none', () => {
        expect(formatTagFor('en-GB')).toBe('en-GB');
        expect(formatTagFor('en-BR')).toBe('en-001');
        expect(formatTagFor('en-XK')).toBe('en-001');
        expect(formatTagFor('en-001')).toBe('en-001');
        expect(formatTagFor('en-US')).toBe('en-US');
    });

    it('formats the pseudo locale as en-US, so its text is accented and its dates are US', () => {
        expect(formatTagFor('en-XA')).toBe('en-US');
    });

    it('resolves to the tag it answers, through resolvedOptions as well as the string', () => {
        for (const route of ['en-GB', 'en-BR', 'en-US', 'en-FR', 'en-XA'] as const) {
            const tag = formatTagFor(route);
            expect(new Intl.DateTimeFormat(tag).resolvedOptions().locale).toBe(tag);
        }
    });

    it('prints a fixed instant in each region exactly', () => {
        const format = (route: RouteLocale): string =>
            new Intl.DateTimeFormat(formatTagFor(route), DATE_OPTIONS).format(INSTANT);
        expect(format('en-GB')).toBe('8 Dec 2026, 15:04');
        expect(format('en-BR')).toBe('8 Dec 2026, 3:04 pm');
        expect(format('en-BR')).toBe(new Intl.DateTimeFormat('en-001', DATE_OPTIONS).format(INSTANT));
        expect(format('en-US')).toBe('Dec 8, 2026, 3:04 PM');
    });

    it('prints a number with the region marks', () => {
        expect(new Intl.NumberFormat(formatTagFor('en-FR')).format(1234.5)).toBe('1\u202F234,5');
        expect(new Intl.NumberFormat(formatTagFor('en-DE')).format(1234.5)).toBe('1.234,5');
    });

    it('names only route regions, so no format tag is read as an address it is not', () => {
        for (const region of ENGLISH_FORMAT_REGIONS) {
            expect(isRouteLocale(`en-${region}`), region).toBe(true);
        }
    });

    it('uses en-001, never the US form, when the engine resolves the tag to bare en', () => {
        const engineWithoutTheTag = (): string => 'en';
        expect(formatTagFor('en-GB', engineWithoutTheTag)).toBe('en-001');
        expect(formatTagFor('en-FR', engineWithoutTheTag)).toBe('en-001');
    });

    it('keeps en-US when the engine resolves it to bare en, because en is the US data', () => {
        expect(formatTagFor('en-US', () => 'en')).toBe('en-US');
        expect(formatTagFor('en-XA', () => 'en')).toBe('en-US');
    });

    it('keeps the tag when the engine holds it', () => {
        expect(formatTagFor('en-GB', (tag) => tag)).toBe('en-GB');
    });
});

describe('formatTagFromMap (R2-KTD12: the map alone, no engine)', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it.each([
        ['en-GB', 'en-GB'],
        ['en-BR', 'en-001'],
        ['en-001', 'en-001'],
        ['en-XK', 'en-001'],
        ['en-US', 'en-US'],
        ['en-XA', 'en-US'],
    ] as const)('%s gives %s', (route, tag) => {
        expect(formatTagFromMap(route)).toBe(tag);
    });

    it('never asks the engine, so an engine that lacks en-GB cannot change the answer', () => {
        const spy = vi.spyOn(Intl, 'DateTimeFormat');

        expect(formatTagFromMap('en-GB')).toBe('en-GB');
        expect(spy).not.toHaveBeenCalled();
    });
});
