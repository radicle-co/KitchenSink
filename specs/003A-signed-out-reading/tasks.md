---
description: 'Task list for 003A Signed-out Reading of Public Recipes'
---

# Tasks: Signed-out Reading of Public Recipes (003A)

**Input**: `specs/003A-signed-out-reading/` (plan.md, spec.md, data-model.md, research.md, quickstart.md, contracts/).

**Source of truth**: plan.md's Build Order (U0 to U15. U3 is withdrawn). Each task's `{Unit}` tag names the PR it ships
in. When this file and plan.md disagree, plan.md wins, and this file is corrected.

**Ships dark**: every unit leaves the tree green and the feature dark. `contentOpen` closes before any remote call, so
no page opens until 016 and 020 ship (owner ruling 2026-11-09). Do not turn it on.

**Tests**: test-first in every tier (CLAUDE.md, TEST-FIRST IS LAW. `docs/CODING_STANDARDS.md` §7.1). In each unit, write
the failing tests, watch them fail, then write the code. Story flows (Playwright and Maestro) run once, in U14 (§7.1b).
The U6 Playwright specs T053 and T073 are not story flows. They check only what no lower tier can prove. No deployed
tier can prove an open page while the feature is dark (plan.md, Test Matrix).

**Component rules**: every component follows `docs/CODING_STANDARDS.md` §11.1 (no prop selects a behaviour, no prop
carries a component) and declares `@componentKind render` or `@componentKind orchestration`. Every user-facing string
goes through `@commise/i18n` (`publicRecipe.*` keys).

## Format: `- [ ] Tnnn {Unit} [P?] [USn?] Description with path`

- `{Unit}`: the Build Order unit, which is the PR the task ships in. A test and the code it proves ship in one PR.
- `[P]`: a different file with no open dependency.
- Write first: every test task is written and seen to fail before its unit's implementation task, wherever it is listed.
  Some test tasks are listed in a later phase under an earlier unit's tag. Examples are T053, T055, T057, T059, T060,
  T071, T072 and T073.
- `[USn]`: the spec user story. Setup and foundational tasks carry none.
- Path prefixes: `RS` = `packages/services/recipe-service`, `FS` = `packages/services/food-service`, `RC` =
  `packages/shared/recipe-core`, `WEB` = `packages/apps/commise/web`, `MOB` = `packages/apps/commise/mobile`, `FR` =
  `packages/apps/commise/features/recipes/src/public`, `IG` = `packages/infra/global`, `RG` =
  `packages/tools/repoGuards/__tests__`.

## Unit order

U12 merges first, as its own PR. U0, U15 and U1 can be built beside it, in parallel, and merge after it. U2 needs U1,
because T029 round-trips a token from U1's real signer. Then U4 (needs U12, U0, U1, U2 and U15),
then U13 (needs U4a, the public ids in T038 and T039), then U6 (needs U12 and U13). Then U7 (needs U6), U5 (needs U4) and U11 (needs U6), in
any order. U8 needs U5 and U6. U9 and U10 each need U6 and U7, because each is one PR with a native half. U14 is last
and needs every other unit.

---

## Phase 1: Setup (gates owed before build)

- [ ] T001 Ask the lead to name who closes each gate in plan.md's Owed list. The plan is signed, so the change is a delta. The gates are these:
    - the `staff-ux-engineer` SPECIFY of every FR-023 state, on phone, tablet and desktop, web and native, including the not-available and unavailable states
    - the price of the WAF, the Firewall and the rendering (`021-FR-066`)
    - the U10 tracking plan
    - the security review of the tokens, the WAF, cookies and the U13 caller secrets
    - The plan names `cfo-1`, `ts-1` and `sec-aud-1`. They are not in this squad, so the lead assigns them.
    - No UI unit (U6, U7, U9) starts before the SPECIFY is committed.
- [ ] T002 Write the owed ADR "Signed-out recipe reads" in `docs/architecture/decisions/`, from plan.md's "The ADR owed".
    - It takes the next free number at merge. #511 reserves 0101 and 0102.
    - It amends ADR-0020 and ADR-0040 and does not edit them (`adrHygiene`).
    - Run `staff-architect` on Opus on it, because it records one-way doors.
    - It lands with U4, the first unit that ships what it decides.
- [ ] T003 Check the closure plan's U3b (016) status. The column U4 reads (`author_erased`) is on main (`0104`), so U4 does not wait for U3b. U13 ships the one snapshot of `getById` itself, and reads its in-app `publicId` inside it.

---

## Phase 2: Foundational (blocks every story)

### U12: Locales: `en` plus the person's region (ADR-0107, lands first)

Amended 2026-12-08 by ADR-0107. A locale is the catalog language `en` plus the person's region. Each row asserts an
exact value. Rows that expect `/en-US/` hold for a request with no `Accept-Language`.

The rows from before this amendment (one locale list, `SHIPPED_LOCALES = ['en-US']`, in `@commise/i18n`, its matcher,
the `/en/` `307`, the moved `/en/` literals and mobile resolving `en-US`) are reworked, not rebuilt: S1 leaves the
recipe-core locale module, the lists and the negotiation rule in place, with every caller still answering `en-US`.
Each slice deploys on its own with no redirect loop and no `404`: a caller moves to the
region rule only in the slice that also changes the routing that reads its answer.

- S1 (the pre-amendment rows, reworked): T004, T005, T008. Unit and integration.
- S2, the provider and the guards: T006a, T006b, the provider part of T009 and its move of the five files that build
  paths. Unit and component.
- S3, web: T006, T006c, T009, T010a, T010 and T006d. Unit, integration, component and Playwright.
- S4, mobile: T007, T007a, T011 and T012. Unit, component and Maestro. S4 merges only after T011a (LOCALEDOOR) is on
  main and its final-head run passes the English (UK) run and the `en-DE` number flow. S1 to S3 never wait on it.

- [ ] T004 {U12} [P] Unit tests in `RC/src/locales/__tests__/`, written before T008.
    - The route regions are exactly the 250 codes of `i18n-iso-countries` `codes.json` (the 249 ISO 3166-1 assigned codes plus `XK`), pinned as a sorted list. A row fails if a regeneration drops a code the committed list holds, because an address is a one-way door.
    - `isRouteLocale` is true for `en-GB`, `en-BR`, `en-XK` and `en-001`, and for `en-XA` only in a pseudo build. It is false for `en-UK`, `en-150`, `en-gb`, and for `en-` plus each of `AC`, `CP`, `CQ`, `DG`, `EA`, `IC`, `TA`, `EU`, `QO`, `AN`, `AA`, `XA` (outside a pseudo build), `XX` and `ZZ`.
    - The negotiation rule takes tags in q-order and uses the first whose region is a route region (`en-<region>`) or one of `IC`, `EA`, `AC`, `TA`, `DG` (`en-001`), else `en-US`. It never calls `maximize()`. Rows: `en-GB` gives `en-GB`; `fr-FR` gives `en-FR`; `en, en-GB;q=0.9` gives `en-GB`; `es-419` gives `en-US`; `zh-Hant-TW` gives `en-TW`; each of the five gives `en-001`; an empty header and a malformed header give `en-US`.
    - The generated data file matches a fresh regeneration from `i18n-iso-countries` and `cldr-core` (both dev dependencies only).
- [ ] T005 {U12} [P] Unit tests for the format Factory, `formatTagFor`, in `RC/src/locales/__tests__/`.
    - `en-GB` gives `en-GB`; `en-BR` gives `en-001`; `en-XA` gives `en-US`. Checked through `resolvedOptions().locale` as well as the string.
    - For one fixed instant, `en-GB` prints "8 Dec 2026, 15:04", `en-BR` prints exactly the `en-001` output ("8 Dec 2026, 3:04 pm"), and `en-US` prints "Dec 8, 2026, 3:04 PM". `en-FR` prints "1 234,5" with U+202F spelled out as an escape.
    - Runtime fallback: with an engine stubbed to resolve the tag to bare `en`, the formatter uses `en-001`, never the US form.
    - `CATALOG_LANGUAGES` is `['en']`, `DEFAULT_ROUTE_LOCALE` is `'en-US'`, and `DEFAULT_LOCALE` stays `'en'`. `@commise/i18n` re-exports them with no second copy.
    - An integration row proves `@commise/i18n` and recipe-service read the real recipe-core exports.
