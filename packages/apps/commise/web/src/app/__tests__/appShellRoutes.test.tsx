/**
 * Shell coverage for EVERY authenticated route (L9 / FR-044 / FR-046).
 *
 * `AppShell`'s own docblock states that "Every authenticated route … renders inside this ONE shell". That was
 * false: only five routes were wrapped, so opening a recipe, a collection, or discovery on mobile web left the
 * viewer with no bottom tab bar and no way out — the loudest navigation defect on the web app. This suite is
 * the invariant behind that sentence, and it is table-driven so a NEW authenticated route cannot quietly ship
 * chrome-less: add the page, add its row.
 *
 * Each page is invoked as the plain async function a Next server-component page is (the `dataPagePrefetch`
 * precedent — no framework runtime needed) and the returned ELEMENT TREE is inspected, so no client container
 * is mounted and no provider stack is required. Two things are asserted per route:
 *
 *  1. It renders its content inside `AppShell`, with the `activeId` that highlights the right destination AND
 *     the `titleId` that names the surface in the top bar. The bar's title used to be hard-coded 'Home' for
 *     every shell route; this table is the invariant that a new route names ITSELF.
 *  2. It is `dynamic = 'force-dynamic'`. The shell's Clerk-backed hooks need a live session, so a
 *     statically-prerendered shell route fails `next build` — the trap already hit on `/account`,
 *     `/settings`, and `/profile`. Asserting the flag here catches it before the build does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';

import { RecipeServiceClient } from '@kitchensink/recipe-service-client';
import type { HomeNavItemId } from '@commise/features-core';

import { SHELL_SURFACE_IDS, type ShellSurfaceId } from '@/components/app/shellSurfaces';

// `/recipes` reads its list/grid cookie (slice 4); there is no request scope under vitest.
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined }) }));

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }));
vi.mock('next/navigation', () => ({
    redirect: vi.fn((url: string) => {
        // Mirrors Next's real `redirect()`: typed `never`, aborts the page by throwing.
        throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    notFound: vi.fn(() => {
        // Mirrors Next's real `notFound()`: typed `never`, aborts the page by throwing.
        throw new Error('NEXT_NOT_FOUND');
    }),
}));

const { auth } = await import('@clerk/nextjs/server');
const mockedAuth = vi.mocked(auth);

const { AppShell } = await import('@/components/app/AppShell');

/** One authenticated route: how to invoke it, which destination it marks active, and how it titles itself. */
interface ShellRoute {
    /** The route path, for test names. */
    readonly path: string;
    /** Import the page module (its default export is the server page; `dynamic` is its route flag). */
    readonly load: () => Promise<{ default: (props: never) => Promise<ReactElement>; dynamic?: string }>;
    /** The page's own arguments (Next passes promises). */
    readonly props: () => unknown;
    /** The destination the shell must highlight. */
    readonly activeId: HomeNavItemId | null;
    /** The surface the top bar must name (never the hard-coded 'Home' this replaced). */
    readonly titleId: ShellSurfaceId;
}

const localeParams = () => ({ params: Promise.resolve({ locale: 'en-US' }) });
// A UUID: the recipe pages answer not-found for a segment that is not a recipe id (`recipeRouteIds.test.tsx`).
const idParams = () => ({ params: Promise.resolve({ locale: 'en-US', id: '0a6c2f4e-8b1d-4c3a-9e2f-1d2c3b4a5f60' }) });

/**
 * Every route whose page wraps the shell itself. `/profile` wraps inside its own
 * `*Content` component instead (its suite asserts the shell there), so it appears only in the
 * `force-dynamic` table below.
 */
