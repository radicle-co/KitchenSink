import { describe, expect, it } from 'vitest';

import { listCovers, siteOf } from '../sourceLists.js';

describe('siteOf — the one stored form of a website', () => {
    it.each([
        ['https://COOKING.NYTIMES.COM:443/recipes/1', 'cooking.nytimes.com'],
        ['http://example.com:8443/a?b=c', 'example.com'],
        ['https://www.example.com/', 'example.com'],
        ['https://WWW.Example.com./', 'example.com'],
        ['https://example.com../', 'example.com'],
        ['https://bücher.example/', 'xn--bcher-kva.example'],
    ])('%s is %s', (address, site) => {
        expect(siteOf(address)).toBe(site);
    });
});

describe('listCovers — a listed site and its subdomains, never a look-alike', () => {
    const listed = new Set(['nytimes.com']);

    it.each(['nytimes.com', 'cooking.nytimes.com'])('covers %s', (site) => {
        expect(listCovers(listed, site)).toBe(true);
    });

    it.each(['evilnytimes.com', 'nytimes.com.evil.example', 'times.com', 'com'])('does not cover %s', (site) => {
        expect(listCovers(listed, site)).toBe(false);
    });

    it('covers nothing when nothing is listed', () => {
        expect(listCovers(new Set(), 'nytimes.com')).toBe(false);
    });
});
