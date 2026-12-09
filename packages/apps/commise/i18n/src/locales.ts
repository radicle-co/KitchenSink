/**
 * Locales for the Commise apps (web + mobile). A locale is the catalog language `en` plus the person's region
 * (ADR-0107): the lists, the negotiation rule and the format tag live in recipe-core, and are re-exported here with no
 * second copy. Tags are BCP-47 language tags.
 */
import {
    CATALOG_LANGUAGES,
    DEFAULT_ROUTE_LOCALE,
    PSEUDO_ROUTE_LOCALE,
} from '@kitchensink/recipe-core/locales/route-locales';

/** A BCP-47 language tag the apps may resolve to. A string so the machinery stays N-locale-ready. */
export type Locale = string;

/**
 * The catalog key every shared dictionary MUST provide, and the fallback its lookup serves for a route locale such as
 * `en-US`. It is NOT a route: an address starts with {@link DEFAULT_ROUTE_LOCALE}. Typed as the literal
 * `'en'` (not widened to `Locale`) so `LocalizedMessages`'s required `en` key resolves to `T`, not
 * `T | undefined`, when indexed by it.
 */
export const DEFAULT_LOCALE = 'en';

export { CATALOG_LANGUAGES, DEFAULT_ROUTE_LOCALE };

/**
 * The pseudo-locale (`en-XA`, the CLDR private-use tag for pseudo-English): English, accented and grown by 35%, so a
 * layout that only fits English shows it (`./pseudo.ts`). It is deliberately NOT a route locale outside a pseudo
 * build. The web app routes it only in a build made with `COMMISE_PSEUDO_LOCALE=1`.
 */
export const PSEUDO_LOCALE: Locale = PSEUDO_ROUTE_LOCALE;
