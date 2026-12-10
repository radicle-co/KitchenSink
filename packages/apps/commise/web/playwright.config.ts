import { DEFAULT_ROUTE_LOCALE } from '@commise/i18n';
import nextEnv from '@next/env';
import { defineConfig, devices } from '@playwright/test';

import { AUTH_STATE_PATH, SESSION_OWNING_SPEC_GLOBS } from './tests/e2e/utils/authState';
import { RECORDING } from './tests/e2e/utils/recordingPolicy';
import { mockedSpecGlobs } from './tests/e2e/utils/specTier';
import { resolveServiceUrls, serviceUrlEnv } from './tests/e2e/utils/serviceUrls';
import { resolveWebServerMode, webServerCommand } from './tests/e2e/utils/webServerMode';

// @next/env is CommonJS — destructure off the default import (named ESM imports fail).
const { loadEnvConfig } = nextEnv;

// Load .env.local for local runs — clerkSetup() + the test-user provisioning read the Clerk dev keys
// from process.env, and the dev server needs them too. In CI the keys are already in process.env
// (load-secrets) and there is no .env.local, so this is a no-op there.
loadEnvConfig(process.cwd());

// Since the ADR-0001 subdomain cutover, previews serve at the ROOT (empty basePath) with the locale in
// the path (`/{locale}/…`). The suite runs the dev server in that live shape by default: no basePath, so
// the middleware locale redirect isn't fighting a basePath, and every route lives under `/{locale}`. The
// legacy per-PR basePath double-prefix bug class is retired with path routing.
const BASE_PATH = process.env.E2E_BASE_PATH ?? '';
const LOCALE = process.env.E2E_LOCALE ?? DEFAULT_ROUTE_LOCALE;
const PORT = Number(process.env.PORT ?? 3000);
// ── The DEPLOYED tier excludes every spec that stubs the recipe API ───────────────────────────────
//
// `mockRecipeApi` intercepts `/api/v1/**` in the BROWSER. A Next `page.tsx` prefetches inside the Next
// server's own process, which the browser mock cannot reach — so the mocked suite silently relies on the
// local harness having NO recipe API to answer that prefetch (`ssrPrefetch.spec.ts` documents the same
// mechanism from the other side). Against a deployed preview a real service answers it with real, empty
// data, the page renders that, and the stub never applies: the specs then fail on fixtures nobody served.
//
// ⛔ Do not "fix" a failing mocked spec by seeding data into a preview. It is not an end-to-end test —
// the owner's ruling scopes this tier to tests "which should be hitting remote services", and a spec
// that stubs every API call is not one. It keeps its full value locally, where its assumption holds.
// The partition is DERIVED per spec (see `utils/specTier.ts`), so a new mocked spec excludes itself.
const deployedTargetIgnores = process.env['PLAYWRIGHT_BASE_URL'] ? mockedSpecGlobs() : [];

// The inverse selection, for the tier that OWNS the mocked specs. CI runs them against a locally-booted app
// where their stub assumption holds; without this the deployed switch would leave 39 specs running nowhere.
// It is an explicit opt-in rather than "whenever PLAYWRIGHT_BASE_URL is unset", so a developer running the
// suite locally still gets the whole thing.
const mockedTierOnly = process.env['PLAYWRIGHT_MOCKED_ONLY'] === '1';