- [ ] T006 {U12} [P] Unit tests in `WEB/tests/lib/i18n.test.ts` and `WEB/tests/middleware.test.ts`, and integration rows against the real `next/server` (KTD3).
    - With no `Accept-Language`: `/en/recipes?utm_source=share` answers `307` to exactly `/en-US/recipes?utm_source=share`; the query `?a=1&b=x%20y` is kept byte for byte, in its order; a path with no query gets no trailing `?`; signed out, `/en/recipes` answers one `307` to `/en-US/recipes`, which then sends the visitor to sign-in, and the sign-in return address is `/en-US/collections/abc` for a visit to `/en/collections/abc`.
    - With `Accept-Language: en-GB`, `/en/recipes` answers `307` to `/en-GB/recipes`. With `fr-FR`, to `/en-FR/recipes`. With `es-IC`, to `/en-001/recipes`. With `es-IC, fr-FR`, to `/en-001/recipes`.
    - `/en-GB/recipes`, `/en-BR/recipes`, `/en-XK/recipes` and `/en-001/recipes` pass with no redirect. `/en-gb/recipes` answers `307` to `/en-GB/recipes`, also with `Accept-Language: fr-FR`. With no `Accept-Language`, `/en-ZZ/recipes`, `/en-EU/recipes`, `/en-UK/recipes`, `/en-AA/recipes`, `/en-zz/recipes` and `/EN/recipes` each answer one `307` to `/en-US/recipes`. `/en-150/recipes` is not a locale segment, so it is locale-less: one `307` to `/en-US/en-150/recipes`, which answers `404`.
    - `/recipes` is never read as a locale. No redirect target redirects again. `en-XA` routes only in a pseudo build.
    - Every locale `307` carries `Cache-Control: private, no-store` and `Vercel-CDN-Cache-Control: no-store`.
- [ ] T006a {U12} [P] Component tests for the provider, in `packages/apps/commise/i18n/src/__tests__/`. The context value is `{ route, format }`, built from the route locale. `useLocale()` returns `format`. `useRouteLocale()` returns `route`. Text resolves from `route`: a provider at `en-XA` shows the accented pseudo text and an `en-US` date, and a provider at `en-GB` shows the plain `en` text and a UK date.
- [ ] T006b {U12} [P] Guard tests in `RG/`: no file that calls `useLocale()` builds a path (a template literal or string that starts with `/` and holds the value it returned); every `new Intl.*` and `toLocale*String` call in app source takes a value from `useLocale()` or `formatTagFor()` as its first argument; no call to `resolveMessages` or a message lookup takes the value `useLocale()` returned, because text resolves from `route` and `formatTagFor('en-XA')` is `en-US`, which would drop the pseudo accents; no `suppressHydrationWarning` sits on a formatted value. Each guard has one fixture it must flag, and asserts its scanned file count is not zero.
- [ ] T006c {U12} [P] Web component tests. `<html lang>` is the address's locale. The canonical link's exact `href` is the format locale's address, path kept and every query parameter dropped: `/en-GB/...` names itself, `/en-BR/...` names `/en-001/...`, `/en-001/...` names itself, `/en-XK/...` names `/en-001/...`. At `/en-GB/collections`, `afterSignOutUrl`, `signInFallbackRedirectUrl` and `signUpFallbackRedirectUrl` are each exactly `/en-GB`, the locale home as today (po, 2026-12-10), so a hard-coded `/en-US/` fails. `generateStaticParams` in `[locale]/layout.tsx` returns `en-US` only, and `layout.test.tsx:148` is rewritten to pin that (qse writes its test-change record first).
- [ ] T006d {U12} [P] Playwright, because no lower tier runs hydration or the CDN: in `WEB/tests/e2e/`, against the PR's preview, as U6's `publicRecipe.spec.ts` runs.
    - At `/en-GB/` in a browser whose region is US, a date formatted on the server and passed as text shows the UK form before and after hydration.
    - Two `Accept-Language` values on one URL give two `Location` values, and the `307` never shows `x-vercel-cache: HIT`.
- [ ] T007 {U12} [P] Mobile unit and component tests, in `MOB/tests/`.
    - `resolveDeviceLocale` returns `en` plus the phone's region: `en-GB` for GB, `en-FR` for a French phone, `en-XK` for XK, `en-001` for each of `IC`, `EA`, `AC`, `TA`, `DG`, and `en-US` for a null `regionCode`, an unknown region or an empty list.
    - The polyfills are forced and only the app's loaded data is present: under `en-GB`, a list prints "a, b and c" and a narrow relative time prints "3 wk ago". It fails while only `en` data loads. The loaded data list comes from the same generated file as T004. These rows prove `Intl.ListFormat` and `Intl.RelativeTimeFormat` only. Dates and numbers come from Hermes' native `Intl`, which only T012 proves.
    - Version history under a mocked English (UK) phone shows the version date as exactly "8 Dec 2026, 15:04" for the instant `2026-12-08T15:04:00Z`.
- [ ] T007a {U12} [P] Editable numbers, structured fields only. A cook's free-text ingredient line stays with the import and parse pipeline. First, an audit lists every editable number field on both platforms and its parse path. If a field feeds the parse pipeline, the build stops and the question goes to po and the lead. Then one parser, driven by the format tag with its symbols from `formatToParts`, shows and reads every field, and a guard fails on any other parse path. Expected values, each the stored number or "refused":

    | Input              | en-US   | en-DE   | en-ZA   | en-IN    |
    | ------------------ | ------- | ------- | ------- | -------- |
    | `1,5`              | 1.5     | 1.5     | 1.5     | 1.5      |
    | `1.5`              | 1.5     | 1.5     | 1.5     | 1.5      |
    | `1234.5`           | 1234.5  | 1234.5  | 1234.5  | 1234.5   |
    | `1.234,5`          | refused | 1234.5  | refused | refused  |
    | `1,234.5`          | 1234.5  | refused | refused | 1234.5   |
    | `1.234`            | 1.234   | 1234    | 1.234   | 1.234    |
    | `1,234`            | 1234    | 1.234   | 1.234   | 1234     |
    | `1\u00A0234,5`     | refused | refused | 1234.5  | refused  |
    | `1 234,5` (U+0020) | refused | refused | 1234.5  | refused  |
    | `1,23,456.5`       | refused | refused | refused | 123456.5 |
    | `1,234,567`        | 1234567 | refused | refused | refused  |
    | `1.234.567`        | refused | 1234567 | refused | refused  |
    - The rules, in this order. First, a region whose group mark is a space (U+00A0 or U+202F) also accepts a plain space (U+0020) in its place. Second, any other space is refused (U+00A0 under en-US or en-DE). Third, a value with two different marks is read only when they are the region's own group mark and then its decimal mark, and every group has the region's size (three digits, or for en-IN three digits last and two before), else it is refused. Fourth, a single dot or comma that is not the region's group mark ("." under en-ZA) is the decimal. A mark that appears more than once is read only when it is the region's group mark and every group has the region's size, else it is refused.
    - A mark followed by one or two final digits is always the decimal. A mark followed by three digits takes the region's reading, and the field shows the stored value back in the region's form when it loses focus.
    - A refused value keeps the cook's text and shows the field's existing invalid-number message.
    - Each field runs display, edit, save and display again. One component row under `en-DE` types `2.5` with the Android keyboard's "." key and asserts the stored value 2.5. One unit row stubs `formatToParts` to fall back to US marks under `en-DE` and proves that display, edit, save and display again stay consistent, because the parser and the display read one engine.

- [ ] T008 {U12} Implement T004 and T005: in `RC/src/locales/`, the generated data file and its generator script, `CATALOG_LANGUAGES`, `DEFAULT_ROUTE_LOCALE`, `isRouteLocale`, the five-region list, the negotiation rule and `formatTagFor`, behind the `./locales/route-locales` subpath. Declare recipe-core in `packages/apps/commise/i18n/package.json`, re-export from `locales.ts`, move every reader of the old `SUPPORTED_LOCALES` (every file that imports it, including `web/src/lib/i18n.ts`) to the list it means, and add the negotiation rule (`negotiator` reads the header, `Intl.Locale` reads the region). `matchLocale` keeps its answer from before this amendment (only `en-US`) until S3 moves the web caller and S4 moves the phone caller, and an S1 test pins that. S4 deletes `matchLocale` once no caller is left.
- [ ] T009 {U12} (S2 part: the provider and the five files below; S3 part: the rest.) Change `WEB/src/lib/i18n.ts` (`negotiateLocale` uses the negotiation rule), `WEB/src/middleware.ts`, the provider, `appDocument.tsx` and `[locale]/layout.tsx` for T006, T006a and T006c. Move the files that build paths from `useLocale()` to `useRouteLocale()`: `[locale]/legal/sources/SourcesContent.tsx`, `components/home/RecipeWidgetSlot.tsx`, `components/home/HomeWidgetSurface.tsx`, `components/app/RouteNotFoundState.tsx` and `components/profile/ProfileSurface.tsx`.
- [ ] T010a {U12} [P] New guard first, in `RG/noBareEnLocalePath.test.ts`: no non-test source file under `WEB/` (and `packages/tools/designArtifact/src/shims/`) holds a `/en/` path literal. Test files are out of scope, because T006, T049 and T072 use `/en/` as the old-locale input. One fixture with `/en/recipes` must be flagged, and the test asserts the scanned file count is not zero. It covers the files below that have no test of their own.
- [ ] T010 {U12} Remove every hard-coded `/en/` in these files. Each becomes the default route locale, except where an item says otherwise.
    - `WEB/src/app/global-not-found.tsx` and `global-error.tsx`
    - `WEB/src/components/app/RouteNotFoundState.tsx`
    - `WEB/src/app/appDocument.tsx`: `signInFallbackRedirectUrl` and `afterSignOutUrl` are built from the route locale (T006c), never a literal
    - `globalNotFound.test.tsx` and every web test with `/en/`
    - `WEB/tests/e2e/utils/basePath.ts`
    - `IG/tests/deployed/prodWebSurface.e2e.test.ts` (`PROD_WEB_SMOKE_LOCALE`)
    - `packages/tools/designArtifact/src/shims/artifactGlobals.ts` (`DEFAULT_PATH`)
    - the `/en/` examples in comments in `WEB/src/lib/requireSignedIn.ts`, `signInReturn.ts`, `staticAssetPath.ts` and `unauthorizedRedirect.ts`
    - the comment in `WEB/scripts/cutoverSmoke.ts`