const shellRoutes: readonly ShellRoute[] = [
    {
        path: '/[locale]/recipes',
        load: () => import('../[locale]/recipes/page'),
        props: localeParams,
        activeId: 'recipes',
        titleId: 'recipes',
    },
    {
        path: '/[locale]/recipes/new',
        load: () => import('../[locale]/recipes/new/page'),
        props: localeParams,
        activeId: 'recipes',
        titleId: 'recipeNew',
    },
    {
        path: '/[locale]/recipes/[id]',
        load: () => import('../[locale]/recipes/[id]/page'),
        props: idParams,
        activeId: 'recipes',
        titleId: 'recipeDetail',
    },
    {
        path: '/[locale]/recipes/[id]/edit',
        load: () => import('../[locale]/recipes/[id]/edit/page'),
        props: idParams,
        activeId: 'recipes',
        titleId: 'recipeEdit',
    },
    {
        path: '/[locale]/recipes/[id]/versions',
        load: () => import('../[locale]/recipes/[id]/versions/page'),
        props: idParams,
        activeId: 'recipes',
        titleId: 'recipeVersions',
    },
    {
        path: '/[locale]/foods',
        load: () => import('../[locale]/foods/page'),
        props: localeParams,
        // Your foods opens from Profile, so it belongs to the You tab (owner ruling 2026-11-11, N3).
        activeId: 'you',
        titleId: 'yourFoods',
    },
    {
        path: '/[locale]/foods/[foodId]',
        load: () => import('../[locale]/foods/[foodId]/page'),
        props: () => ({ params: Promise.resolve({ locale: 'en-US', foodId: '01JFOOD0000000000000000001' }) }),
        // A food page belongs to Your foods, so it marks the You tab, as navHref maps /foods (2026-11-11).
        activeId: 'you',
        titleId: 'food',
    },
    {
        path: '/[locale]/discover',
        load: () => import('../[locale]/discover/page'),
        props: () => ({ params: Promise.resolve({ locale: 'en-US' }), searchParams: Promise.resolve({}) }),
        activeId: 'discover',
        titleId: 'discover',
    },
    {
        path: '/[locale]/collections',
        load: () => import('../[locale]/collections/page'),
        props: localeParams,
        activeId: 'recipes',
        titleId: 'collections',
    },
    {
        path: '/[locale]/collections/[id]',
        load: () => import('../[locale]/collections/[id]/page'),
        props: idParams,
        activeId: 'recipes',
        titleId: 'collectionDetail',
    },
];

/** The remaining authenticated routes — shell-hosted, so they carry the same prerender constraint. */
const contentSplitRoutes: readonly { readonly path: string; readonly load: () => Promise<{ dynamic?: string }> }[] = [
    { path: '/[locale]', load: () => import('../[locale]/page') },
    { path: '/[locale]/profile', load: () => import('../[locale]/profile/page') },
    { path: '/[locale]/legal/sources', load: () => import('../[locale]/legal/sources/page') },
];

/** Resolve `auth()` as an authenticated caller with a fixed session token. */
function mockAuthed(): void {
    mockedAuth.mockResolvedValue({
        userId: 'usr_1',
        getToken: async () => 'tok_1',
    } as unknown as Awaited<ReturnType<typeof auth>>);
}

/**
 * The FIRST element of the given component type in `node`'s tree, searched depth-first through `children`.
 * Pure.
 */
function findElementByType(node: ReactNode, type: unknown): ReactElement | undefined {
    if (Array.isArray(node)) {
        for (const child of node) {
            const found = findElementByType(child as ReactNode, type);

            if (found !== undefined) {
                return found;
            }
        }

        return undefined;
    }

    if (!isValidElement(node)) {
        return undefined;
    }

    if (node.type === type) {
        return node;
    }

    return findElementByType((node.props as { children?: ReactNode }).children, type);
}

/**
 * Stop the SSR prefetches from reaching the network. `prefetchQuery`/`prefetchInfiniteQuery` catch their
 * query's error, so a rejection dehydrates to an empty state and the page still returns its full tree — which
 * is all this suite reads. (The prefetch contract itself is covered by `dataPagePrefetch.test.tsx`.)
 */
function stubDataMethods(): void {
    for (const method of ['listRecipes', 'getRecipeById', 'searchRecipes', 'listCollections'] as const) {
        vi.spyOn(RecipeServiceClient.prototype, method).mockRejectedValue(new Error('not exercised here'));
    }
}

afterEach(() => {
    vi.restoreAllMocks();
});

