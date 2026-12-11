/**
 * The locale root layout's composition — the ONE place the whole web app's document shell is assembled.
 *
 * `[locale]/layout.tsx` is the App Router root layout (it owns `<html>`/`<body>`; there is no
 * `app/layout.tsx`), so anything mounted here is mounted on EVERY page. That makes it the correct — and
 * the only — home for a document-level side-effect component such as Vercel Web Analytics, and it makes
 * "exactly once" a property worth asserting rather than assuming: a second `<Analytics />` added lower in
 * the tree would double-count every page view, and one added outside `<body>` would not ship at all.
 *
 * Pattern: the layout is a **Composite** of providers (Clerk → Locale → Recipe) with analytics as a
 * **Null Object** leaf — it renders no DOM, only a document-level effect. The provider ORDER is a
 * contract, not an accident (`RecipeProviders` calls `useAuth`, so it must sit inside `ClerkProvider`;
 * `LocaleProvider` feeds `useMessages` beneath both), so this suite pins the whole chain: an
 * "insert the analytics tag" edit that reshuffles the providers fails here rather than at runtime.
 *
 * The leaf is `<RedactedAnalytics />`, never the vendor's `<Analytics />` directly — the wrapper is what
 * binds the `beforeSend` URL redaction (`src/lib/analyticsRedaction.ts`), so mounting the raw leaf here
 * would ship every page view's full query string. Both facts are asserted below: the wrapper is present
 * AND the raw leaf is absent, so a revert to `<Analytics />` fails here rather than in production traffic.
 *
 * The layout is invoked as the plain async function a Next server component is, and the returned ELEMENT
 * TREE is inspected (the `appShellRoutes` / `dataPagePrefetch` precedent) — no framework runtime, no
 * mounting, and therefore no chance of a real analytics beacon. `@vercel/analytics/next` is mocked
 * regardless, both to keep the network unreachable and so the raw-leaf absence check compares against a
 * known export identity.
 */
import { assert, describe, expect, it, vi } from 'vitest';
import type { ReactElement, ReactNode } from 'react';
import { isValidElement } from 'react';

vi.mock('@vercel/analytics/next', () => ({ Analytics: vi.fn((): null => null) }));
// The layout reads ONE cookie, the sidebar's collapse preference (slice 3).
const cookieJar = vi.hoisted(() => ({ sidebar: undefined as string | undefined }));
vi.mock('next/headers', () => ({
    cookies: async () => ({
        get: (name: string) =>
            name === 'commise.sidebar' && cookieJar.sidebar !== undefined
                ? { name, value: cookieJar.sidebar }
                : undefined,
    }),
}));
vi.mock('next/navigation', () => ({
    notFound: vi.fn(() => {
        // Mirrors Next's real `notFound()`: typed `never`, aborts the render by throwing.
        throw new Error('NEXT_NOT_FOUND');
    }),
}));

const { Analytics } = await import('@vercel/analytics/next');
const { ClerkProvider } = await import('@clerk/nextjs');
const { LocaleProvider } = await import('@commise/i18n/react');
const { RedactedAnalytics } = await import('@/components/app/RedactedAnalytics');
const { RecipeProviders } = await import('@/components/recipes/RecipeProviders');
const { SidebarPreferenceProvider } = await import('@/components/home/chrome/sidebarPreferenceContext');
const { CanonicalLink } = await import('@/components/app/CanonicalLink');
const { default: LocaleLayout, generateStaticParams } = await import('../layout.js');

/** The locales the layout is rendered for here: the default, a region, and a region whose format tag differs. */
const SAMPLE_LOCALES = ['en-US', 'en-GB', 'en-BR', 'en-001'];

/** A marker child, so "the layout still renders what it was handed" is assertable by identity. */
const CHILD_TEXT = 'route-content-marker';

/** Render the layout for `locale` and return its root element. */
async function renderLayout(locale: string): Promise<ReactElement> {
    return LocaleLayout({
        children: <span>{CHILD_TEXT}</span>,
        params: Promise.resolve({ locale }),
    });
}

/** EVERY element of the given component type in `node`'s tree, depth-first through `children`. Pure. */
function collectElementsByType(node: ReactNode, type: unknown): readonly ReactElement[] {
    if (Array.isArray(node)) {
        return node.flatMap((child) => collectElementsByType(child as ReactNode, type));
    }

    if (!isValidElement(node)) {
        return [];
    }

    const descendants = collectElementsByType((node.props as { children?: ReactNode }).children, type);

    return node.type === type ? [node, ...descendants] : descendants;
}

/**
 * The chain of element types from `node` down to the FIRST element of `type`, inclusive. Empty when the
 * type is absent. Pure — used to assert nesting order without mounting anything.
 */
function pathToType(node: ReactNode, type: unknown): readonly unknown[] {
    if (Array.isArray(node)) {
        for (const child of node) {
            const path = pathToType(child as ReactNode, type);

            if (path.length > 0) {
                return path;
            }
        }

        return [];
    }

    if (!isValidElement(node)) {
        return [];
    }

    if (node.type === type) {
        return [node.type];
    }

    const rest = pathToType((node.props as { children?: ReactNode }).children, type);

    return rest.length > 0 ? [node.type, ...rest] : [];
}