- [ ] T011 {U12} Change `MOB/src/i18n/resolveLocale.ts` (it uses the negotiation rule), the mobile provider, the polyfill imports and the number fields for T007 and T007a.
- [ ] T011a {U12} The Maestro door's locale option (`--locale`, with `en-GB` and `en-DE`), built and merged as its own PR (LOCALEDOOR). S1, S2 and S3 never wait on it. S4 merges only after it is on main.
- [ ] T012 {U12} Device runs. Each slice PR that changes the phone app (S1, S2 and S4) runs the script-selected impacted Maestro flows once at its final head, at the default locale, through the door as today. S4's final-head run also includes the English (UK) run, through the door's locale option (T011a) and never a hand-set device, and S4 does not merge until it passes. versions.yaml under `--locale en-GB` on iOS and Android shows the UK date and relative time. Under `--locale en-DE` on iOS and Android, one flow types "1.5" and "1234.5" into structured number fields (each a decimal in every region under K1), checks "1,5" and "1.234,5" after each field loses focus, saves, leaves, reopens the recipe and checks them again, then removes what it saved. A field that only echoes the typed text fails, and the run on main before S4 is the red control. The door runs only that flow under `en-DE`, because the parser reads its marks from Hermes' native `formatToParts`. Only a device proves Hermes' native `Intl.DateTimeFormat` and `Intl.NumberFormat` output, which Node cannot run. Every other region is untested on a device, and the PR body says so.

### U0: Reading types, `pendingReadings`, `openToWeb`, and the `RecipeViewer` union

- [x] T013 {U0} [P] Unit test: each active `021-FR-002` rule (1 to 6 and 8) closes on its own. For rule 8, a recipe restricted by a 016 decision with no hide reads closed, and a hidden recipe with no decision reads closed. Each `unknown` closes. The dark build gives `notAvailable` for every row, in `RS/src/publicRead/domain/__tests__/openToWebSpecification.test.ts`.
    - One row sets every reading open in the test and expects open.
    - Each "closes on its own" row flips exactly one input from that all-open row. A function that always closes then fails.
- [x] T014 {U0} [P] Type test (`expectTypeOf`): dropping any input to `openToWeb` fails to compile, in `RS/src/publicRead/domain/__tests__/openToWebInputs.test.ts`.
- [x] T015 {U0} [P] Integration test (mocked): every existing visibility call site keeps its behaviour while `restriction` is fixed at `none`: `RecipesService.getById`, `findReadableRecipe`, `clone`, `assertOwner`, `CollectionsService.addRecipe` (the five in-memory call sites; the SQL forms do not change), in `RS/__tests__/integration/recipes/recipeVisibilityViewer.integration.test.ts`.
    - The oracle: the call sites' existing tests stay unedited, and the new test takes its expected values from main.
- [x] T016 {U0} Implement `RS/src/publicRead/domain/openToWebInputs.ts`, `openToWebSpecification.ts` (`openToWeb`) and `pendingReadings.ts` (dark-build producers: `unknown`, moderation fixed at `none`).
- [x] T017 {U0} Change `RS/src/recipes/domain/recipeVisibility.ts` to the `RecipeViewer` union and update every call site T015 lists. The 016 rule 8 change (L121-01) to `isRecipeViewableBy` and `recipePredicates` belongs to 016. If 016 merged it, take it.

### U15: Photo keys without ids (before U4 and the closure plan's U3b worker)

U15 ships in two PRs. The first added the two media-key columns and their defaults, and cleaners and version reads that
know both key forms. The second makes `photos.service.ts` and the version archive write the media-key form, pins the
`confirm` containment check, and adds migration `0117`: every saved removed id has an entry in the job's key map.
Previews that share buckets keep their objects when a preview's database is dropped.

- [ ] T018 {U15} [P] Unit test in `RC/src/__tests__/recipeObjectKeys.test.ts`.
    - No key built for a seeded recipe contains its row id or owner id.
    - The `confirm` call refuses a key under another recipe's media key. Containment is pinned.
    - Every media key and object id made is a version 4 UUID, never v7.
- [x] T019 {U15} [P] Synth test: `MediaResponseHeadersPolicy`'s `RemoveHeadersConfig.Items` is exactly `[{ Header: 'Last-Modified' }, { Header: 'x-amz-version-id' }]`, and the nosniff and `Cache-Control` assertions still hold, in the existing `IG/__tests__/mediaDelivery.test.ts`.
- [ ] T020 {U15} [P] Integration test (mocked): presign answers under the recipe's media key, in `RS/__tests__/integration/photos/photoConfirm.integration.test.ts`.
- [ ] T021 {U15} [P] LOCAL e2e: the migrated `recipes.media_key` and `owner_media_keys` columns, `UNIQUE`, defaults that make version 4 UUIDs, no time column on `owner_media_keys`. After the `confirm` call, the upload is under the two media keys (`RS/tests/e2e/photos/upload.e2e.test.ts`). The test reset and the orphan sweeper empty the owner media prefix, in `RS/tests/e2e/database/mediaKeys.e2e.test.ts`.
- [x] T022 {U15} Write the migration for `recipes.media_key` and `owner_media_keys` in `RS/src/database/migrations/`, and the schema files.
    - Defaults use `gen_random_uuid()`. `owner_media_keys` has no time column.
    - Take the next free recipe-service number at the time you cut the PR.
    - 003B also starts at 0101, so the second PR to merge renumbers.
- [ ] T023 {U15} Change `RC/src/recipeObjectKeys.ts` (`ownerMediaPrefix`, `recipeMediaPrefix` take the media keys) and the callers: `RS/src/photos/photos.service.ts:263` and `:284`, the version-archive key, `eraseRecipeObjects`, `eraseOwnerObjects`, `erasureOrphanSweeper` and `cdnOwnerPrefixInvalidationPath`. `RecipeWorkersStack.ts:62-70` is unchanged.
- [ ] T024 {U15} Change `IG/lib/platform/mediaDelivery.ts:117-125` (`removeHeaders`). It deploys through `packages/infra/global`'s own pipeline, to a stage before the U3b worker runs there.
- [ ] T084 {U15} Publish the media date-condition function and attach it to the default behaviour (viewer request) in `IG/lib/platform/mediaDelivery.ts`, in a deploy after the one that created it. Its tests replace the row 'is a draft, attached to nothing'.

### U1: Token contracts, `PublicReaderKeyStack`, the signer

- [ ] T025 {U1} [P] Unit test: claims built and parsed, per `contracts/publicReaderToken.md`, in `RC/src/__tests__/publicReaderToken.test.ts` and `RS/src/publicRead/__tests__/publicReaderToken.signer.test.ts`.
    - `kid` is the thumbprint of the JWK, `iat` is now, `exp` is `iat + 60`, and `sub` is the service's.
- [ ] T026 {U1} [P] Synth test: the secret is not in the template, the SSM outputs exist, and the provisioner is not in the VPC, in `IG/__tests__/PublicReaderKeyStack.test.ts`.
    - A pointer outside the trusted set is refused.
    - Two generations give two keys in the set and one pointer, and the pointer depends on its custom resource.
    - recipe-service's grant names this key's tag and its own base stage. The condition of a `sandbox` role does not match the tag of `prod`.
    - The logical ids of the remote-search key do not change.
- [ ] T027 {U1} Implement the token and the signer:
    - `RC/src/publicReaderToken.ts`
    - `RS/src/publicRead/publicReaderToken.signer.ts`
    - `IG/lib/platform/PublicReaderKeyStack.ts`
    - `IG/src/publicReaderSigningKey/handler.ts` (Ed25519, not in the VPC). Add it to the entry points of `IG/esbuild.mjs`. `IG/src/remoteSearchSigningKey/signingKeyProvisioner.ts` takes the kind of key as a Strategy, and no copy of it is made
    - A unit test on the real handler: its answer and its log line are compared whole and hold no private part. For a damaged stored value, the error equals the fixed message and has no `cause`. A search for the whole `d` proves nothing, because a parse error quotes only a part of it. Red: add the cause
    - The provisioner's life rows, as one table over both kinds of key: Create over CloudFormation's random value, and over no value, writes one key and answers its public half (red: treat a parse error as a refusal). Create over a stored key keeps it. Create over a JSON object that is not a usable key is refused and writes nothing (`ed25519Jwk` only; for `rsa2048Pem` the row is a PEM key that is not usable). Update keeps the key and answers the same public key. Update of a secret that lost its key is refused. Delete touches nothing. Red: write always
    - `RS/src/config/config.types.ts` and `loadConfig.ts` (signing key), with failing rows first in the existing `RS/src/config/__tests__/loadConfig.test.ts`: with the key missing, not JSON, or of the wrong kind, the config loads, and the log line, compared whole, is the fixed message with no `cause`. Red: let the parse error through, and add the cause
    - `RS/infra/lib/RecipeServiceStack.ts` (signing key secret), with a failing row first in the existing `RS/infra/__tests__/RecipeServiceStack.test.ts`
    - The signer-to-verifier round trip is an integration row in U2 (T029), because the verifier is built there.