const ORIGIN = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`;

// ── The reflow projects own one spec, and nothing else runs in them ───────────────────────────────
//
// Curated U15: no read surface scrolls sideways, tested under WCAG's two conditions APART, because WCAG never
// combines them (`docs/design/ingredientSpecialization.md` E2): 320 × 640 at 100% text (SC 1.4.10) and 640 × 360 with
// the root font at 200% (SC 1.4.4). The spec reads its text scale from the project's `metadata`. It is excluded from
// `chromium`, where it would run a third time at a desktop width that proves nothing. It stubs the recipe API, so the
// deployed tier drops it like every other mocked spec.
const REFLOW_SPEC_GLOBS = ['**/variantSurfaceReflow.spec.ts'];

// WHICH BACKENDS the app under test calls — every one overridable, each defaulting to the port that
// service binds locally, and no localhost string written down anywhere but the one module below. This
// config used to pass the web server nothing but `PORT`, so the origins came from whatever `.env.local`
// happened to hold on the machine running the suite: a run could not be pointed at another stack without
// editing an untracked file, and a stale value there failed as an assertion timeout rather than as a
// configuration error. Malformed values throw HERE, not 120 seconds later inside the spawned server.
//
// ⚠️ `loadEnvConfig` above has already merged `.env.local` / `.env.development` into `process.env`, so a
// value set in either of those files counts as configured and wins over the default. That is the intended
// precedence (explicit beats default); it also means a STALE endpoint in `.env.local` still wins, and
// unsetting it — not editing this file — is how you get back to the local default.
const SERVICE_URLS = resolveServiceUrls(process.env);

// `dev` locally, `start` (a real production build) under CI. The whole rationale — including the measured
// per-test cost of on-demand route compilation that made this a reliability problem rather than a speed one —
// lives in `tests/e2e/utils/webServerMode.ts`, next to the guard that pins it.
const WEB_SERVER_MODE = resolveWebServerMode(process.env);

export default defineConfig({
    testDir: './tests/e2e',
    // Only `*.spec.ts` are Playwright specs (project convention). The default testMatch also grabs
    // `*.test.ts`, which would wrongly try to run co-located VITEST unit tests (e.g. the e2e utils'
    // readViewerAppId.test.ts) as Playwright specs and crash the run on their `vitest` imports.
    testMatch: '**/*.spec.ts',
    // Serial (single worker), not parallel: this run's specs share ONE Clerk test user (run-scoped — see
    // @kitchensink/e2e-fixtures) and ONE Next server, and concurrent sign-ins — plus, in `dev`
    // mode, on-demand route compilation — under load flake intermittently. Reliability matters more than
    // wall-clock for a red-alert auth suite. NOTE: this says nothing about two SEPARATE runs — those are
    // isolated by the per-run fixture identity, not by the worker count.
    fullyParallel: false,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 1,
    workers: 1,
    // 60s, not Playwright's 30s default. Almost every spec here opens with `signInWithTicket`, whose own
    // landing poll budgets 30s to absorb the Clerk handshake — and, in `dev` mode, Next's on-demand route
    // compilation on top of it. That is EXACTLY the default
    // per-test budget. A step whose timeout equals the whole test's budget can never report its own
    // failure: the test dies of a generic 30s timeout first, which is how the `signInWithTicket` flake
    // presents (a bare timeout on the sign-in step, with no indication of which precondition missed).
    // Raising the cap makes that inner poll strictly smaller than the enclosing budget, so the helper's
    // diagnostic is reachable, and leaves headroom for the Clerk round-trips that follow. It is not a
    // licence for slow tests: the suite averages ~4s per test, so 60s only bites on genuine pathology,
    // and `test.slow()` still triples it for the two flows that legitimately need more.
    timeout: 60_000,
    reporter: 'html',
    // globalSetup resolves this run's fixture identity, PINS it into process.env (the workers inherit it),
    // and provisions the run's Clerk user.
    globalSetup: './tests/e2e/global.setup.ts',
    // Deletes THIS RUN's Clerk users (cascades to a DB purge via the user.deleted webhook) plus an
    // age-gated sweep of leaks from crashed runs — never a concurrent run's live fixture.
    globalTeardown: './tests/e2e/global.teardown.ts',
    // A screenshot baseline's FILE NAME obeys CODING_STANDARDS §1 (no hyphens). Playwright's default template is
    // `{arg}{-projectName}{-snapshotSuffix}{ext}`, which hyphenates every baseline it writes; this is that same
    // template with `.` as the separator, so the arg, project and platform still all appear in the name and a
    // baseline is still per-project and per-platform (`recipeDetailDesktop.chromium.linux.png`).
    expect: {
        toHaveScreenshot: {
            pathTemplate:
                '{snapshotDir}/{testFileDir}/{testFileName}-snapshots/{arg}{.projectName}{.snapshotSuffix}{ext}',
        },
    },
    use: {
        baseURL: ORIGIN,
        ...RECORDING,
    },
    // ── THREE session projects, because ONE shared Clerk session is not safe for every spec ────────────
    //
    // `setup` signs in once and saves `storageState`; `chromium` restores it; `own-session` deliberately does
    // not. The two reflow projects restore it too, and run only `REFLOW_SPEC_GLOBS` (above). The split is defined ONCE, by `SESSION_OWNING_SPECS` — used here as one project's `testMatch` and
    // the other's `testIgnore`, so a spec cannot land in both projects or in neither. See
    // `tests/e2e/utils/authState.ts` for the reasoning and `tests/e2e/utils/__tests__/authState.test.ts` for
    // the guard that re-derives this partition from the files on disk.
    //
    // ⚠️ THE MAIN PROJECT MUST STAY NAMED `chromium`. Playwright bakes the project name into screenshot
    // baselines (`recipeDetailDesktop.chromium.linux.png`), so renaming it — or moving a spec that owns a
    // `-snapshots/` directory into `own-session` — silently invalidates those baselines.
    //
    // ⚠️ `dependencies` RE-RUNS `setup` in every shard. That is correct here rather than wasteful: each shard
    // signs in as its OWN fixed test-pool slot (`COMMISE_E2E_SHARD` → `webPoolSlot`) and derives its own run key,
    // so a shard must authenticate as ITS user and write ITS own state file (`authStatePath` is run-key scoped).
    // One shared file would hand shard 2 a session belonging to shard 1's slot.
    projects: [
        {
            name: 'setup',
            testMatch: /auth\.setup\.ts$/,
            use: { ...devices['Desktop Chrome'] },
        },
        {
            // Every signed-in spec. Restores the shared session; `signInWithTicket` becomes a navigation.
            name: 'chromium',
            testIgnore: [...SESSION_OWNING_SPEC_GLOBS, ...REFLOW_SPEC_GLOBS, ...deployedTargetIgnores],
            ...(mockedTierOnly ? { testMatch: mockedSpecGlobs() } : {}),
            use: { ...devices['Desktop Chrome'], storageState: AUTH_STATE_PATH },
            dependencies: ['setup'],
        },
        {
            name: 'reflow320',
            testMatch: REFLOW_SPEC_GLOBS,
            testIgnore: deployedTargetIgnores,
            use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 640 }, storageState: AUTH_STATE_PATH },
            metadata: { textScale: 1 },
            dependencies: ['setup'],
        },
        {
            name: 'text200',
            testMatch: REFLOW_SPEC_GLOBS,
            testIgnore: deployedTargetIgnores,
            use: { ...devices['Desktop Chrome'], viewport: { width: 640, height: 360 }, storageState: AUTH_STATE_PATH },
            metadata: { textScale: 2 },
            dependencies: ['setup'],
        },
        {
            // Specs that revoke their session or assert the signed-OUT surface. No `storageState`, and no
            // dependency on `setup` — they mint their own session exactly as the whole suite used to, so a
            // failure here is never a symptom of the shared one.
            name: 'own-session',
            testMatch: mockedTierOnly
                ? SESSION_OWNING_SPEC_GLOBS.filter((glob) => mockedSpecGlobs().includes(glob))
                : SESSION_OWNING_SPEC_GLOBS,
            testIgnore: deployedTargetIgnores,
            use: { ...devices['Desktop Chrome'] },
        },
    ],
    webServer: process.env.PLAYWRIGHT_BASE_URL
        ? undefined
        : {
              // `start` in CI and through the local lane (scripts/e2eLocal.sh builds first and sets
              // E2E_WEB_SERVER=start); `dev` only for a bare `npx playwright test` against the working
              // tree — see tests/e2e/utils/webServerMode.ts.
              //
              // ⚠️ `start` SERVES A BUILD; it does not make one. CI's `build` job publishes `.next` as an
              // artifact and the Playwright job downloads it. Locally, prefer scripts/e2eLocal.sh, which
              // builds through turbo (with the three NEXT_PUBLIC_* values this app requires) and picks a
              // free port; `E2E_WEB_SERVER=dev` is the opt-in for the no-build iteration loop.
              command: webServerCommand(WEB_SERVER_MODE),
              // Empty basePath (subdomain shape) unless E2E_BASE_PATH pins a legacy prefix; the locale
              // lives in the path. PREVIEW_BASE_PATH is only set when exercising the legacy path shape.
              //
              // ⚠️ PREVIEW_BASE_PATH IS BUILD-TIME AND HAS NO EFFECT ON A `start` RUN. `next.config.ts`
              // reads it through `derivePreviewBasePath` while the bundle is being COMPILED, so the prefix
              // is already baked (or absent) in whatever `.next` this server is about to serve — passing it
              // here only reaches an already-built app, which ignores it. CI runs the BARE shape only (no
              // workflow sets E2E_BASE_PATH or PREVIEW_BASE_PATH), so nothing is lost today. If the legacy
              // prefixed preview shape is ever wired into CI it needs its OWN build, made with
              // PREVIEW_BASE_PATH set — it cannot share the bare artifact. See ADR-0001.
              //
              // The service origins are passed EXPLICITLY rather than left to the dotenv files the server
              // would otherwise read: Playwright merges this over `process.env`, so whatever the caller
              // configured is what the app compiles against. Spread from the resolver's own record, so a
              // backend added there reaches the server without a second edit here.
              env: {
                  PORT: String(PORT),
                  ...serviceUrlEnv(SERVICE_URLS),
                  ...(BASE_PATH ? { PREVIEW_BASE_PATH: BASE_PATH } : {}),
                  // Routes the `en-XA` pseudo-locale `controlLabels.spec.ts` lays the app out in. Reaches a server
                  // this config BUILDS (`dev`); under `start` it must be in the build already, which CI's `build` job
                  // and `scripts/e2eLocal.sh`'s build command set (`pseudoLocaleBuildGate`).
                  COMMISE_PSEUDO_LOCALE: '1',
              },
              // Readiness probe: the localized sign-in page returns 200 (`/sign-in` 307s to `/{locale}`).
              // Derived from ORIGIN — the one place this run's own address is decided — rather than
              // rebuilt from `localhost` and PORT, which drifted from `baseURL` the moment either moved.
              url: new URL(`${BASE_PATH}/${LOCALE}/sign-in`, ORIGIN).toString(),
              // Lanes that share one server (scripts/e2eLanes.ts) reuse it even where CI is set; a lane of its own
              // keeps the old rule.
              reuseExistingServer: !process.env.CI || process.env.E2E_SHARED_SERVER === '1',
              timeout: 120_000,
          },
});
