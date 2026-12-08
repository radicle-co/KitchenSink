import { describe, expect, it } from 'vitest';

import { DEFAULT_ROUTE_LOCALE, SHIPPED_LOCALES } from '../shippedLocales.js';

describe('the shipped locales', () => {
    it('ships en-US and nothing else', () => {
        expect(SHIPPED_LOCALES).toEqual(['en-US']);
    });

    it('routes to en-US when a path or a visitor names no shipped locale', () => {
        expect(DEFAULT_ROUTE_LOCALE).toBe('en-US');
    });

    it('holds the route default in the list, so the default is always a shipped locale', () => {
        expect(SHIPPED_LOCALES).toContain(DEFAULT_ROUTE_LOCALE);
    });
});