describe('every authenticated route renders inside the app navigation shell', () => {
    for (const route of shellRoutes) {
        it(`${route.path} wraps its surface in AppShell (activeId: ${route.activeId})`, async () => {
            mockAuthed();
            stubDataMethods();

            const { default: Page } = await route.load();
            const element = await Page(route.props() as never);
            const shell = findElementByType(element, AppShell);

            expect(shell, `${route.path} renders no AppShell`).toBeDefined();
            expect((shell?.props as { activeId?: string } | undefined)?.activeId).toBe(route.activeId);
            // The shell wraps the surface — it is never rendered empty beside it.
            expect((shell?.props as { children?: ReactNode } | undefined)?.children).toBeDefined();
        });
    }
});

describe('every authenticated route names ITSELF in the top bar', () => {
    // The bar's title was hard-coded 'Home' on all 15 shell routes. A route that forgets its own `titleId`
    // silently falls back to Home again, which is exactly the defect — so each row asserts the real value.
    for (const route of shellRoutes) {
        it(`${route.path} passes titleId "${route.titleId}"`, async () => {
            mockAuthed();
            stubDataMethods();

            const { default: Page } = await route.load();
            const element = await Page(route.props() as never);
            const shell = findElementByType(element, AppShell);

            expect((shell?.props as { titleId?: string } | undefined)?.titleId).toBe(route.titleId);
        });
    }

    it('assigns a DISTINCT surface id to every shell route (no two routes share a title)', () => {
        const assigned = shellRoutes.map((route) => route.titleId);

        expect(new Set(assigned).size).toBe(assigned.length);
    });

    it('leaves no declared surface id unused — every one is reachable from a route', () => {
        // `/[locale]` (home) plus the three content-split routes wrap the shell inside their own `*Content`
        // component, so they are covered by those suites rather than the element-tree table above.
        const covered = new Set<ShellSurfaceId>([
            ...shellRoutes.map((route) => route.titleId),
            'home',
            'profile',
            'dataSources',
            // The 404 page: no route renders it, a boundary does (`NotFoundSurface.test.tsx`).
            'notFound',
        ]);

        expect([...SHELL_SURFACE_IDS].filter((id) => !covered.has(id))).toEqual([]);
    });
});

/**
 * The middleware matcher skips a path that names a static file, so `clerkMiddleware` never runs for it and `auth()`
 * throws: `/en-US/collections/cover.png` answered 500, and so did the same shape on every other protected page (a locale
 * segment of `cover.png`). Each page must answer 404 BEFORE it reads `auth()` — they all do it through
 * `requireSignedIn`, and this table is what keeps a new page from reading `auth()` first.
 */
describe('every protected route answers 404 to a static-file address, before auth()', () => {
    const everyPage = [...shellRoutes, ...contentSplitRoutes];
    const withParams = (params: Record<string, string>) => ({
        params: Promise.resolve(params),
        searchParams: Promise.resolve({}),
    });

    for (const route of everyPage) {
        it(`${route.path} refuses a locale segment that names a file`, async () => {
            mockedAuth.mockReset();
            const { default: Page } = (await route.load()) as { default: (props: never) => Promise<unknown> };

            await expect(
                Page(withParams({ locale: 'cover.png', id: '0a6c2f4e-8b1d-4c3a-9e2f-1d2c3b4a5f60' }) as never),
            ).rejects.toThrow('NEXT_NOT_FOUND');
            expect(mockedAuth).not.toHaveBeenCalled();
        });
    }

    for (const route of everyPage.filter((candidate) => candidate.path.includes('[id]'))) {
        it(`${route.path} refuses an id segment that names a file`, async () => {
            mockedAuth.mockReset();
            const { default: Page } = (await route.load()) as { default: (props: never) => Promise<unknown> };

            await expect(Page(withParams({ locale: 'en-US', id: 'cover.png' }) as never)).rejects.toThrow(
                'NEXT_NOT_FOUND',
            );
            expect(mockedAuth).not.toHaveBeenCalled();
        });
    }
});

describe('every shell-hosted route is per-request dynamic', () => {
    // The shell reads the live Clerk session, so a statically prerendered shell route fails `next build`.
    for (const route of [...shellRoutes, ...contentSplitRoutes]) {
        it(`${route.path} declares force-dynamic`, async () => {
            const module = await route.load();

            expect(module.dynamic).toBe('force-dynamic');
        });
    }
});