### U2: Food internal routes and the `publicReader` audience

- [ ] T028 {U2} [P] Unit tests in `FS/src/auth/__tests__/publicReaderAuth.service.test.ts` and `FS/src/foods/domain/__tests__/testPickedRootPolicy.test.ts`.
    - The verifier refuses a wrong `iss`, `aud` or `sub`. Each row uses a token that is right in all else and signed with a trusted key, or the signature refuses it and the row proves nothing. Red, one at a time: leave the option out of `jwtVerify`.
    - It refuses `alg: none`, and an `HS256` token made with the public key as its secret.
    - With `exp` far ahead, an age of 125 s is accepted and 126 s is refused.
    - The signer's own token is accepted at 64 s and refused at 65 s.
    - An `iat` 5 s ahead is accepted, and 6 s ahead is refused.
    - It refuses a token with no `iat`, no `exp` or no `kid`.
    - It accepts each key of a set of two.
    - A key set that is empty, holds a `d` or names a `kid` twice refuses every token.
    - An expired token, a wrongly signed one and one with an unknown `kid` get the same `401`, compared whole.
    - `marksRealHold(publicReader)` is `false`.
    - An unknown `kid` is refused.
- [ ] T029 {U2} [P] Integration test (mocked): a private food is `absent`, no hold is written, `no-store`, no `/v1` alias, in `FS/tests/publicRead.integration.test.ts`.
    - A token that U1's real signer makes with the provisioner's real JWK passes food's verifier. For each of `iss`, `aud` and `sub`, a token with that one claim wrong, signed again with the same key, is refused.
- [ ] T030 {U2} [P] LOCAL e2e: against Postgres, a test-picked root stays unheld after a public read, in `FS/tests/e2e/publicRead.e2e.test.ts`.
- [ ] T031 {U2} Implement the food side:
    - `FS/src/foods/publicRead.controller.ts`, `FS/src/auth/publicReader.guard.ts` and `FS/src/auth/publicReaderAuth.service.ts`
    - changes to `testPickedRootPolicy.ts` and `foods.module.ts`
    - `FS/src/config/env.schema.ts` and `FS/infra/lib/FoodServiceStack.ts` (public key set from SSM), with failing rows first in the existing `FS/src/config/__tests__/env.schema.test.ts` and `FS/infra/__tests__/FoodServiceStack.test.ts`
    - A key set that is missing, empty, not JSON, holds a `d` or names a `kid` twice never stops food: rows in `env.schema.test.ts`, and one integration row in `FS/tests/publicRead.integration.test.ts` where the app boots, `/health` answers `200`, both internal routes answer `401`, and one error is logged without the value. Red: parse the set strictly in the env schema
    - `packages/clients/food-service/src/client.ts` (`apiPrefix`), with a failing unit row first in `packages/clients/food-service/src/__tests__/client.test.ts`: the public read path has no `/v1` alias

### Guards (land with the unit that first needs each)

- [x] T032 {U0} [P] New guard: an AST check over `RS/src/publicRead/**` finds no `authorization`, `CallerBearerToken`, `CurrentPrincipal`, principal or cookie read, in `RG/publicReadNoCredential.test.ts`.
    - One fixture that reads a credential must be flagged.
    - The test asserts that its list of scanned files is not empty. An empty scan fails.
    - The hold is written once (ADR-0074). The check that no SQL in `RS/src/publicRead/**` reads the source-check outcome table lands with 020, which makes that table.
    - The check that nothing under `RS/src/publicRead/**` imports from `RS/src/internalLookups/**` lands with U13 (T047a), which makes that folder.
- [ ] T033 {U4} [P] Change `RS/src/__tests__/app.module.test.ts`: the exact `AuthMiddleware` exclusion set gains the public GET, and its doc comment says why.
- [ ] T034 {U2} [P] New guard in `RG/internalRouteGuards.test.ts`.
    - Every `api/v1/internal/*` controller in recipe and food carries one of the accepted guards: `ServiceErasureGuard` (recipe), `FoodServiceErasureGuard` (food), `PublicReaderGuard` (food, this unit) or `CallerSecretGuard` (recipe, U13). Both existing `ServiceErasureController`s must pass. The list is an allowlist of class names, so U2's test does not need `CallerSecretGuard` to exist yet.
    - Each secret route accepts only its named caller.
    - One fixture with an internal controller and no guard must be flagged.
    - The test asserts the scanned controllers by name. An empty scan fails. In U2 the list holds food's controllers, and T047a adds recipe's three in U13.
    - It lands in U2 with the food routes, and T047a extends it to U13's three routes and `callerSecret.guard.ts`.

---

## Phase 3: User Story 1, a friend with no account reads a shared recipe on the web (P1)

**Goal**: a signed-out reader opens a public recipe link on the web and reads the whole recipe.
**Independent test**: with readings open (only after 016 and 020 ship), a signed-out browser opens a public link and sees
the full recipe, with no cookie set. While dark, the page shows not available, and component tests prove every state.

### U4: The recipe public endpoint

- [ ] T035 {U4} [P] [US1] Unit test: each form's allowlist fails on any forbidden key, `authorDisplayName` and `authorUsername` included. Small and large copies only, and no photo URL contains the row id, the owner id or an owner token. Food down gives `200`, every `foodName` null and `missingNutritionCount` equal to the line count. No answer is `503`. An `erased` author projects exactly `author: { kind: 'former' }`, by value, in `RS/src/publicRead/domain/__tests__/publicRecipeProjection.test.ts`.
    - With no usable signing key, no call to food runs, and the answer is `200` with every `foodName` null.
    - A full fixture projects every allowed key, by value. A projection that returns an empty object fails.
    - If `contentOpen` closes, no remote call runs. T059 keeps the same row at the integration tier.
- [ ] T036 {U4} [US1] Integration test (mocked): every database read runs on one transaction opened `repeatable read, read only`, none on the root handle, and the food call runs after it closes. Signer-to-verifier round trips with the real food verifier. The route is `GET /api/v1/public/{locale}/recipes/{id}`. No analytics, in `RS/__tests__/integration/publicRead/publicRecipes.integration.test.ts`.
- [ ] T037 {U4} [US1] LOCAL e2e in `RS/tests/e2e/publicRecipeRead.e2e.test.ts`, against the DAL read and the projection.
    - The dark build answers `404` before and after the commit, so the test reads below the readings.
    - The test opens the read transaction through a seam and runs its first statement.
    - A second connection then commits the erasure's writes, and the read finishes.
    - The answer has the name, the old photo keys, the unscrubbed text and the old public id, by value.
    - It never has the name with a new photo key, scrubbed text or a renewed id.
    - Seed the cook's name in the title, so the erasure renews the id.
    - A read that starts after the commit is wholly "a former member" at the new id. The old id answers `410`.
- [ ] T038 {U4} [P] [US1] LOCAL e2e migration test: the primary key, `UNIQUE (recipe_id)`, the cascade and the trigger on `recipes`. The retired table has no recipe column, no foreign key and no time. A renewal in one transaction leaves one current row, in `RS/tests/e2e/database/publicIds.e2e.test.ts`.
- [ ] T039 {U4} [US1] Migration `0118`: `recipe_public_ids`, `recipe_retired_public_ids` and the trigger on `recipes`, per `data-model.md`. Add both tables to `RS/src/database/schema/index.ts`.
- [ ] T039a {U4} [P] [US1] Unit tests first for the food credential Strategy, in the new `RS/src/ingredients/__tests__/foodCredential.test.ts`: the public read sends the `publicReader` token and never the caller's bearer, and the in-app read sends the caller's bearer.
    - The existing `FoodServiceClients.factory.test.ts`, `foodRefs.gateway.test.ts` and `foodNutrition.gateway.test.ts` gain the rows for the credential they are given.
