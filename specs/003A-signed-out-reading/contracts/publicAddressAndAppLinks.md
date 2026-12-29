# Contract: Public Address and App Links

**Feature**: [spec.md](../spec.md) | FR-014, FR-015, FR-019 | `021-FR-010`, `021-FR-016`, `021-FR-035`

⚠️ One-way door. Shared links, search results and the platforms' association caches all hold these values.

## The public address

```text
https://commise.app/{locale}/recipe/{id}/{slug}
```

- `id` is the recipe's public id, a UUID. It is stored in `recipe_public_ids` (data-model, Public id) and is never the recipe's row id. It changes at most once: when an erasure scrubs a name from the title (`016-FR-037`), the row is replaced by a new one. The old id goes into `recipe_retired_public_ids`, which links to nothing. `slug` is derived from the title by one pure function and is never stored.
- `locale` is a route locale: `en-` plus an assigned ISO 3166-1 region or `XK`, or `en-001` (owner 2026-11-20, amended 2026-12-08 by ADR-0107). The page's own words follow its language, and its dates and numbers follow its region (below).
- Unknown query parameters are stripped with a `308` to the same address without them, and only the `003A-FR-015` allowlist is kept (each kept string is cached as `003A-FR-015` states). Measurement reads only whether a share mark is
  present (`021-FR-031`, `021-FR-080`).
- `GET /{locale}/recipe/{id}` and `GET /{locale}/recipe/{id}/{wrongSlug}` answer `308` to the right slug only when the recipe is open.
  Otherwise they answer the not-available page with status `404`. The redirect never reveals a closed recipe's title.
- A retired id answers `410` with the not-available page and `noindex`, for every slug, with no redirect (spec FR-014).
    - `src/middleware.ts` produces it: it asks U13's state route and rewrites to the not-available page with status `410`, because an App Router page can only give `404` (`notFound()`).
    - On any other answer or a failed call it passes through. The page then answers `404`, since the public read never reads a retired id.
- Every other request under `/{locale}/recipe/` answers the not-available page with status `404`.
- One parser, `parsePublicRecipePath`, is the authority. The web route, the middleware, the native gate, the
  native linking config and the association files' path list all use it or its exported prefix.
- The two addresses stay two (owner 2026-11-20): the in-app `/{locale}/recipes/{id}` and the public
  `/{locale}/recipe/{id}/{slug}`. Merging them is out of scope.

The in-app address `/{locale}/recipes/{id}` is unchanged. For a signed-out visitor there, the recipe detail page asks
for the recipe's current public id by the row id it holds, then asks the public read with that public id. On `200` it redirects to the canonical `/{locale}/recipe/{id}/{slug}`, built from the public id in the answer (`021-FR-018`), so the row id never reaches a public address. The lookup refuses a recipe with the erasure marker (data-model, Erased owner), so that visitor gets the sign-in redirect below. Signed in, the in-app read accepts only such a recipe's current public id. Every in-app recipe response carries `publicId`, and the app links any recipe the viewer does not own by it (U13), so no row-id link reaches a renamed recipe (`016-FR-037`). The public read and the public address accept only a current public id, and `/{locale}/recipe/{rowId}/…` answers `404`, not a redirect. If the public read answers anything else, the page keeps
today's sign-in redirect with its return path (spec FR-027), so the dark build never cuts off today's path to a public
recipe.

## The page shell

The web app has no `app/layout.tsx`. `[locale]/layout.tsx` is a root layout and mounts `ClerkProvider` through
`appDocument.tsx`. So the public route needs a root layout with no `ClerkProvider` (a `(public)` route group with its own root layout, so `[locale]/layout.tsx` never wraps it; plan, Structure Decision). It renders a variant of the document shell without Clerk, so nothing on a public page can start a Clerk
session or set a Clerk cookie. Signed-in extras load through `React.lazy` only when a Clerk cookie already exists.

## The sign-up return

A signed-out tap on "Save", "Save a copy" or "Rate this recipe" sends the reader to sign up or sign in with the return path
`/{locale}/recipes/{id}?then=save`, `?then=saveCopy` or `?then=rate`. `{id}` is the public id, because the public page never holds the row id. The signed-in read resolves a current public id to its recipe, and a retired one answers `404` (data-model, Public id). That is the in-app address, which `safeReturnPath` already
accepts, and which shows another cook's open recipe to a signed-in reader (`021-FR-018`). `then` is parsed against the
closed set. A value outside it is ignored. The action is offered once for the reader to accept or refuse. It is never
done without them.

## Locale, page language and the cache key (owner 2026-11-20, reverses spec Q3)

⚠️ This changes a one-way door: the locale is in the address, and the cache key is the one `003A-FR-015` states (it amends
`021-FR-062`).

- The page's own words (headings, buttons, states) are in the locale in the address, with English as the catalog
  fallback. The recipe's own text is never translated.
