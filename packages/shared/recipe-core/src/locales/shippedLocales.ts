/**
 * @module @kitchensink/recipe-core/locales/shipped-locales: the ONE list of locales Commise ships, and the one the
 * address of every page starts with.
 *
 * Why it lives here and not in `@commise/i18n`: the recipe service reads it (003A U4) and must not depend on a React
 * package. `@commise/i18n` re-exports both values as `SUPPORTED_LOCALES` and `DEFAULT_ROUTE_LOCALE`, so web, mobile
 * and the service read one value each.
 *
 * @pattern Value Object: a closed set of locale tags, compared by value.
 */

/** The locales the apps ship, in preference order. A new locale is added here and nowhere else. */
export const SHIPPED_LOCALES: readonly string[] = ['en-US'];

/** The locale an address takes when it names no shipped locale, and the answer when a matcher finds none. */
export const DEFAULT_ROUTE_LOCALE = 'en-US';
