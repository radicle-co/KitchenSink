import { describe, expect, it } from 'vitest';

import { ENGLISH_FORMAT_REGIONS, ROUTE_REGIONS } from '../routeRegions.generated.js';
import { renderRouteRegionsModule } from '../routeRegionsSource.js';

import { PINNED_ROUTE_REGIONS } from '../__fixtures__/pinnedRouteRegions.js';

const byCode = (a: string, b: string): number => a.localeCompare(b, 'en');

describe('the generated route regions', () => {
    it('holds the 250 codes of i18n-iso-countries, sorted, with no duplicate', () => {
        expect(ROUTE_REGIONS).toHaveLength(250);
        expect([...ROUTE_REGIONS]).toEqual([...ROUTE_REGIONS].sort(byCode));
        expect(new Set(ROUTE_REGIONS).size).toBe(250);
    });

    it('is add-only: every pinned code is still a route region, because an address is a one-way door', () => {
        expect(PINNED_ROUTE_REGIONS).toHaveLength(250);
        expect(ROUTE_REGIONS).toEqual(expect.arrayContaining([...PINNED_ROUTE_REGIONS]));
    });

    it('holds XK as the one listed exception and never the reserved UK', () => {
        expect(ROUTE_REGIONS).toContain('XK');
        expect(ROUTE_REGIONS).toContain('GB');
        expect(ROUTE_REGIONS).not.toContain('UK');
    });

    it('lists English formats only for regions that CLDR holds, and always for the route default', () => {
        expect(ENGLISH_FORMAT_REGIONS).toContain('GB');
        expect(ENGLISH_FORMAT_REGIONS).toContain('FR');
        expect(ENGLISH_FORMAT_REGIONS).not.toContain('BR');
        expect(ENGLISH_FORMAT_REGIONS).not.toContain('XK');
        expect([...ENGLISH_FORMAT_REGIONS]).toEqual([...ENGLISH_FORMAT_REGIONS].sort(byCode));
    });

    it('matches a fresh regeneration from i18n-iso-countries and cldr-core', async () => {
        const { readFile } = await import('node:fs/promises');
        const committed = await readFile(new URL('../routeRegions.generated.ts', import.meta.url), 'utf8');
        expect(committed).toBe(renderRouteRegionsModule());
    });
});