- A locale-less `/recipe/{id}/{slug}` redirects (`307`) to the locale `Accept-Language` negotiates. The negotiation rule of
  ADR-0107 picks the region (`en-GB` gives `/en-GB/`, `fr-FR` gives `/en-FR/`, one of `IC`, `EA`, `AC`, `TA`, `DG`
  gives `/en-001/`). A browser with no readable region goes to `en-US`, the default route locale. A bare
  `/en/recipe/...` has its locale replaced by the negotiated one (U12). Both redirects are `307`. Commise never emits a locale-less or bare `/en` address, so these only catch typed, truncated or old links.
- The page is a server render with no ISR. It sends `Vercel-CDN-Cache-Control` (`s-maxage`) with no `Vary: Accept-Language`, so the CDN key is the one `003A-FR-015` states.

## Middleware

- `/{locale}/recipe/*` is handled first, by the redirects above, and never reaches `clerkMiddleware`. No Clerk handshake,
  redirect or `Set-Cookie` can reach a public response.
- `/.well-known/` is excluded from the middleware and from the locale redirect.
- `tests/middleware.test.ts` gains rows that pin both, and that `/recipes/` (the in-app route) still goes through
  Clerk.

## Association files

Served by Next route handlers with status `200`, `Content-Type: application/json`, and no redirect. They are served
only where the production app ids are configured. Every other stage answers `404`, so a preview never claims the
production app.

### `/.well-known/apple-app-site-association`

```json
{
    "applinks": {
        "details": [
            {
                "appIDs": ["{TEAM_ID}.{BUNDLE_ID}"],
                "components": [{ "/": "/*/recipe/*", "comment": "Public recipe pages only (003A, 021-FR-035)" }]
            }
        ]
    },
    "webcredentials": { "apps": ["{TEAM_ID}.{BUNDLE_ID}"] }
}
```

`webcredentials` keeps what Clerk needs today. The team id and bundle id come from the app config, never typed twice.

### `/.well-known/assetlinks.json`

```json
[
    {
        "relation": ["delegate_permission/common.handle_all_urls"],
        "target": {
            "namespace": "android_app",
            "package_name": "{ANDROID_PACKAGE}",
            "sha256_cert_fingerprints": ["{PLAY_APP_SIGNING_SHA256}", "{UPLOAD_KEY_SHA256}"]
        }
    }
]
```

Android's intent filter carries `android:autoVerify="true"` and `pathPattern="/.*/recipe/.*"` only.

**Never associated**: sign-in, sign-up, the OAuth return path, every `/{locale}/*` route except `/{locale}/recipe/*`, and every other route. If the app captured
a sign-in return, web sign-in breaks on any phone with the app installed (`021-FR-035`).

## Native

- iOS: `associatedDomains` gains `applinks:commise.app` beside the existing `webcredentials:` entry, in production
  builds only.
- Android: one intent filter as above, in production builds only.
- Signed out, the auth gate reads the incoming link with `parsePublicRecipePath`. A match sets the gate state
  `{ kind: 'publicRecipe', recipeId }`. The state exists only with its link, so the gate still has no landing member
  (`001-FR-045a`). Close or Back returns to `login`.
- Signed in, `NavigationContainer`'s `linking` maps `/:locale/recipe/:id/:slug?` to the existing recipe screen (ADR-0056).
- A link that arrives while signed out, followed by a sign-in from the public view, is handed to the navigator after
  sign-in, with any pending action (`save`, `saveCopy`, `rate`) offered once.
- A native build is required. An over-the-air update cannot add associated domains.

## Internal public-id lookups (server only)

- `GET /api/v1/internal/recipes/{rowId}/public-id` returns `{ publicId }`, or the one `404` body when the recipe is missing or carries the erasure marker.
- `GET /api/v1/internal/public-ids/{id}` returns `{ state: 'current' } | { state: 'retired' }`, else `404`. Caller: the web server. No recipe is read for a retired id.
- `GET /api/v1/internal/notice-targets/{id}` returns `{ state: 'current', recipeId } | { state: 'retired' }`, else `404`. Caller: identity's notice intake (`016` L121-02).
- All three are zod-authored in recipe-service and copied to `@kitchensink/schema-recipe` (ADR-0014), and all are `no-store`.
- Callers: the web server (the row-id and state routes) and identity's notice intake (the notice-target route).

### Caller secrets

1. **Two callers, two secrets.** `web` (the row-id and state routes) and `noticeIntake` (the notice-target route). A
   route accepts its own caller only.
2. **A secret is 64 characters, letters and digits**, made by Secrets Manager and never by a person. It is sent as
   `Authorization: Bearer <secret>`.
