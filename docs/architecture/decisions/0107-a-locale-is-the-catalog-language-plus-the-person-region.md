# 0107: A locale is the catalog language plus the person's region

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** 003A D12, FR-015, FR-015a and FR-015b (`specs/003A-signed-out-reading`). The route locale `en-US`
  stays the default address. It is no longer the only one, and the region is no longer dropped.
- **Drivers:** the owner's rulings of 2026-12-08: "Just show localized dates; dates, currency, etc should already be
  properly localized just as our text content", "The locale in the url (or the browser region) determines what
  language and region to support. On phones it's the phone data that should determine language and region", and, on
  which regions get an address, "Any region".

## Context

The app passes one locale value to its whole tree. That value picks the message catalog and is also passed to every
`Intl` formatter. Before this decision, the matcher mapped every device and browser to the one shipped locale. So an
English (UK) phone printed "Dec 8, 2026" and a 12-hour clock. The catalog lookup already falls back to `en` for a tag
with no set of its own. So the text and the formats were split everywhere except in the matcher, which dropped the
region.

## Decisions

1. **One tag, two readings.** The locale is `en-<region>`: the one shipped catalog language plus the person's region.
   Text comes from `resolveMessages`, whose one fallback serves `en`. Formats (date, time, number, plural, relative
   time, list) come from `Intl` with a resolved format tag. A person whose language is not shipped keeps English text
   and their own region. So a French phone is `en-FR` ("8 Dec 2026", "1 234,5"). It never shows French month names
   inside English sentences.
2. **Where the region comes from.** On the web, the address's first segment. A request with no locale, or an old
   `/en/` path, gets one `307` to `en-<region>` negotiated from `Accept-Language`. The render reads only the address,
   so the page never depends on `Accept-Language` and has no `Vary` header. The `307` is sent with
   `Cache-Control: private, no-store`, so no cache serves one person's region to another. On the phone, the region is
   the device's region (`expo-localization`). A request or a phone with no readable region falls back to `en-US`.
3. **Any assigned region is an address.** Every assigned ISO 3166-1 alpha-2 region is a valid `/en-<region>/`
   address. The list is static library data, never a runtime check: `Intl.DisplayNames` also names private-use,
   grouping and withdrawn codes (`ZZ`, `EU`, `SU`), and each ICU build differs. A first segment that is not an
   assigned region is not a locale. A lower-case segment (`/en-gb/`) redirects to its canonical case.
4. **The format tag is resolved once, from data.** A region with its own English data in CLDR formats as
   `en-<region>`. A region without it formats as `en-001` (international English, "8 Dec 2026, 3:04 pm"), never the
   US form. The map is derived from the Unicode CLDR package (`cldr-core`). So the server, the browser and the phone
   agree, whatever ICU each one ships. Formatters receive the resolved format tag, never the raw address tag.
5. **Duplicate pages.** `/en-BR/...` and `/en-001/...` print the same page. Each address is served with a `200`, its
   own `<html lang>`, and a `rel=canonical` to the address of the format tag it used. The canonical link guides
   search engines only. It never redirects, so every region's address stays valid. hreflang belongs to 021.
6. **What stays.** One list of shipped catalog languages in recipe-core. `DEFAULT_LOCALE = 'en'` as the catalog key.
   `DEFAULT_ROUTE_LOCALE = 'en-US'`. The public-confirmation record keeps the catalog locale `en` (`servedLocaleOf`).
   The guard against `/en/` path literals.
7. **Money.** None is shown today. When a price is shown, it carries its own ISO 4217 currency, and the locale only
   formats it. A region never changes the currency of a price.

## Alternatives rejected

- **Two context values, a text locale and a format locale.** About 200 `useLocale` reads change, and the two
  values can disagree.
- **Keep `en-US` and add a format override.** The address still says `en-US` for a UK reader, which contradicts
  "the locale in the url determines".
- **Only regions with English CLDR data get an address.** This was the squad's proposal, and the owner overruled it
  with "Any region".
- **Format a region with no English data in the US form.** po chose `en-001`, because the day-first form is closer to
  most of those regions.

## Consequences

- The CDN holds at most one entry per assigned region for each public page. The number is bounded, so a request
  cannot grow it.
- The phone loads the regional English data for the list and relative-time polyfills. The size and the cold-start
  cost are measured before the build, with limits of 1 MB and 5% or 50 ms.
- Node tests prove the resolution and the formats. Only a device run proves Hermes' native date and number output,
  which the Maestro door's locale option provides.
- Times are still shown in UTC on version history. That is tracked as its own issue.
