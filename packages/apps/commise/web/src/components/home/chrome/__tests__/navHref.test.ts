/**
 * The web routes of the nav destinations, and `tabRootOf`: for every route, which tab it belongs to and whether it IS
 * that tab's root (blueprint slice 3 step 6). A second tap on the active tab navigates to the root from a pushed route
 * and scrolls to the top at the root (`buildSpec.md` §3.2); this table is what decides which.
 */
import { describe, expect, it } from 'vitest';

import { homeNavHref, tabRootOf } from '../navHref';

describe('homeNavHref', () => {
    it.each([
        ['home', '/en-US'],
        ['recipes', '/en-US/recipes'],
        ['discover', '/en-US/discover'],
        // The You tab is Profile (owner ruling 2026-11-11, N3).
        ['you', '/en-US/profile'],
    ] as const)('routes %s to %s', (id, href) => {
        expect(homeNavHref(id, 'en-US')).toBe(href);
    });

    it('has no route for an unshipped destination', () => {
        expect(homeNavHref('meal-plan', 'en-US')).toBeUndefined();
        expect(homeNavHref('grocery', 'en-US')).toBeUndefined();
    });
});

describe('tabRootOf', () => {
    const cases: readonly (readonly [string, ReturnType<typeof tabRootOf>])[] = [
        ['/en-US', { tab: 'home', atRoot: true }],
        ['/en-US/', { tab: 'home', atRoot: true }],
        ['/en-US/recipes', { tab: 'recipes', atRoot: true }],
        // Collections is the Recipes tab's second segment: a root, not a pushed screen.
        ['/en-US/collections', { tab: 'recipes', atRoot: true }],
        ['/en-US/recipes/01HX', { tab: 'recipes', atRoot: false }],
        ['/en-US/recipes/01HX/versions', { tab: 'recipes', atRoot: false }],
        ['/en-US/recipes/new', { tab: 'recipes', atRoot: false }],
        ['/en-US/recipes/01HX/edit', { tab: 'recipes', atRoot: false }],
        ['/en-US/recipes/parse', { tab: 'recipes', atRoot: false }],
        ['/en-US/collections/01HY', { tab: 'recipes', atRoot: false }],
        ['/en-US/discover', { tab: 'discover', atRoot: true }],
        // Profile is the You tab's ROOT (owner ruling 2026-11-11, N3: it no longer opens from an avatar). What Profile
        // pushes, Your foods and the data sources, belongs to the same tab and is pushed.
        ['/en-US/profile', { tab: 'you', atRoot: true }],
        ['/en-US/foods', { tab: 'you', atRoot: false }],
        ['/en-US/foods/01HZ', { tab: 'you', atRoot: false }],
        ['/en-US/legal/sources', { tab: 'you', atRoot: false }],
        ['/en-US/no-such-page', { tab: null, atRoot: false }],
    ];

    it.each(cases)('%s', (pathname, expected) => {
        expect(tabRootOf(pathname, 'en-US')).toStrictEqual(expected);
    });

    it('reads a preview base path and another locale', () => {
        expect(tabRootOf('/pr-91/de/recipes', 'de')).toStrictEqual({ tab: 'recipes', atRoot: true });
    });
});