3. **One Secrets Manager secret for each caller and each base stage**, made by `CallerSecretsStack` in `infra/global`,
   retained, holding `{ "current": "<64 characters>", "previous": "" }`. Every preview uses the pair of `sandbox`,
   because we keep one set of values at the web host for all previews. Two SSM parameters,
   `/kitchensink/{baseStage}/caller-secrets/web-secret-arn` and `…/notice-intake-secret-arn`, hold the ARNs.
   recipe-service gets the whole JSON of each as an ECS secret, by ARN, in `WEB_CALLER_SECRET` and
   `NOTICE_INTAKE_CALLER_SECRET`. The web host holds the `current` value alone in `RECIPE_CALLER_SECRET`. The stack
   gives a secret no name, because a retained secret with a fixed name blocks the next deploy after a failed first one.
   Nothing may change how the stack generates the first value, or the logical id, because CloudFormation then makes a
   new value.
4. **The check comes first.** These routes have no request limit of their own, and none is added: their callers are our
   own servers, which ask for many readers, and a limit could refuse them. The secret is the protection. The routes
   carry `@SkipThrottle()` and take no body, and the guard answers `401` before any pipe, handler or database read. So a
   refused call with a malformed id gets `401`, not `400`. Two page paths of
   the web call a lookup, `/{locale}/recipe/*` and `/{locale}/recipes/{id}`. The page rate rule (U11) limits both, and it
   is applied before the feature opens.
5. **The compare.** The SHA-256 of the given value is compared with the SHA-256 of `current` and of `previous`, each
   with `timingSafeEqual`, both always computed, unless `previous` is empty. The hashes have one length, so a value of
   another length neither throws nor answers earlier. An empty `previous` is never compared. An empty or missing given
   value is refused. Each call that `previous` lets in writes one log line with the caller's name and the request's
   path, and never the value. A call that `current` lets in writes no such line.
6. **One refusal.** No header, another scheme, an empty or wrong value, the other caller's value and a service without a
   usable secret all give the same `401`.
7. **A wrong secret never stops the service.** With an absent variable, one that is not JSON, a `current` that is not 64
   letters and digits, or a `previous` that is neither that nor empty, recipe-service starts, answers `401` on that
   caller's routes, and logs one error at boot that names the caller and never the value or a part of it. The boot
   replaces a parse error with a fixed message and never keeps the first error as its `cause`: it catches it without a
   name, because such an error can quote the start of the secret. A secret that ECS cannot read does stop the task
   before our code runs, so global deploys first.
8. **The secret never leaves the servers.** The web reads it from a variable without `NEXT_PUBLIC_`, only in server
   code, and never through `env` of `next.config.ts`, which writes the value into the bundle. No answer, log line or
   error report holds it.
9. **The row-id route answers for a private recipe too, on purpose.** One rule, `openToWeb` in the public read, decides
   what is open, and the lookup does not repeat it. So the route tells its caller that a row id exists, and its public
   id. The page shows a visitor the same for both: a private and a missing recipe end at the same sign-in redirect.
10. **What a leaked secret gives through these three routes**: for an id that the holder already knows, whether it
    exists, is current or is retired, and, on a route that answers one, the other id. No text, no owner, no list and no
    write. A later route that accepts a caller's secret says anew what a leak gives.

### Rotation of a caller secret, also after a leak

1. Write the secret: `previous` is the old `current`, and `current` is the output of
   `aws secretsmanager get-random-password --password-length 64 --exclude-punctuation --query RandomPassword --output text`.
2. Force a new ECS deployment of recipe-service at that base stage, and at `sandbox` in each open preview too. ECS reads
   a secret only when a task starts, and a normal deploy of the same commit can change nothing. Go on only when no task
   that was created before the write still runs. Both values are now accepted.
3. Give the caller the new value and deploy it again. For the web that is `RECIPE_CALLER_SECRET` at the web host, a new
   deployment, and each open preview's web deployment.
4. Make sure that the caller works with its own new value. For the web, open a public page with a new random UUID. The
   log of recipe-service shows `404` for the state route with that UUID, and no line of point 5 for it. A `401` means
   that the value is wrong. A line of point 5 means that the web still sends the old value: do step 3 again, and do not
   go on. The page itself looks the same in all cases. For identity's secret, `016` brings this check together with the
   call (L121-02).
5. Set `previous` to `""`, and force the deployment of step 2 again. The old value is dead when no task that was created
   before this write still runs. After a leak, do this at once after step 4. Otherwise first make step 4's check on each
   deployment of the caller that is in use, and go on when none of them writes the line of point 5. After this step,
   never take the web back to a deployment from before step 3.

In this order nothing changes for a visitor. In a wrong order, and also with an absent or broken secret, the web's calls
get `401`. A retired address then answers `404` in place of `410`, and the page looks the same. A signed-out visitor at
an in-app recipe address is sent to sign in, with the way back kept, and not to the public page. No recipe is opened or
closed by it. The web logs the refusal as an error, because the page does not show it. What a person sees whose notice
cannot be taken in is decided in `016`, before L121-02 is built.

The first time: global, then recipe-service, then the variable at the web host, and then a new web deployment, because a
deployment keeps the values that it was made with.
