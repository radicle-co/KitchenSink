import { negotiateRouteLocale } from '@kitchensink/recipe-core/locales/route-locales';
import { describe, expect, it } from 'vitest';

import { localesFromAcceptLanguage } from '../matcher.js';

describe('localesFromAcceptLanguage', () => {
    it('orders tags by descending q-value', () => {
        expect(localesFromAcceptLanguage('fr;q=0.5,en;q=0.9,es;q=0.8')).toEqual(['en', 'es', 'fr']);
    });

    it('keeps region subtags and default (q=1) ordering', () => {
        expect(localesFromAcceptLanguage('en-US,en;q=0.9')).toEqual(['en-US', 'en']);
    });

    it('returns [] for an absent or empty header', () => {
        expect(localesFromAcceptLanguage(null)).toEqual([]);
        expect(localesFromAcceptLanguage(undefined)).toEqual([]);
        expect(localesFromAcceptLanguage('')).toEqual([]);
    });

    it('feeds negotiateRouteLocale end-to-end (header → negotiated locale)', () => {
        const requested = localesFromAcceptLanguage('es-MX,es;q=0.9,en-GB;q=0.5');

        expect(negotiateRouteLocale(requested)).toBe('en-MX');
    });
});
