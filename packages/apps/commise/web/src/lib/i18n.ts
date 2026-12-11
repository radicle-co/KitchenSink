// Web locale helpers built on the shared `@commise/i18n` core. The app serves the locale in the URL path
// (`/{locale}/…`, Next.js App Router i18n): middleware negotiates + redirects locale-less requests, and
// the `[locale]` segment carries it through the tree. These helpers are pure so the middleware logic is
// unit-testable without a request.
import { isRouteLocale, negotiateRouteLocale, type RouteLocale } from '@kitchensink/recipe-core/locales/route-locales';
import { localesFromAcceptLanguage, type Locale } from '@commise/i18n';

export { DEFAULT_LOCALE, DEFAULT_ROUTE_LOCALE } from '@commise/i18n';
export type { Locale } from '@commise/i18n';

/**
 * ⛔ BUILD-GATED: `next.config.ts` inlines `COMMISE_PSEUDO_LOCALE` (server, edge middleware and browser alike), so a
 * build made without it cannot route `/en-XA` whatever its runtime environment says.
 */
const PSEUDO_BUILD = process.env['COMMISE_PSEUDO_LOCALE'] === '1';

/**
 * Whether `value` is a locale this build routes: `en-` plus an assigned region, `en-001`, or `en-XA` in a pseudo build
 * (ADR-0107). There is no list of them to hold: about 250 regions are the Specification in recipe-core. Pure.
 */
export function isRoutableLocale(value: string): value is RouteLocale {
    return isRouteLocale(value, { pseudo: PSEUDO_BUILD });
}

/** The leading path segment when it is a locale this build routes, else `null`. Pure. */
export function localeFromPathname(pathname: string): Locale | null {
    const segment = pathname.split('/')[1] ?? '';

    return isRoutableLocale(segment) ? segment : null;
}

/** Prefix a locale-less pathname with `locale` (root `/` → `/{locale}`). Pure. */
export function withLocalePath(pathname: string, locale: Locale): string {
    return pathname === '/' ? `/${locale}` : `/${locale}${pathname}`;
}

/**
 * Negotiate the route locale from an `Accept-Language` header: the first tag, in q-order, whose region is a route
 * region (R2-KTD5), else the route default. Never `en-XA`: a real browser is not pseudo English. Pure.
 */
export function negotiateLocale(acceptLanguage: string | null | undefined): Locale {
    return negotiateRouteLocale(localesFromAcceptLanguage(acceptLanguage));
}

const ENGLISH_LOCALE_SEGMENT = /^en(?:-[a-z]{2})?$/i;

/**
 * The path a request is redirected to so it starts with a route locale this build serves, or `null` when it already
 * does. Three cases, one `307` each:
 *  - a segment that is a route locale in the wrong case (`en-gb`, `EN-001`) takes its own case, whatever was
 *    negotiated, because the person already named the region;
 *  - any other old English segment (`en`, `en-UK`, `en-zz`, `EN`) is REPLACED by `locale`;
 *  - any other path has `locale` put in front, so `/recipes` and `/en-150/x` are never read as a locale.
 * Pure.
 *
 * @param pathname - The request path, without the build's basePath.
 * @param locale - The negotiated locale to start the address with.
 * @returns The redirect path, or `null` when the path already starts with a routable locale.
 */
export function localeRedirectPath(pathname: string, locale: Locale): string | null {
    if (localeFromPathname(pathname) !== null) {
        return null;
    }

    const [, first = '', ...rest] = pathname.split('/');
    const restPath = `/${rest.join('/')}`;
    const ownCase = canonicalCase(first);

    if (isRoutableLocale(ownCase)) {
        return withLocalePath(restPath, ownCase);
    }

    return withLocalePath(ENGLISH_LOCALE_SEGMENT.test(first) ? restPath : pathname, locale);
}

/**
 * `en-gb` as `en-GB`: the language lower case, the region upper case. Only a one-part or two-part segment is folded, so
 * `en-gb-x` is left as it is and never reads as a route locale. Pure.
 */
function canonicalCase(segment: string): string {
    const parts = segment.split('-');

    if (parts.length > 2) {
        return segment;
    }

    const [language = '', region] = parts;

    return region === undefined ? language.toLowerCase() : `${language.toLowerCase()}-${region.toUpperCase()}`;
}