- [ ] T040 {U4} [US1] Implement `RS/src/publicRead/domain/publicRecipeProjection.ts`, `dal/publicRecipes.dal.ts` (one snapshot. `RecipesDal.readConflict` is the house REPEATABLE READ read), `publicRecipes.service.ts`, `publicRecipes.controller.ts`, `publicRecipes.schema.ts` and `publicRead.module.ts`. `RS/src/ingredients/foodCredential.ts` (Strategy) and the changes to `FoodServiceClients.factory.ts`, `foodRefs.gateway.ts` and `foodNutrition.gateway.ts`. The module and the one exclusion in `RS/src/app.module.ts`.
    - While dark, the hold reading is `pendingReadings`' `unknown`. When 020 builds ADR-0074's `holdSpecification.ts` and `SOURCE_CHECK_ALLOWS_SQL`, the hold reading comes only from them. No SQL in `publicRead/**` reads the outcome table (020's guard).
    - `publicRecipes.dal.ts` also exports the three reads U13's lookups use: `publicIdForRow`, `publicIdState` and `noticeTarget`. `PublicReadModule` exports the DAL provider. These three reads take no snapshot handle. T044 tests the lookups with the DAL mocked, and T046 runs the three reads against Postgres.
- [ ] T041 {U4} [US1] Regenerate `packages/schemas/recipe` (`contract:generate`) and add `packages/clients/recipe-service/src/publicRecipes.ts`, with `queries.ts` and `hooks.ts`. `publicRecipes.ts` maps `410 {code:'GONE'}` to a typed gone result, for web and native.
    - Failing rows first: `packages/clients/recipe-service/src/__tests__/publicRecipes.test.ts` (the path, no credential, the `404` and `410` mapping) and the existing `hooks.keys.test.ts` (the new query key).
- [ ] T042 {U4} [P] [US1] DEPLOYED e2e: every seeded recipe answers `404`, a forged or missing internal token answers `401`, and `/v1/public/…` answers `404`, in `RS/tests/deployed/publicRecipe.e2e.test.ts`.
    - recipe-service has no DEPLOYED suite yet: add `RS/vitest.deployed.config.ts`, the `test:deployed` package script and its CI step (§7, the DEPLOYED row). If the PR has no live sandbox, the suite skips. A skip is never reported as a pass.
- [ ] T043 {U4} [P] [US1] k6 (manual dispatch): `RS/tests/load/publicRecipeRead.load.js`, per the repo's k6 tier partition. Copy the layout of the existing `RS/tests/load/holdClear.load.js`.

### U13: Internal public-id lookups and in-app `publicId`

- [ ] T044 {U13} [P] [US1] Unit test: a marked recipe is refused. A retired id gives `retired` and reads no recipe. A missing or wrong secret gives `401`, and each route refuses the other caller's secret. The web state route never answers a `recipeId`. Non-owned links use `publicId`, in `RS/src/internalLookups/__tests__/publicIdLookups.controller.test.ts` and `RS/src/internalLookups/__tests__/callerSecret.guard.test.ts`.
    - The controller calls `publicIdForRow`, `publicIdState` and `noticeTarget` (T040), mocked here.
    - The internal lookups live in `RS/src/internalLookups/`, outside `RS/src/publicRead/**`, because the caller-secret guard reads a credential and T032 forbids that in the public read.
    - Guard rows, accepted: the right `current`, and the right `previous`.
    - Guard rows, refused, each with the same body: no header, an empty bearer, another scheme, a value one character short, the other caller's value, an empty value while `previous` is `""`, and any value while the service has no usable secret. Red: compare the values without the hash, and the short one throws. Red: take both rules on empty values away, and the empty value passes.
    - Log rows: a call that `previous` lets in writes one line with the caller and the path and without the value, and a call that `current` lets in writes none. Red: write the line for each accepted call.
    - Route rows, for each of the three routes: a refused call makes no call on the DAL mock, and a refused call with a malformed id answers `401`, not `400`.
- [ ] T045 {U13} [P] [US1] Integration test (mocked): the copied schema parses each route's answer, in `RS/__tests__/integration/internalLookups/publicIdLookups.integration.test.ts`.
    - With the real throttler and a limit of 1, three right calls in a row to the same route are all answered, for each of the three routes. Red: take `@SkipThrottle()` away.
    - A table of four boot cases: the secret is absent; it is not JSON; `current` is bad; `current` is right and `previous` is bad. In each the service starts, `/health` answers `200`, that caller's routes answer `401`, and one error is logged that names the caller and not the bad value. The value that is not JSON is a bare one of 64 characters, and the whole logged error, its `cause` included, equals the fixed message. Red: log the parse error, which quotes the first characters.
    - A failed call leaves the secret in nothing that the service writes or sends: the answer, the log and the error report. The caller's secret is right and the read throws. The row uses the service's own reporting options and captures what would be sent; only the network is replaced. It first asserts that one report was captured, and then that the whole report, as text, does not hold the value.
- [ ] T046 {U13} [P] [US1] LOCAL e2e in `RS/tests/e2e/publicIdLookups.e2e.test.ts`.
    - After a renewal, the row-id route answers the new id. A marked recipe answers `404`.
    - An in-app detail read held across an erasure commit returns the old public id with the name.
    - It never returns the new id with the name.
    - `publicIdState` answers `retired` for a retired id and `current` for a live one. `noticeTarget` answers `recipeId` only for a current id.
- [ ] T046a {U13} [P] [US1] Unit tests for the Value Object and the web link builder, in `FR/__tests__/publicRecipePath.test.ts` and `WEB/tests/lib/appLinks.test.ts`.
    - Build then parse returns the same locale, id and slug. A wrong slug still parses to the id.
    - A first segment that is not a route locale, and a malformed id, do not parse.
    - A link never carries a row id.
- [ ] T047b {U13} [P] [US1] Change `RS/src/__tests__/app.module.test.ts` first: the exact `AuthMiddleware` exclusion set gains the three lookup routes, as `GET` on their `api/v1/` paths with the `:rowId` and `:id` patterns.
- [ ] T047a {U13} [P] [US1] Extend, before T047, the guard `RG/internalRouteGuards.test.ts` (T034) to the three new routes.
    - The guard pins the caller that each route names: `web` for the row id and the state, `noticeIntake` for the notice target.
    - Fixtures in the lookup module that must be flagged: a route with the wrong caller's name, one with no name, and one without `@SkipThrottle()`.
    - Extend `RG/publicReadNoCredential.test.ts` (T032) so that no file under `RS/src/publicRead/**` imports from `RS/src/internalLookups/**`. One planted fixture that does must be flagged.
- [ ] T047 {U13} [US1] Implement the lookups:
    - the routes in `contracts/publicAddressAndAppLinks.md`, in `RS/src/internalLookups/publicIdLookups.controller.ts` and `internalLookups.module.ts`
    - register `InternalLookupsModule` in `RS/src/app.module.ts`. Exclude its three routes from `AuthMiddleware` on their `api/v1/` paths, with the reason in the comment. The new controller declares no deprecated `v1/` alias, so there is no second spelling to exclude. Among the internal controllers, only `ServiceErasureController` declares one. The caller sends a secret, not a Clerk token, so without the exclusion every call answers `401`.
    - the lookups read `recipe_public_ids`, the retired table and the erasure marker through U4's `publicRead` DAL (T040). They keep no second DAL for those tables. The in-app read of U4a has its own `RecipeAddressDal` in `recipes/`. The direction is one way: `internalLookups` imports from `publicRead`, and `publicRead` imports nothing from `internalLookups` (T047a guards it). Each lookup runs its own short read on the pool, not the public read's snapshot transaction. `publicIdForRow`, `publicIdState` and `noticeTarget` are each one SQL statement over the id, retired and marker tables, so no erasure can land between two reads.
    - `publicId` on every in-app recipe response, inside one read snapshot of `getById`, which U13 ships itself
    - the same field joined into the one statement at `RS/src/search/dal/search.dal.ts:445-457`
    - the caller-secret guard, `RS/src/internalLookups/callerSecret.guard.ts`, and each caller's secret (`contracts/publicAddressAndAppLinks.md`, internal lookups). It is one `CallerSecretGuard`, and each route names its caller as data: `@AcceptsCaller('web')`, from the closed list `['web', 'noticeIntake']`. A route without a name is refused, never open. The controller's docblock says why it carries `@SkipThrottle()`. Add `WEB_CALLER_SECRET` and `NOTICE_INTAKE_CALLER_SECRET` to `RS/src/config/config.types.ts` and `loadConfig.ts`, with failing rows first in `loadConfig.test.ts`.
    - the two secrets and their SSM parameters, in `IG/lib/platform/CallerSecretsStack.ts`, one stack for each base stage, with failing rows first in `IG/__tests__/CallerSecretsStack.test.ts`: both secrets are retained, the template holds no value, and the two parameters hold the ARNs. The whole `GenerateSecretString` of both secrets is pinned with literal values by `toEqual`, not `objectLike`: the template with an empty `previous`, the key `current`, the length 64 and no punctuation. Red: add one more option. The logical id of both secrets is pinned as a literal too, and neither has a `Name`. Red: give one a name. `IG/lib/platform/GlobalStack.ts` creates the stack, and the list of prod stacks in `IG/__tests__/cdkNagTemplateParity.test.ts` gains it. `RS/infra/lib/RecipeServiceStack.ts` only reads them as ECS secrets, with failing rows first in `RecipeServiceStack.test.ts`: a preview reads the pair of `sandbox`, and only recipe-service's execution role may read them (`016` adds identity's read of its own one). Global is deployed to `sandbox` before U13's first preview: the PR's own `sandbox-identity-deploy.yml` run does it, so wait for that run, and run the preview again if it was earlier
    - one pair of secrets for the LOCAL stack, in recipe-service and in the web app, so that T046 and T073 can call the routes
    - `RECIPE_CALLER_SECRET` at the web host, once for previews and once for production. U13 only provisions identity's secret: 016's notice intake (L121-02) is the caller, and it owns the identity-side call and its test.
    - the shared `FR/publicRecipePath.ts` (Value Object, web and native), its `./public` entry in `packages/apps/commise/features/recipes/package.json` (a package-export barrel, `src/public/index.ts`), and `WEB/src/lib/appLinks.ts`. The public web origin lives beside the Value Object, so native never keeps its own copy. Native builds its links from `FR/publicRecipePath.ts` and needs no file of its own. If T056 finds a native file is needed, it names it there.
    - regenerate `packages/schemas/recipe` (`contract:generate`) for `publicId` and the three routes, and update `packages/clients/recipe-service` for the in-app `publicId` (DD15). No client redeclares the shape.

