/**
 * @module @kitchensink/recipe-core/locales/route-locales: what a locale is. A locale is the catalog language `en`
 * plus the person's region (ADR-0107): the address starts with the route locale (`en-GB`), text resolves from the
 * catalog language, and dates and numbers format with the format tag of {@link formatTagFor}.
 *
 * @pattern Specification: {@link isRouteLocale} says which tags may start an address.
 * @pattern Factory: {@link formatTagFor} makes the tag every formatter takes from a route locale.
 * @pattern Policy: {@link negotiateRouteLocale} picks the route locale for a person's language list. It becomes the
 * only rule once the web and phone callers move to it; until then `matchLocale` still answers `en-US` for them.
 */
import { ENGLISH_FORMAT_REGIONS, ROUTE_REGIONS } from './routeRegions.generated.js';

/** The languages the message catalog holds. A text lookup uses this key, never the region. */
export const CATALOG_LANGUAGES = ['en'] as const;

/** The route locale an address takes when nothing names a region, and when nothing readable is left. */
export const DEFAULT_ROUTE_LOCALE = 'en-US';

/** A route locale: `en-` plus a region or `001`. A type for readers, not a check; {@link isRouteLocale} checks. */
export type RouteLocale = `en-${string}`;

/**
 * A tag a date or number formatter takes: what {@link formatTagFor} answers. It has the same shape as
 * {@link RouteLocale}, so the compiler cannot tell them apart: the path-builder guard (T006b), not the type, keeps a
 * format tag out of an address.
 */
export type FormatTag = `en-${string}`;

/** The pseudo-locale of a pseudo build: accented text, US formats. */
export const PSEUDO_ROUTE_LOCALE = 'en-XA';

/** The world region: English formats with no country in them. The format tag of any region CLDR lacks. */
const WORLD_ENGLISH = 'en-001';

/**
 * Regions a phone offers but ISO 3166-1 has not assigned. They are never addresses: a person who reports one is
 * served the world English route (`en-001`).
 */
const UNASSIGNED_PHONE_REGIONS: readonly string[] = ['IC', 'EA', 'AC', 'TA', 'DG'];

const ROUTE_REGION_SET: ReadonlySet<string> = new Set(ROUTE_REGIONS);
const ENGLISH_FORMAT_REGION_SET: ReadonlySet<string> = new Set(ENGLISH_FORMAT_REGIONS);

/**
 * Whether `tag` may start an address: `en-` plus an assigned region (or `XK`), or `en-001`, or `en-XA` in a pseudo
 * build. Exact case: `en-gb` is not a route locale. Pure.
 */
export function isRouteLocale(
    tag: string,
    options: { readonly pseudo: boolean } = { pseudo: false },
): tag is RouteLocale {
    if (tag === PSEUDO_ROUTE_LOCALE) {
        return options.pseudo;
    }

    return tag === WORLD_ENGLISH || (tag.startsWith('en-') && ROUTE_REGION_SET.has(tag.slice(3)));
}

/** The region of a language tag, or nothing when the tag is malformed or names none. Never adds a likely region. */
function regionOf(tag: string): string | undefined {
    try {
        return new Intl.Locale(tag).region;
    } catch {
        return undefined;
    }
}

/**
 * The route locale for a person's languages, in order of preference (the `Accept-Language` tags in q-order, or the
 * phone's locales): the first tag whose region is a route region gives `en-<region>`, and one of
 * the unassigned phone regions gives `en-001`. A tag with no region (`en`) or an unknown one (`419`) is skipped, and
 * `en-US` is the answer when none is left. Canonical aliases follow `Intl.Locale`, so `UK` reads as `GB` (`en-UK`
 * negotiates to `en-GB`, though `/en-UK/` is no address). Never maximizes, so a bare `zh` is not read as `zh-Hans-CN`.
 * Pure.
 */
export function negotiateRouteLocale(tags: readonly string[]): RouteLocale {
    for (const tag of tags) {
        const region = regionOf(tag);

        if (region !== undefined && ROUTE_REGION_SET.has(region)) {
            return `en-${region}`;
        }

        if (region !== undefined && UNASSIGNED_PHONE_REGIONS.includes(region)) {
            return WORLD_ENGLISH;
        }
    }

    return DEFAULT_ROUTE_LOCALE;
}

/** What the running engine resolves a format tag to. Hermes and Node hold different CLDR data. */
function resolvedByEngine(tag: string): string {
    return new Intl.DateTimeFormat(tag).resolvedOptions().locale;
}

/**
 * The format tag the generated map gives a route locale, with no look at the running engine: `en-<region>` when CLDR
 * holds English formats for the region, else `en-001`; `en-XA` and `en-US` give `en-US`. The same answer on every
 * engine, so it decides routing and the canonical link (R2-KTD12). Pure.
 */
export function formatTagFromMap(route: RouteLocale): FormatTag {
    const region = route.slice(3);

    if (route === PSEUDO_ROUTE_LOCALE || region === 'US') {
        return DEFAULT_ROUTE_LOCALE;
    }

    return ENGLISH_FORMAT_REGION_SET.has(region) ? `en-${region}` : WORLD_ENGLISH;
}

/**
 * The tag every date and number formatter takes for a route locale: `en-<region>` when CLDR holds English formats for
 * the region, else `en-001`; `en-XA` formats as `en-US`. If the running engine lacks the tag and resolves it to bare
 * `en`, the answer is `en-001`, never the US form (`en-US` itself is bare `en`'s data, so it stays). Pure given the
 * engine, which a test replaces.
 *
 * Builds an `Intl.DateTimeFormat` on each call, so a caller resolves it once per route locale (ADR-0107 section 4:
 * resolved once, by the provider) and never once per row.
 */
export function formatTagFor(
    route: RouteLocale,
    engineResolves: (tag: string) => string = resolvedByEngine,
): FormatTag {
    const tag = formatTagFromMap(route);

    return tag !== DEFAULT_ROUTE_LOCALE && engineResolves(tag) === 'en' ? WORLD_ENGLISH : tag;
}

/**
 * Every tag {@link formatTagFor} can answer except `en-US` (which is bare `en`'s data): `en-001` and each region with
 * English formats. A phone loads its polyfill data for exactly this list (R2-KTD9), so no format tag lacks it. Pure data.
 */
export const FORMAT_TAGS: readonly FormatTag[] = [
    WORLD_ENGLISH,
    ...ENGLISH_FORMAT_REGIONS.filter((region) => region !== 'US').map((region): FormatTag => `en-${region}`),
];
