# 0107: A locale is the catalog language plus the person's region

- **Status:** Accepted
- **Date:** 2026-12-08
- **Amends:** 003A D12, FR-015, FR-015a and FR-015b (`specs/003A-signed-out-reading`), and 021-FR-010's one canonical address
  (one canonical address per format tag, decision 5). Before any page is indexable, 021 decides hreflang and
  which format addresses are indexed. The route locale `en-US`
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
   One provider builds one context value, `{ route, format }`, from the route locale, so the two cannot disagree.
   Text resolves from `route` through `resolveMessages`, whose one fallback serves `en`, so the pseudo locale `en-XA`
   keeps its accents. Formats (date, time, number, plural, relative time, list) come from `Intl` with `format`, which
   `useLocale()` returns. Every address is built from `route` (`useRouteLocale()`). A person whose language is not shipped keeps English text
   and their own region. So a French phone is `en-FR` ("8 Dec 2026", "1 234,5"). It never shows French month names
   inside English sentences.
2. **Where the region comes from.** On the web, the address's first segment. A request with no locale, or an old
   `/en/` path, gets one `307` to `en-<region>` negotiated from `Accept-Language`. The rule takes the tags in q-order
   and uses the first whose region is a route region or one of the five below, never `maximize()`. A region that is
   neither (`es-419`) counts as no region. The render reads only the address, so the
   page never depends on `Accept-Language` and has no `Vary` header. On the web, the format tag is always derived
   from the address's locale at render time (decision 4). The `307` is sent with `Cache-Control: private, no-store` and
   `Vercel-CDN-Cache-Control: no-store`, so no cache serves one person's region to another. On the phone, the region
   is the device's region (`expo-localization`). A request or a phone with no readable region falls back to
   `en-US`. Five regions that phones offer but ISO has not assigned (`IC`, `EA`, `AC`, `TA`, `DG`) are not
   addresses. A person in one of them gets `en-001`.
3. **Any assigned region is an address.** Every assigned ISO 3166-1 alpha-2 region is a valid `/en-<region>/`
   address, and so is `XK` (Kosovo), which phones report. The list is the `codes.json` file of `i18n-iso-countries`,
   generated into recipe-core and committed. It is add-only, because an address is a one-way door, and a sorted-list
   test pins it. It is never a runtime check: `Intl.DisplayNames` also names private-use, grouping and withdrawn codes
   (`ZZ`, `EU`, `SU`), and each ICU build differs. The first segment is folded for case and then read by its shape, so no address is redirected twice:
    - A route locale (`isRouteLocale`) passes: `/en-XK/` and `/en-001/`. In the wrong case it redirects to its
      canonical case (`/en-gb/` goes to `/en-GB/` whatever `Accept-Language` says).
    - `en`, or `en-` plus two letters, that is not a route locale (`/en/`, `/en-ZZ/`, `/en-UK/`) is an old locale
      segment. The negotiated locale replaces it: `/en-ZZ/recipes` goes to `/en-US/recipes`.
    - Any other first segment (`/recipes/`, `/en-150/`) is part of the path. The negotiated locale is put in front of
      it: `/en-150/recipes` goes to `/en-US/en-150/recipes`.
4. **The format tag is resolved once, from data.** A region with its own English data in CLDR formats as
   `en-<region>`. A region without it formats as `en-001` (international English, "8 Dec 2026, 3:04 pm"), never the
   US form. The map is derived from the Unicode CLDR package (`cldr-core`). So the server, the browser and the phone
   agree on the tag. They do not always agree on the characters, because each one ships its own ICU. So a date
   formatted in a web client component is either formatted on the server and passed as text, or rendered after
   mount. If the running engine resolves a tag to bare `en`, the formatter uses `en-001`, never the US form.
   The pseudo locale `en-XA` formats as `en-US`, so a pseudo build keeps the default formats.
   Formatters receive the resolved format tag, never the raw address tag.
5. **Duplicate pages.** `/en-BR/...` and `/en-001/...` print the same page. Each address is served with a `200`, its
   own `<html lang>`, and a `rel=canonical` to the address of the format tag it used. The canonical link guides
   search engines only. It never redirects, so every region's address stays valid. A share link built from the canonical address (021) therefore names the format tag's address. hreflang belongs to 021.
6. **What stays.** One list of catalog languages in recipe-core, `CATALOG_LANGUAGES = ['en']`, beside the
   route-locale Specification and the format Factory, because recipe-service reads them too. `DEFAULT_LOCALE = 'en'` as the catalog key.
   `DEFAULT_ROUTE_LOCALE = 'en-US'`. The public-confirmation record keeps the catalog locale `en` (`servedLocaleOf`).
   The guard against `/en/` path literals.
7. **Typed numbers.** A structured number field shows and reads numbers in the format locale's own form through one
   parser. A mark followed by one or two final digits is always the decimal, so no edit is silently multiplied. A
   cook's free-text ingredient line is outside this rule.
8. **Money.** None is shown today. When a price is shown, it carries its own ISO 4217 currency, and the locale only
   formats it. A region never changes the currency of a price.

## Alternatives rejected

- **Two independent context values, a text locale and a format locale.** Every `useLocale` read changes,
  and the two values can disagree. Decision 1's single value with two fields, built by one provider from one input,
  cannot disagree.
- **Keep `en-US` and add a format override.** The address still says `en-US` for a UK reader, which contradicts
  "the locale in the url determines".
- **Only regions with English CLDR data get an address.** This was the squad's proposal, and the owner overruled it
  with "Any region".
- **Format a region with no English data in the US form.** po chose `en-001`, because the day-first form is closer to
  most of those regions.

## Consequences

- The CDN holds at most one entry per route locale and per kept query string for each public page. The number is bounded, so a request
  cannot grow it. The cost is priced and accepted before 003A is switched on. Only `en-US` is built ahead of time.
  Every other route locale renders on demand.
- The phone loads the regional English data for the list and relative-time polyfills. The size and the cold-start
  cost are measured before the build, with limits of 1 MB and 5% or 50 ms.
- Node tests prove the resolution and the formats. Only a device run proves Hermes' native date and number output,
  which the Maestro door's locale option provides.
- Times are still shown in UTC on version history. That is tracked as its own issue.