### U6: Web public page, redirects, association files, middleware

- [ ] T048a {U6} [US1] First test, a build (plan.md, Structure Decision): `next build` of the web app passes with `(public)/[locale]/recipe/` beside `[locale]/`. If Next rejects the two `[locale]` folders side by side, move the existing tree under `(app)/` unchanged, and the build then passes. Make that move its own commit, with no U6 logic in it. `requireSignedIn.ts` does not change.
- [ ] T048 {U6} [P] [US1] Component tests: every FR-023 state from fixtures, including `full`, for `FR/PublicRecipeBody.tsx` and `FR/PublicNotAvailable.tsx`, from the committed SPECIFY.
    - Unit test for the Adapter `FR/publicDetailModel.ts`, in `FR/__tests__/publicDetailModel.test.ts`: a full answer maps every field by value, and a `former` author maps to the former-member byline.
- [ ] T049 {U6} [US1] Unit tests in `WEB/tests/middleware.test.ts` and the existing `WEB/tests/nextConfig.test.ts`.
    - The `next.config` `headers()` entry for `/{locale}/recipe/*` carries `Vercel-CDN-Cache-Control: s-maxage=60, stale-while-revalidate=240`.
    - The same entry carries `X-Robots-Tag: noindex` and no `Cache-Control`.
    - With `RECIPE_CALLER_SECRET` set, neither its name nor its value is in the configuration's `env`. Red: add it there.
    - The middleware strips with a `308` every query parameter except the ones that follow.
    - It keeps one well-formed share mark, and `_rsc` with `RSC: 1`.
    - It keeps `utm_*` of at most 100 characters from `[A-Za-z0-9_.~+-]`.
    - It sends `/{locale}/recipe/*` to the page and never to Clerk.
    - It sends a `307` for a locale-less `/recipe/`.
    - The 023 invite-code parameter is owed. It gets no row until 023 names it.
    - The middleware drops an over-long `utm_source`, a malformed `utm_source` and an unknown parameter.
    - It strips `_rsc` without `RSC: 1`, and drops a malformed share mark.
    - Two share marks keep the first one: a `308` to the address with only the first mark (staff decision: refusing a shared link breaks the reader for a harmless duplicate).
    - With no `Accept-Language`, `/en/recipe/{id}?junk=1` reaches `/en-US/recipe/{id}` in one `307` with `Cache-Control: private, no-store` and `Vercel-CDN-Cache-Control: no-store`. The middleware builds one target that fixes the locale and strips the query.
    - The guard rows: `/{locale}/recipe/` is never wrapped by Clerk, `/.well-known/` is never redirected, and `/recipes/` still goes through Clerk.
    - Write T049 and T072 in sequence, because they edit one file.
- [ ] T050 {U6} [P] [US1] Page test: the page reads no `searchParams`, cookies or headers. At `/en-GB/recipe/{id}` it calls the API with `en-GB`. In a pseudo build it calls the API with `DEFAULT_ROUTE_LOCALE`.
    - `SignedInLayer.tsx` (Proxy, `React.lazy`): with no Clerk cookie the layer's module is never loaded, and with one it loads and renders once.
- [ ] T050a {U6} [P] [US1] Integration test (mocked HTTP) in `WEB/tests/__integration__/publicRecipeLoader.integration.test.ts`: `publicRecipeLoader` calls the recipe API at the right path with no credential, maps `404` and `410`, and treats a failed call as not available.
    - The middleware's U13 state call and the association routes are covered here too, with mocked HTTP.
    - A `401` from the state call passes through, a `401` from the row-id call ends at sign-in, and each logs one error without the secret.
- [ ] T051 {U6} [US1] Redirect test of `WEB/src/app/[locale]/recipes/[id]/page.tsx`, in `WEB/src/app/[locale]/recipes/[id]/__tests__/page.test.tsx`.
    - Signed out, a current public id redirects to `/{locale}/recipe/{publicId}/{slug}`, built from the lookup's answer, never from the row id.
    - A marked recipe, a `404` and a failed lookup each go to sign-in (FR-027).
    - The page's row-id lookup sends the web caller's secret. T050a's file holds that row with mocked HTTP.
- [ ] T052 {U6} [US1] Implement the web page:
    - `WEB/src/app/(public)/[locale]/recipe/layout.tsx`, with no ClerkProvider and no `cookies()`
    - `[id]/[[...slug]]/page.tsx` and `not-found.tsx`
    - `WEB/src/lib/publicRecipeLoader.ts`
    - `WEB/src/components/publicRecipe/SignedInLayer.tsx` (`React.lazy`)
    - the `appDocument.tsx` variant without ClerkProvider
    - the `middleware.ts` and `next.config.ts` changes
    - `WEB/src/app/[locale]/recipes/[id]/page.tsx`: signed out, a public recipe redirects to `/{locale}/recipe/{publicId}/{slug}`, and anything else goes to sign-in (T051)
    - the shared `FR/publicDetailModel.ts` (`FR/publicRecipePath.ts` comes from U13, T047)
    - the shared `FR/PublicRecipeBody.tsx` and `FR/PublicNotAvailable.tsx`
    - the `publicRecipe.*` i18n keys
- [ ] T053 {U6} [P] [US1] Playwright in `WEB/tests/e2e/publicRecipe.spec.ts`, on a preview, for only what no lower tier proves.
    - One `404` page, no `Set-Cookie`, an empty cookie jar, no `Vary: Accept-Language`, and `noindex`.
    - A repeat of the same URL is `x-vercel-cache: HIT`.
    - The association files answer `200` JSON with no redirect.

---

## Phase 4: User Story 2, a friend opens the link on a phone (P1)

**Goal**: a tapped link opens the read-only public view in the app for a signed-out reader. A signed-in reader gets the
normal screen. Without the app, the link opens the web page.
**Independent test**: component tests of the gate and every screen state. Maestro flows run in U14.

- [ ] T055 {U6} [P] [US2] Unit test for the association files, in `WEB/tests/wellKnown.test.ts`. The path prefix the files declare is the one `FR/publicRecipePath.ts` exports. The Apple team id, the bundle id and the Android package come from `MOB/app.config.ts`, never typed twice (contract). The two Android fingerprints (`PLAY_APP_SIGNING_SHA256`, `UPLOAD_KEY_SHA256`) come from the Play Console app-signing page and the EAS upload credential. They are written once, as constants beside the `assetlinks.json` route with that source in their comment, and T070 proves them on a device.
- [ ] T055a {U6} [US2] Implement `WEB/src/app/.well-known/apple-app-site-association/route.ts` and `assetlinks.json/route.ts`.
- [ ] T056 {U7} [US2] At the start of U7, check the mobile `screens/` layout. BLUEPRINT did not check it (plan.md, Structure Decision). If it differs, correct the paths below. T047 adds the `features-recipes` `./public` export in U13.
- [ ] T057 {U7} [P] [US2] Component tests: the gate's transitions and every screen state, including `410 {code:'GONE'}` showing the not-available view with no retry. A signed-out native read sends its resolved locale (`en` plus the phone's region) in the path. The parser is shared with web, in the existing `MOB/tests/components/AuthGate.native.test.tsx` (still no landing member. `publicRecipe` exists only from a link) and `MOB/tests/screens/PublicRecipeScreen.native.test.tsx`.
    - Signed out, a link opens `publicRecipe`. Signed in, a link opens the in-app detail by `publicId`.
    - A pending link survives sign-in, through the `RootNavigator` hand-off.
    - Unit tests for `publicLinkSource.ts` and `linkingConfig.ts`, in `MOB/tests/navigation/`.
    - `app.config` adds applinks and the intent filter only for the production profile, in the existing `MOB/tests/appConfig.test.ts`.