describe('the locale root layout mounts Vercel Web Analytics', () => {
    it('renders the REDACTING analytics wrapper, never the raw vendor leaf', async () => {
        // The raw leaf reports the full URL, query string included. Only the wrapper binds `beforeSend`.
        const element = await renderLayout('en-US');

        expect(collectElementsByType(element, RedactedAnalytics)).toHaveLength(1);
        expect(collectElementsByType(element, Analytics)).toHaveLength(0);
    });

    it('renders it exactly once per document, inside <body>', async () => {
        // Two instances double-count every page view; one outside `<body>` never reaches the document.
        const element = await renderLayout('en-US');
        const path = pathToType(element, RedactedAnalytics);

        expect(path).toContain('body');
        expect(path.filter((type) => type === RedactedAnalytics)).toHaveLength(1);
        expect(collectElementsByType(element, RedactedAnalytics)).toHaveLength(1);
    });

    it('mounts it for EVERY supported locale, not just the default', async () => {
        // The layout is per-locale, and `generateStaticParams` renders one tree per locale — a guard placed
        // behind a locale check would silently leave other locales untracked (or, worse, leave one locale on
        // the unredacted leaf).
        for (const locale of SAMPLE_LOCALES) {
            const element = await renderLayout(locale);

            expect(
                collectElementsByType(element, RedactedAnalytics),
                `locale ${locale} mounts no redacted Analytics`,
            ).toHaveLength(1);
            expect(collectElementsByType(element, Analytics), `locale ${locale} mounts the RAW leaf`).toHaveLength(0);
        }
    });

    it('prerenders the default route locale only; every other region renders on demand (redteam003 N2)', () => {
        expect(generateStaticParams()).toEqual([{ locale: 'en-US' }]);
    });
});

describe('the locale root layout preserves its provider composition', () => {
    it('keeps the provider chain Clerk → document → Locale → Recipe intact', async () => {
        // `RecipeProviders` calls `useAuth`, so it MUST stay inside `ClerkProvider`; `LocaleProvider` feeds
        // `useMessages` beneath both. Adding a document-level leaf must not reshuffle any of that.
        const element = await renderLayout('en-US');

        expect(pathToType(element, RecipeProviders)).toEqual([
            ClerkProvider,
            'html',
            'body',
            LocaleProvider,
            SidebarPreferenceProvider,
            RecipeProviders,
        ]);
    });

    it('hands the sidebar the collapse preference read from its cookie, expanded by default', async () => {
        cookieJar.sidebar = 'collapsed';
        const [collapsed] = collectElementsByType(await renderLayout('en-US'), SidebarPreferenceProvider);
        cookieJar.sidebar = undefined;
        const [fallback] = collectElementsByType(await renderLayout('en-US'), SidebarPreferenceProvider);

        expect((collapsed?.props as { collapsed?: boolean } | undefined)?.collapsed).toBe(true);
        expect((fallback?.props as { collapsed?: boolean } | undefined)?.collapsed).toBe(false);
    });

    it('hangs the analytics leaf off <body> directly, NOT inside the provider tree', async () => {
        // Analytics consumes no app context — only Next's router hooks — so it stays a body-level sibling of
        // the provider chain (Vercel's documented placement). Nesting it under a provider would couple a
        // document-level side effect to state it does not use, and would make it route content.
        const element = await renderLayout('en-US');

        expect(pathToType(element, RedactedAnalytics)).toEqual([ClerkProvider, 'html', 'body', RedactedAnalytics]);
    });

    it('still renders the route content it was handed, beside the analytics leaf', async () => {
        const element = await renderLayout('en-US');
        const [recipeProviders] = collectElementsByType(element, RecipeProviders);

        expect(recipeProviders).toBeDefined();
        assert(recipeProviders !== undefined);

        const children = (recipeProviders.props as { children?: ReactNode }).children;

        expect(collectElementsByType(children, 'span')).toHaveLength(1);
        expect(collectElementsByType(children, RedactedAnalytics)).toHaveLength(0);
    });

    it('rejects an unsupported locale before rendering anything', async () => {
        await expect(renderLayout('zz')).rejects.toThrow('NEXT_NOT_FOUND');
    });
});

describe('the locale root layout carries the address into the document (T006c)', () => {
    /** The props of the one element of `type` in the rendered tree. */
    async function propsOf(locale: string, type: unknown): Promise<Record<string, unknown>> {
        const element = collectElementsByType(await renderLayout(locale), type).at(0);

        assert(element !== undefined);

        return element.props as Record<string, unknown>;
    }

    it.each(SAMPLE_LOCALES)('sets <html lang> to the address locale %s', async (locale) => {
        expect(await propsOf(locale, 'html')).toMatchObject({ lang: locale });
    });

    it('builds the sign-in, sign-up, sign-out and fallback addresses from the route locale, never a literal en-US', async () => {
        expect(await propsOf('en-GB', ClerkProvider)).toMatchObject({
            signInUrl: '/en-GB/sign-in',
            signUpUrl: '/en-GB/sign-up',
            signInFallbackRedirectUrl: '/en-GB',
            signUpFallbackRedirectUrl: '/en-GB',
            afterSignOutUrl: '/en-GB',
        });
    });

    it('mounts exactly one canonical link, inside the provider chain', async () => {
        const element = await renderLayout('en-BR');

        expect(collectElementsByType(element, CanonicalLink)).toHaveLength(1);
        expect(pathToType(element, CanonicalLink)).toContain(LocaleProvider);
    });
});
