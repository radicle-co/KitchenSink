import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';

import { localeFromPathname, localeRedirectPath, negotiateLocale } from '@/lib/i18n';
import { publicRecipeTrial } from '@/lib/publicRecipeTrial';
import { notARecipeRewrite } from '@/lib/recipeRouteId';

// ⚠️ DELIBERATE — this middleware negotiates + redirects the LOCALE (Next.js App Router i18n: `/{locale}/…`), and
// rewrites a recipe path whose id is not a recipe id to the 404 — routing, never authorization. Route PROTECTION is done at the RESOURCE — each protected page reads `auth()` and
// redirects unauthenticated users to `/{locale}/sign-in`. It is deliberately NOT done here via
// `createRouteMatcher` + `auth.protect()`: Clerk deprecated that middleware-gate pattern after a
// middleware route-matching BYPASS advisory (GHSA-vqx2-fgx2-5wq9, 2026-04), so a middleware-only gate
// would be both deprecated and unsafe. `clerkMiddleware` still WRAPS this so server components' `auth()`
// has its context; the callback just does the locale redirect.
//
// Next STRIPS the build-time basePath from `nextUrl.pathname` before middleware runs, so the locale check
// operates on the un-prefixed path (works in both subdomain and legacy path-routed serving). See
// docs/architecture/decisions/0001-sandbox-front-end-addressing.md.
const appMiddleware = clerkMiddleware((_auth, req) => {
    const { pathname } = req.nextUrl;

    // API/tRPC are not locale-namespaced — never locale-redirect them (would 404 the route handler).
    if (pathname.startsWith('/api') || pathname.startsWith('/trpc')) {
        return NextResponse.next();
    }

    // `/_vercel/*` is the PLATFORM's namespace, not an app route: Vercel Web Analytics loads
    // `/_vercel/insights/script.js` from it and posts its beacons to `/_vercel/insights/{view,event}`.
    // Locale-redirecting those sends the browser to a path that does not exist, so the script 404s,
    // `inject()` never arms, and the analytics dashboard stays permanently empty — indistinguishable
    // from "nobody visited". `config.matcher` already excludes the prefix; this is the second gate,
    // because the matcher is a build-time manifest string that fails OPEN if it is ever mistyped.
    // The slash is part of the namespace: `/_vercel-cake` and a bare `/_vercel` are app paths, and this
    // gate must agree with the matcher's `_vercel/` about that or it silently un-localizes them.
    if (pathname.startsWith('/_vercel/')) {
        return NextResponse.next();
    }

    const redirectPath =
        localeFromPathname(pathname) === null
            ? localeRedirectPath(pathname, negotiateLocale(req.headers.get('accept-language')))
            : null;

    if (redirectPath !== null) {
        const url = req.nextUrl.clone();
        url.pathname = redirectPath;

        const response = NextResponse.redirect(url, 307);

        // The target depends on Accept-Language, so no shared cache may hand one browser another's region (R2-KTD6).
        // `Vercel-CDN-Cache-Control` is the CDN's own header, which `Cache-Control` alone does not stop there.
        response.headers.set('Cache-Control', 'private, no-store');
        response.headers.set('Vercel-CDN-Cache-Control', 'no-store');

        return response;
    }

    // Already locale-prefixed → pass through, unless it is a recipe route whose id is not a recipe id. That one is
    // rewritten to a path no route matches, so the global not-found answers 404 — the page's own `notFound()` streams
    // under `[locale]/loading.tsx` and would answer 200 (see `lib/recipeRouteId.ts`).
    const notARecipe = notARecipeRewrite(pathname);

    if (notARecipe === undefined) {
        return NextResponse.next();
    }

    const url = req.nextUrl.clone();
    url.pathname = notARecipe;

    return NextResponse.rewrite(url);
});

export default function middleware(req: NextRequest, event: NextFetchEvent) {
    return publicRecipeTrial(req) ?? appMiddleware(req, event);
}

export const config = {
    // Root-anchored. Next.js compiles `config.matcher` into the middleware manifest and AUTO-PREPENDS the
    // build-time `basePath`, so under a legacy path-routed preview (basePath=/pr-{N}) these patterns match
    // `/pr-{N}/…` automatically; under subdomain serving the basePath is empty. Excludes Next internals,
    // static assets, the Sentry tunnel, and Vercel's own `/_vercel/*` namespace so none of them are ever
    // locale-redirected. `_vercel/` is load-bearing, not tidiness: Vercel Web Analytics both loads its
    // script and posts its beacons under that prefix, and a locale redirect silently zeroes the dashboard.
    // The exclusions are anchored PREFIXES — an app path that merely contains the word (a recipe slugged
    // `_vercel-cake`) still matches and is still locale-redirected, which `tests/middleware.test.ts` pins.
    // Static files are excluded by EXTENSION, Clerk's documented matcher clause: Next serves `public/` at the root
    // (`/images/…`), never under `/public/`, so a prefix cannot name them and a locale redirect broke every image.
    matcher: [
        '/',
        '/recipe/:path*',
        '/:locale/recipe/:path*',
        '/((?!_next/static|_next/image|_vercel/|sitemap.xml|robots.txt|sentry-tunnel|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest|wav)).*)',
        '/(api|trpc)(.*)',
    ],
};