- [ ] T057a {U7} [P] [US2] Integration test in `MOB/tests/__integration__/publicLink.integration.test.ts` (no JSX, because `vitest.integration.config.ts` collects only `.ts` files): a link through `publicLinkSource` and `linkingConfig` reaches the right screen, signed out and signed in, with the recipe client mocked.
- [ ] T058 {U7} [US2] Implement the native view:
    - `MOB/src/components/AuthGate.tsx` (the `publicRecipe` state)
    - `MOB/src/linking/publicLinkSource.ts` (`@sideEffect`)
    - `MOB/src/navigation/linkingConfig.ts`
    - `RootNavigator.tsx` (signed-in linking, pending-link hand-off)
    - `MOB/src/screens/publicRecipe/PublicRecipeScreen.tsx` (orchestration)
    - `FR/PublicRecipeBody.native.tsx` and `FR/PublicNotAvailable.native.tsx`
    - the native use of the `410` mapping T041 builds in `publicRecipes.ts`
    - `MOB/app.config.ts` (applinks and intent filter, production builds only)

---

## Phase 5: User Story 3, a signed-out reader never sees what is not public (P1)

**Goal**: every private, draft, deleted, in-review or random address gives the same answer, which never says why.
**Independent test**: integration and LOCAL e2e give one `404` for each closed case, with the same bytes with and
without credentials.

- [ ] T059 {U4} [US3] Integration test (mocked) in `RS/__tests__/integration/publicRead/publicRecipes.integration.test.ts`.
    - Malformed, private, draft, deleted and missing ids get one `404`.
    - The bytes are the same with and without `Authorization`, and `no-store`.
    - The address without a locale answers `404`. `en-GB`, `en-XK` and `en-001` answer `200`. `en-ZZ`, `en-gb`, `en-150` and a malformed locale answer the one `404` body.
    - No query string or header changes the answer.
    - If `contentOpen` closes, no remote call runs.
- [ ] T060 {U5} [US5] Synth tests:
    - `packages/shared/edge-verifier/src/__tests__/edgeRoutes.test.ts`: `PUBLIC_READ_PATH_PATTERNS` gains recipe's entry beside food's (ADR-0114), and the global list of the handler does not change.
    - `EdgeStack.test.ts`: the behaviour exists only on recipe, with no function and `CACHING_DISABLED`.
    - `EdgeStack.test.ts`: it forwards no `Authorization`, cookie or query.
    - `edgeSharedCacheRoutes.test.ts`: the public path is not a shared-cache path.
    - Recipe's pattern has wildcards, so `edgeSharedCacheRoutes.test.ts` gets a rule that checks every `GET` route that the pattern reaches.
    - `EdgeStack.test.ts`: a path that is public and not shared gets no kept answer.
    - `bearerOnlyPrecondition.test.ts`, `natEgressConsumers.test.ts` and `dbUserGrantRegister` stay unchanged and green.

---

## Phase 6: User Story 4, a signed-out reader taps an account action (P2)

**Goal**: the sign-up sheet explains what an account gives, and after sign-up the tapped action is offered once.
**Independent test**: component tests of the sheet. The return flows run in U14.

- [ ] T061 {U9} [P] [US4] Unit test: `FR/publicReturnAction.ts` parses `save`, `saveCopy` and `rate`, and a forged `then` does nothing, in `FR/__tests__/publicReturnAction.test.ts`.
    - One row in the existing `WEB/src/lib/__tests__/signInReturn.test.ts` pins that `safeReturnPath` keeps `/{locale}/recipes/{publicId}?then=save`. It is a pin and passes from the start, because `signInReturn.ts` does not change.
- [ ] T062 {U9} [P] [US4] Component tests: the sheet's contents, its focus order and closing. The returned action is offered once, in `FR/__tests__/PublicSignUpSheet.test.tsx` and `FR/__tests__/PublicSignUpSheet.native.test.tsx`.
- [ ] T062a {U9} [P] [US4] Integration test in `packages/apps/commise/features/recipes/tests/__integration__/publicReturnAction.integration.test.tsx`: after sign-in, the `then` value reaches the recipe screen and the action is offered once, on web and native, with the recipe client mocked.
- [ ] T063 {U9} [US4] Implement `FR/publicReturnAction.ts`, `FR/PublicSignUpSheet.tsx` and `FR/PublicSignUpSheet.native.tsx`, from the committed SPECIFY.
    - Mount the sheet in the web public page (T052) and `PublicRecipeScreen` (T058), the two orchestration components.
    - The sign-up return goes to `/{locale}/recipes/{publicId}?then=…`. `WEB/src/lib/signInReturn.ts` already accepts it (research.md), so it does not change, and T061 pins it in the existing `WEB/src/lib/__tests__/signInReturn.test.ts`.
    - Native: the `RootNavigator` pending-link hand-off (T058) carries `then` to the in-app detail, which offers the action once.

---

## Phase 7: User Story 5, a scraper is stopped and a reader never is (P2)

**Goal**: per-address limits on the API (WAF) and the pages (Vercel Firewall). The web server's own reads are exempt.
**Independent test**: synth and unit tests. The limits themselves are proven in production only.

- [ ] T064 {U5} [US5] Synth test: the WAF web ACL on the recipe behaviour only, per plan.md's Guards, in the existing `IG/__tests__/EdgeStack.test.ts`.
- [ ] T065 {U5} [US5] Implement the recipe-only behaviour and the WAF web ACL in `IG/lib/platform/EdgeStack.ts`, and recipe's entry in `PUBLIC_READ_PATH_PATTERNS` (`packages/shared/edge-verifier/src/edgeRoutes.ts`, one list per service). Its request policy forwards no credentials.
- [ ] T066 {U8} [US5] Unit and synth tests for the rate exemption.
    - The web host's environment holds one secret, and `publicRecipeLoader` sends one header, in `WEB/tests/lib/publicRecipeLoader.test.ts`.
    - One WAF scope-down statement matches the current and the previous value, in the existing `IG/__tests__/EdgeStack.test.ts`, after T064.
    - Integration row in T050a's file: `publicRecipeLoader` sends the header on every call.
    - A value that is neither current nor previous gets no exemption. An empty header gets no exemption.
- [ ] T067 {U8} [US5] Implement the rate-exemption header and the scope-down statement, and write the rotation runbook step: add the new value to the WAF rule, then the web host, then remove the old one.
- [ ] T068 {U11} [P] [US5] Unit test first, for `WEB/firewall/publicPageRateRule.ts`, in `WEB/tests/firewall/publicPageRateRule.test.ts`.
    - It builds one rule for `/{locale}/recipe/*` and `/{locale}/recipes/{id}`: a per-address key, a ceiling, `429` with `Retry-After`, no cookie, no challenge.
    - The rule's own path pattern is run over a table. It matches a public recipe page and an in-app detail page, in two locales. It does not match the recipe list, `/recipes/new`, `/recipes/{id}/edit`, `/cook` or `/versions`. Red: drop either path.
    - A closed list names each page path that calls a lookup, the middleware's included, and the rule matches each one. Red: add a path that the rule does not match.
    - A signed-in cook opens the in-app detail page too, and a list loads its links ahead. The ceiling leaves room for that use, and a comment beside the number says how it was counted.
    - If the live configuration differs, the drift check fails.
    - An identical live configuration reports no drift.
- [ ] T068a {U11} [P] [US5] Integration test (mocked HTTP) in `WEB/tests/__integration__/firewallApply.integration.test.ts`: `firewall:apply` reads the live configuration before it writes, and the PATCH body equals the built rule.
- [ ] T069 {U11} [US5] Implement `WEB/firewall/publicPageRateRule.ts`, the script `WEB/scripts/firewallApply.ts`, and its `firewall:apply` entry in the web `package.json`. It calls Vercel with Node's built-in `fetch` and the existing `VERCEL_API_BASE_URL` (`WEB/scripts/previewDomainScope.ts`), the same way the other web scripts do.
    - The script reads the live configuration and prints any drift.
    - Then it writes through Vercel REST `PATCH /v1/security/firewall/config`.
    - An operator runs it by hand. CI runs no firewall script and holds no Vercel credential (owner 2026-11-21).
- [ ] T070 {U14} [US5] Production only, once after the first deploy: on each of the two page paths, and on the API, a run past the limit gets `429` with `Retry-After`. On the API, the same bytes come back with and without a token. A second `firewall:apply` reports no drift (U11).
    - An https link opens the app on iPhone and Android. Until this check runs, the association is unproven.

---

## Phase 8: User Story 6, a cook takes a recipe out of public view (P2)

**Goal**: within 5 minutes of a cook making a recipe private, draft or deleted, or an erasure, every public surface
answers not available. A retired id answers `410`.
**Independent test**: LOCAL e2e for the retired id. The 5-minute bound on a deployed sandbox only after 016 and 020 ship.

- [ ] T071 {U4} [US6] LOCAL e2e: a retired id answers `410` and reads no recipe. The in-app read answers `404` for a retired id and for a marked recipe's row id, in `RS/tests/e2e/publicRecipeRead.e2e.test.ts`. The in-app part ships with the ids, in `RS/tests/e2e/database/publicIds.e2e.test.ts`.
    - The in-app read resolves a current public id.
    - A row-id read on the public read answers `404`. This row moves here from T059, because a mocked DAL cannot show the lookup key.
