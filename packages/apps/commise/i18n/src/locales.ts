/**
 * Supported locales for the Commise apps (web + mobile). US English is the only SHIPPED locale today; the whole
 * localization machinery (matcher, dictionaries, providers) is locale-count-agnostic, so adding a locale is exactly:
 * add its dictionary entries and list its tag in recipe-core's shipped list. Tags are BCP-47 language tags.
 */
import { DEFAULT_ROUTE_LOCALE, SHIPPED_LOCALES } from '@kitchensink/recipe-core/locales/shipped-locales';

/** A BCP-47 language tag the apps may resolve to. A string so the machinery stays N-locale-ready. */
export type Locale = string;

/**
 * The catalog key every shared dictionary MUST provide, and the fallback its lookup serves for a route locale such as
 * `en-US`. It is NOT a route: an address starts with {@link DEFAULT_ROUTE_LOCALE}. Typed as the literal
 * `'en'` (not widened to `Locale`) so `LocalizedMessages`'s required `en` key resolves to `T`, not
 * `T | undefined`, when indexed by it.
 */
export const DEFAULT_LOCALE = 'en';

/** Locales the running apps actually ship, in preference order (used for tie-breaks): recipe-core's own list. */
export const SUPPORTED_LOCALES: readonly Locale[] = SHIPPED_LOCALES;

/** The locale an address takes when it names no shipped locale: recipe-core's own value. */
export { DEFAULT_ROUTE_LOCALE };

/** Whether `value` is one of the shipped {@link SUPPORTED_LOCALES}. Pure. */
export function isSupportedLocale(value: string): boolean {
    return SUPPORTED_LOCALES.includes(value);
}

/**
 * The pseudo-locale (`en-XA`, the CLDR private-use tag for pseudo-English): English, accented and grown by 35%, so a
 * layout that only fits English shows it (`./pseudo.ts`). It is deliberately NOT in {@link SUPPORTED_LOCALES} — that
 * list is mobile's too. The web app routes it only in a build made with `COMMISE_PSEUDO_LOCALE=1`.
 */
export const PSEUDO_LOCALE: Locale = 'en-XA';
