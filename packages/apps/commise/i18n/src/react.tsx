'use client';

/**
 * React binding for `@commise/i18n` — a locale context + hooks shared by web (client components) and
 * mobile. Next.js SERVER components must not use this (context is client-only); they resolve dictionaries
 * directly via `getDictionary(locale)` + `resolveMessages`. The `'use
 * client'` directive marks this a client module for Next; React Native ignores it.
 */

import { formatTagFor, isRouteLocale, type RouteLocale } from '@kitchensink/recipe-core/locales/route-locales';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { resolveMessages, type LocalizedMessages } from './dictionary.js';
import { DEFAULT_LOCALE, PSEUDO_LOCALE, type Locale } from './locales.js';

/** What the provider carries (R2-KTD4): the route tag names the address and picks the text, the format tag picks dates and numbers. */
interface LocaleTags {
    readonly route: Locale;
    readonly format: Locale;
}

const LocaleContext = createContext<LocaleTags>({ route: DEFAULT_LOCALE, format: DEFAULT_LOCALE });

/**
 * Provide the active locale to the subtree. Web sets it from the `[locale]` route; mobile from the device. The provider
 * derives both tags from this one input, so they cannot disagree. A tag that is no route locale (a catalog-only
 * fixture such as `es`) stands for both.
 */
export function LocaleProvider({ locale, children }: { readonly locale: Locale; readonly children: ReactNode }) {
    const tags = useMemo<LocaleTags>(
        () => ({
            route: locale,
            format: isRouteLocale(locale, { pseudo: locale === PSEUDO_LOCALE })
                ? formatTagFor(locale as RouteLocale)
                : locale,
        }),
        [locale],
    );

    return <LocaleContext.Provider value={tags}>{children}</LocaleContext.Provider>;
}

/**
 * The tag every date and number formatter takes (`formatTagFor` of the route locale). Never build an address from it:
 * `en-BR` formats as `en-001`, and `/en-001/` is not the page the person is on. Use {@link useRouteLocale}.
 */
export function useLocale(): Locale {
    return useContext(LocaleContext).format;
}

/** The route locale of the address (or {@link DEFAULT_LOCALE} with no provider): the only source for building a path and for text. */
export function useRouteLocale(): Locale {
    return useContext(LocaleContext).route;
}

/** Resolve a shared dictionary for the route locale (falling back to the default set). */
export function useMessages<T>(messages: LocalizedMessages<T>): T {
    return resolveMessages(messages, useRouteLocale());
}