- [ ] T072 {U6} [US6] Unit test in `WEB/tests/middleware.test.ts`.
    - The middleware rewrites a `retired` state to the not-available page, with status `410` and `noindex`, for two slugs.
    - It passes through on `current`, `404` or a failed call.
    - It passes through on a `401` too, and logs one error without the secret.
- [ ] T073 {U6} [P] [US6] Playwright in `WEB/tests/e2e/publicRecipeGone.spec.ts`, on the LOCAL stack only.
    - Seed it with a random UUID in `recipe_retired_public_ids` in the local database. Never seed a deployed stage.
    - The server keeps `410` with `noindex` and no redirect.
- [ ] T074 {U6} [US6] Implement the `410` branch of the middleware change T052 makes: the call through the U13 state route.
    - The middleware and the row-id lookup of T051 send `RECIPE_CALLER_SECRET` from server code only, and no answer of a lookup is kept in a cache.
- [ ] T074a {U6} [US6] On U6's own preview, open a public page with a new random UUID. The log of recipe-service shows `404` for the state route, and not `401`. This proves that the middleware reads the variable. The page looks the same in both cases, so no browser test can show it.

---

## Phase 9: User Story 7, a shared link shows a good preview (P3)

**Gap**: plan.md's Build Order has no unit for US7. US7 is the `021-FR-033` Open Graph and Twitter card tags. It also
needs the 1200 by 630 image, from the cover photo and title or a Commise card. The Test Matrix names "Link previews (US7)" as web only,
but no unit builds or tests them.

- [ ] T075 [US7] Owed: a plan delta that places US7 in a unit, likely U6, with its tests.
    - The tags are in the first HTML, with no script.
    - For a Commise-written version, the description and image never come from the source.
    - A not-available address gets the generic card.
    - The lead routes the delta. Until then, no task builds US7.

---

## Phase 10: User Story 8, the team sees whether signed-out reading works (P3)

**Goal**: page views by kind, platform, referrer class and share mark, and sign-ups from a public page, with nothing
stored on the visitor's device.
**Independent test**: unit tests and a Playwright check that a page view writes nothing to cookies or storage.

- [ ] T076 {U10} [P] [US8] Unit test: the referrer class is a closed set, and the share mark's presence is read without loosening `analyticsRedaction.ts`.
- [ ] T077 {U10} [P] [US8] Native unit and integration tests: the public view emits the same closed-set event and writes nothing to device storage. No Maestro flow, because measurement has no screen behaviour.
- [ ] T078 {U10} [P] [US8] Playwright: a page view writes nothing to cookies or storage.
- [ ] T079 {U10} [US8] Implement the measurement on web and native per `021-FR-080` to `021-FR-083`, from the U10 tracking plan (T001). Blocked until that tracking plan is committed.

---

## Phase 11: End-of-feature wrap-up (U14)

- [ ] T080 {U14} Playwright story flows that run while the feature is dark: the not-available story, and the signed-out in-app visit that goes to sign-in and returns (FR-027).
    - The `?then=save` and `?then=saveCopy` returns need an open page, so they move to T083's owed list.
- [ ] T081 {U14} Maestro flows that run while the feature is dark: `publicRecipeLinkSignedOut.yaml` (the not-available view) and `publicRecipeLinkSignedIn.yaml` (the in-app detail by `publicId`). Each removes what it added at the end.
    - The return flow needs an open page, so it moves to T083's owed list.
    - Maestro opens links through the app scheme in `linkingConfig`, because applinks exist only in production builds.
- [ ] T082 {U14} Run the selected dark Playwright specs and Maestro flows (T080, T081) once at the wrap-up PR's final head. The feature is not done until it merges.
- [ ] T083 {U14} Open an issue that owes the open-page tests for the day the first gate opens: the Playwright, Maestro and deployed flows of US1, US2 and US6 against an open recipe.
    - The issue also owes one check on each stage before it opens: one open recipe shows its food names.
    - The issue also owes one more check before the feature opens: `firewall:apply` reports no drift, with both page paths in the rule.
    - The issue also owes the `?then=save`, `?then=saveCopy` and Maestro return flows from T080 and T081.

## Test changes owed

These tasks edit assertions in existing tests. Each unit's PR carries a test-change record
(docs/CODING_STANDARDS.md section 7.1b) for its files before pre-integration.

- U12 (T004, T006, T010): `matcher.test.ts`, `pseudoExpand.test.ts`, `WEB/tests/lib/i18n.test.ts` and `WEB/tests/middleware.test.ts`.
- U12 also (T008 sweep): every test that reads `SUPPORTED_LOCALES`, for example `homeTabBar.fit.test.ts`, `pseudoLocaleBuildGate.test.ts`, `[locale]/__tests__/page.test.tsx` and the `features/recipes` fit tests, and `layout.test.tsx:148` (T006c).
- U12 also: `globalNotFound.test.tsx`, every web test with `/en/`, and `prodWebSurface.e2e.test.ts`.
- U15 (T018 to T020): `recipeObjectKeys.test.ts` and `mediaDelivery.test.ts`. `photos.integration.test.ts` is new.
- U4 (T033, T039a, T041): `app.module.test.ts`, `FoodServiceClients.factory.test.ts`, `foodRefs.gateway.test.ts`, `foodNutrition.gateway.test.ts` and `hooks.keys.test.ts`.
- U5 (T060): the edge tests.
- U5 and U8 (T064, T066): `EdgeStack.test.ts`.
- U6 (T049, T072): `middleware.test.ts` and `nextConfig.test.ts`.
- U7 (T057): `AuthGate.native.test.tsx` and `appConfig.test.ts`.
- U13 (T047, T047b): the existing in-app recipe response and search tests that pin the response shape, because `publicId` joins every response, and `app.module.test.ts`.

## Dependencies

- U12 merges first. U0, U1 and U15 have no unit dependency, so they are built beside U12 and merge after it.
- U2 needs U1: T029 round-trips a token from U1's real signer through food's verifier.
- U4 needs U12, U0, U1, U2 and U15. U13 needs U4a. U6 needs U12 and U13.
- U7 needs U6 (`PublicRecipeBody`, `publicDetailModel` and the association files). U5 needs U4. U11 needs U6.
- U8 needs U5 (it extends U5's web ACL in `EdgeStack.ts`) and U6 (`publicRecipeLoader`).
- U9 and U10 need U6 and U7. Each is one PR, and its native tasks (T062, T062a, T077) need U7's native view.
- US1 is the MVP read. US3 is proven inside U4 and U5, so it ships with US1. US2 needs U6 and U7.
- US6 rides on U4, U13 and U6. US7 waits for the plan delta (T075).
- U14 needs every other unit. T070 runs in production after the first deploy of U5, U6, U7 and U11.

## Parallel opportunities

- Foundational: U0, U1 and U15 in parallel beside U12. U2 once U1 is in.
- Within each unit, the `[P]` test tasks are written in parallel before the implementation task.
- After U4: U5 beside U13.
- After U6: U7 and U11 in parallel. U8 once U5 is in.
- After U7: U9 and U10 in parallel.

## Implementation strategy

1. Close the Setup gates (T001 to T003). The SPECIFY gates every UI unit.
2. U12, then the foundational units. Each PR leaves the tree green and the feature dark.
3. US1 and US3 (U4, U13, U6): the read, dark. Then US2 (U7).
4. US4, US5, US6 and US8 in any order. US7 after its plan delta.
5. U14 wrap-up. The feature stays dark until 016 and 020 ship, and turning it on is not part of these tasks.

## Plan gaps to route

- US7 has no unit (T075).
- The plan's test cells for U1, U6, U7, U8, U9 and U11 name no integration test. These tasks add one each (T029,
  T050a, T057a, T066, T062a, T068a), and the plan owes the matching cells. U12's matcher and middleware still have only
  unit tests, and the plan owes that cell.
- U14: the plan's row runs the `?then=` and return flows while the feature is dark. They need an open page, so T080
  and T081 run only the dark flows and T083 owes the rest. The plan owes the same split.
- ADR-0074: the plan does not cite it. Once 020 builds `holdSpecification.ts` and its SQL text, the hold reading comes
  only from them, and 020's guard holds that no public-read SQL reads the outcome table. The plan owes the citation.
- Dependencies the plan does not state: U2 needs U1, U7 needs U6, and U9 and U10 need U7. The plan owes them.
- Source Code: the plan names no files for the internal lookups. These tasks place them in `RS/src/internalLookups/`
  (T044, T047), outside the credential-free `publicRead/**`, and add the `features-recipes` `./public` export (T047).
  The plan owes both.
- These tasks make four decisions that plan.md and the contract do not state yet. The plan and the contract owe them:
    - duplicate share marks keep the first, with a `308` (T049, owed by `contracts/publicAddressAndAppLinks.md`)
    - the closed guard allowlist (T034, owed by plan.md's guard row)
    - the new guard T010a (owed by plan.md's guard table)
    - recipe-service reads its configuration in `config.types.ts` and `loadConfig.ts`, not `env.schema.ts` (plan.md, Source Code)
- Migration numbers: U4, U15 and 003B all take the next free recipe-service number. The second PR to merge renumbers.
