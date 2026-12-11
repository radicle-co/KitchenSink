import { describe, expect, it, vi } from 'vitest';

import { canonicalPathFor } from '../../src/lib/canonicalPath';

describe('canonicalPathFor (R2-KTD10, R2-KTD14)', () => {
    it.each([
        ['en-GB', '/en-GB/collections', '/en-GB/collections'],
        ['en-BR', '/en-BR/collections', '/en-001/collections'],
        ['en-001', '/en-001/collections', '/en-001/collections'],
        ['en-XK', '/en-XK/recipes/abc', '/en-001/recipes/abc'],
        ['en-US', '/en-US', '/en-US'],
        ['en-BR', '/en-BR', '/en-001'],
        ['en-GB', '/en-GB/', '/en-GB/'],
    ] as const)('names the format locale address for %s at %s: %s', (route, pathname, href) => {
        expect(canonicalPathFor(route, pathname)).toBe(href);
    });

    it('keeps the path below the locale segment, whatever it holds', () => {
        expect(canonicalPathFor('en-BR', '/en-BR/en-GB/x')).toBe('/en-001/en-GB/x');
    });

    it('does not ask the running engine, so Node and the browser name the same address (R2-KTD12)', () => {
        const lacksEnGb = vi
            .spyOn(Intl, 'DateTimeFormat')
            .mockImplementation(
                () => ({ resolvedOptions: () => ({ locale: 'en' }) }) as unknown as Intl.DateTimeFormat,
            );

        expect(canonicalPathFor('en-GB', '/en-GB/collections')).toBe('/en-GB/collections');
        lacksEnGb.mockRestore();
    });
});
