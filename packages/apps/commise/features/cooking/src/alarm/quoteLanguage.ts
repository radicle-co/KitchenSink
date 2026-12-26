/**
 * @module quoteLanguage — the language the alarm may quote a cook's step line in: the language of the words around the
 * quote, so the quote and its frame are never in two languages.
 *
 * @pattern Parser — narrows the served copy's tag to a `CatalogLanguage` with no cast, over the `servedLocaleOf`
 * fallback Policy of `@commise/i18n`
 */
import { CATALOG_LANGUAGES, servedLocaleOf } from '@commise/i18n';
import type { Locale, LocalizedMessages } from '@commise/i18n';
import type { CatalogLanguage } from '@kitchensink/cooking-core';

/**
 * The catalog language of the copy served for a locale.
 *
 * The tag is split at its first "-" and lowercased. `Intl.Locale` is not used: Hermes support is not proven, and the
 * alarm must never throw when it rings.
 *
 * @param messages - The catalog the alarm's own copy is read from.
 * @param locale - The text locale the copy was asked for in.
 * @returns The language, or `undefined` when the served copy is in no catalog language. Pure.
 */
export function quoteLanguageOf<T>(messages: LocalizedMessages<T>, locale: Locale): CatalogLanguage | undefined {
    const [subtag] = servedLocaleOf(messages, locale).toLowerCase().split('-');

    return CATALOG_LANGUAGES.find((language) => language === subtag);
}
