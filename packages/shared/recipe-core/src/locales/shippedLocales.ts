/**
 * @module @kitchensink/recipe-core/locales/shipped-locales: the ONE list of locales Commise ships, and the one the
 * address of every page starts with.
 *
 * @pattern Enumeration: a closed vocabulary of locale tags, typed so the compiler holds the default inside it.
 */

/** The locales the apps ship, in preference order. A new locale is added here and nowhere else. */
export const SHIPPED_LOCALES = ['en-US'] as const;

/** One locale this build ships. */
export type ShippedLocale = (typeof SHIPPED_LOCALES)[number];

/** The locale an address takes when it names no shipped locale, and the answer when a matcher finds none. */
export const DEFAULT_ROUTE_LOCALE: ShippedLocale = 'en-US';
