import { existsSync } from 'node:fs';
import path from 'node:path';

import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import checkFile from 'eslint-plugin-check-file';
import importX from 'eslint-plugin-import-x';
import vitest from '@vitest/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import sonarjs from 'eslint-plugin-sonarjs';

import { nativeA11yPlugin } from './nativeA11y.js';

/**
 * Picks the file-naming regime for a package from its root directory (§1 of
 * docs/CODING_STANDARDS.md). There is exactly ONE regime, applied to every package:
 *
 *  - `standard` — camelCase modules; PascalCase for a file whose subject is a class or a React
 *                 component. **Hyphens are prohibited in file names**, everywhere, without exception
 *                 beyond the framework-mandated names listed in the ignore globs below.
 *  - `none`     — paths outside `packages/` only.
 *
 * ⛔ **Do NOT reintroduce a per-package regime.** A prior revision applied `KEBAB_CASE` to
 * `packages/services/*` on the grounds that it was "framework-idiomatic" for NestJS. That is the
 * failure this comment exists to prevent: the linter, `CODING_STANDARDS §1a`, and every audit run
 * against them were mutually consistent and all wrong, so 505 hyphenated files read as COMPLIANT and
 * no check could ever surface them. NestJS does not require kebab file names — it resolves modules
 * through imports, not filenames. One regime, no ecosystem carve-outs.
 *
 * @param {string} rootDir - Absolute package root (the caller's `import.meta.dirname`).
 * @returns {'standard' | 'none'}
 */
function namingRegimeForRoot(rootDir) {
    const normalized = String(rootDir).replaceAll('\\', '/');

    return normalized.includes('/packages/') ? 'standard' : 'none';
}

/**
 * An image service's production source may import only what its manifest declares for run time.
 *
 * A service with a `Dockerfile` installs with `npm ci --omit=dev` from its pruned manifest, so a package that
 * resolves locally only because npm hoisted it to the root is absent at boot. Food imported `@nestjs/throttler`,
 * which only recipe declared, and every guard passed (2026-10-01). A bundled Lambda inlines its imports, so a
 * package without a `Dockerfile` gets no block. Tests and fixtures may import development packages.
 *
 * Guarded by `packages/tools/repoGuards/__tests__/imageRuntimeDependencies.test.ts`.
 *
 * @param {string} rootDir - Absolute package root (the caller's `import.meta.dirname`).
 * @returns {import('eslint').Linter.Config[]}
 */
function imageRuntimeDependenciesConfig(rootDir) {
    if (!existsSync(path.join(rootDir, 'Dockerfile'))) {
        return [];
    }

    return [
        {
            files: ['src/**/*.ts'],
            ignores: ['src/**/__tests__/**', 'src/**/__fixtures__/**', 'src/**/*.test.ts'],
            rules: {
                'import-x/no-extraneous-dependencies': [
                    'error',
                    { devDependencies: false, optionalDependencies: false, packageDir: rootDir },
                ],
            },
        },
    ];
}

/**
 * Builds the `eslint-plugin-check-file` flat-config block that machine-enforces
 * the §1 file-naming convention for the given regime. Returns `[]` for the
 * `none` regime so callers can spread it unconditionally.
 *
 * The naming check runs with `ignoreMiddleExtensions: true`, so only the first
 * dot-delimited segment of a basename is validated — role/suffix tags
 * (`.service`, `.middleware`, `.integration`, `.test`, `.native`, `.spec`, `.config`)
 * and platform variants are transparently ignored.
 *
 * @param {'standard' | 'none'} regime
 * @returns {import('eslint').Linter.Config[]}
 */
function filenameConventionConfig(regime) {
    if (regime !== 'standard') {
        return [];
    }

    return [
        {
            files: ['**/*.{ts,tsx,js,jsx}'],
            ignores: [
                // Config files — `<tool>.config.*`.
                '**/*.config.*',
                // Drizzle migration artifacts are TOOL-GENERATED and numbered/snake_case
                // (e.g. `0005_identity_reset.*`). They mirror generated SQL, not source we name, and
                // `meta/_journal.json` references them BY FILENAME — renaming them breaks migration.
                '**/database/migrations/**',
                '**/db/migrations/**',
                // Next.js framework-mandated file names — allowed, not renameable.
                '**/next-env.d.ts',
                '**/{page,layout,route,not-found,global-not-found,global-error,template,loading,error,default,middleware,instrumentation,instrumentation-client,sitemap,robots,manifest,opengraph-image,twitter-image,icon,apple-icon}.{ts,tsx,js,jsx}',
                // Expo Router route files — special prefixes/dynamic segments the router requires.
                '**/_layout.{ts,tsx,js,jsx}',
                '**/+*.{ts,tsx,js,jsx}',
                '**/[[]*[]]*.{ts,tsx,js,jsx}',
            ],
            plugins: { 'check-file': checkFile },
            rules: {
                // §1 — camelCase modules; PascalCase when the file's subject is a class or a React
                // component. The glob accepts a leading letter followed by alphanumerics only, which
                // admits camelCase and PascalCase while rejecting BOTH kebab-case and snake_case.
                // `ignoreMiddleExtensions` keeps role/variant tags (`.service`, `.native`, `.test`,
                // `.integration`, `.e2e`, `.spec`) transparent to the check.
                'check-file/filename-naming-convention': [
                    'error',
                    { '**/*.{ts,tsx,js,jsx}': '[a-zA-Z]*([a-zA-Z0-9])' },
                    { ignoreMiddleExtensions: true },
                ],
            },
        },
    ];
}

/**
 * §14.2: an APP may import only *types* from a deployable service package. A value import drags the
 * service's runtime — NestJS, Drizzle, `pg` — into a browser or React Native bundle, and worse, couples
 * a client to server internals that are free to change without a wire-contract change.
 *
 * Uses the `@typescript-eslint` variant rather than the base rule because only it understands
 * `allowTypeImports`; the base rule cannot tell `import type` from `import`, so it could only ban the
 * specifier outright and there are six legitimate type imports today.
 *
 * Applied only to app packages, detected from the package root the caller passes — the services
 * themselves and the shared libraries import each other's runtimes legitimately. Measured at ZERO
 * violations before enabling (all six existing app→service imports are `import type` or `export type`),
 * so it lands as a pure ratchet with no baseline.
 *
 * @param {string} rootDir - Absolute package root (the caller's `import.meta.dirname`).
 * @returns {import('eslint').Linter.Config[]}
 */
function appServiceTypeOnlyConfig(rootDir) {
    if (!String(rootDir).replaceAll('\\', '/').includes('/packages/apps/')) {
        return [];
    }

    return [
        {
            files: ['**/*.{ts,tsx}'],
            rules: {
                '@typescript-eslint/no-restricted-imports': [
                    'error',
                    {
                        patterns: [
                            {
                                group: ['@kitchensink/*-service', '@kitchensink/*-service/**'],
                                allowTypeImports: true,
                                message:
                                    'An app may import only TYPES from a deployable service (§14.2). A value ' +
                                    'import pulls the service runtime (NestJS/Drizzle/pg) into the client ' +
                                    'bundle. Use `import type`, or go through the service CLIENT package.',
                            },
                        ],
                    },
                ],
            },
        },
    ];
}

/**
 * The ONE package-internals allow-list — which `@kitchensink/*` subpaths are a DECLARED entry point and
 * which are somebody else's internals.
 *
 * ⛔ Lifted to module scope, and exported through {@link restrictedImportsRule}, because a flat-config
 * rule entry REPLACES the earlier one rather than merging with it. A package that redefines
 * `no-restricted-imports` to add its own `paths` therefore switches this allow-list OFF for every file
 * its block matches — silently, with a green lint run. Measured: `recipe-service`’s credential
 * restriction (`files: ['src/**\/*.ts']`) had disabled it across that service's entire `src` tree, so a
 * deep import of another package's internals was reported under `contract/` and clean under `src/`.
 *
 * The repair is composition, never a second copy: a copy of this list cannot tell that the original has
 * grown, which is the exact failure the ⚠️ note below already records once.
 */
const PACKAGE_INTERNALS_PATTERN = {
    // Block reaching into another package's internals, but allow its
    // *declared* granular export barrels (database/*, types/*, hooks, testing,
    // users/handle-sync-publisher). Consumers such as the webhook Lambdas import
    // those directly so they don't pull the whole package (e.g. the NestJS
    // service) in via the top barrel; the `hooks` subpath likewise keeps React
    // out of non-React consumers of a client package (e.g.
    // `recipe-service-client/hooks`); the `testing` subpath is the declared home
    // for a package's shared Object Mother fixtures (e.g. `recipe-core/testing`,
    // T1) so downstream tests import fixtures without pulling the runtime
    // barrel's full surface; `users/handle-sync-publisher` is identity-service's
    // declared export for the SNS handle-sync publisher that identity-webhooks
    // consumes to publish rename events (W8-a.2).
    // `ignore` (gitignore semantics) refuses to un-ignore a deep path whose
    // enclosing directory is still ignored, so `users/handle-sync-publisher`
    // needs the 3-line un-ignore/re-ignore/un-ignore dance below rather than a
    // single negation like the shallower subpaths above.
    //
    // ⚠️ THIS LIST IS A COPY OF THE MANIFESTS' `exports` MAPS, and a copy cannot
    // tell that the original has grown. It had: `recipe-core`'s
    // `./database-name` and `recipe-workers`' `./infra` were declared exports
    // that this list did not name, so the rule fired on five imports of a
    // PUBLISHED entry point — false positives against its own stated intent,
    // invisible until `infra/**` entered the lint subject. `__tests__/subpath-
    // exports.test.js` now discovers every declared `@kitchensink/*` subpath and
    // fails when one is missing here, so the divergence cannot recur silently.
    group: [
        '@kitchensink/*/*',
        '!@kitchensink/*/database',
        '!@kitchensink/*/database/*',
        '!@kitchensink/*/database-name',
        // `queue-names` (ADR-0036): the identity of the three queues `recipe-service` produces onto and
        // `recipe-workers` consumes from. Its own entry point for the reason `database-name` is - both CDK apps
        // derive from it, and two copies of "which queue is the parse queue" is the drift it exists to prevent.
        '!@kitchensink/*/queue-names',
        // `source-event-names` (ADR-0100): the namespace and metric the source correction alarm watches. One declaration read by the
        // service that emits the metric and by the CDK stack that alarms on it.
        '!@kitchensink/*/source-event-names',
        // `recipe-core` publishes three modules as their own entry points,
        // deliberately kept OFF its barrel: `scaling` (display-only serving
        // scaling), `external-url` (the outbound-link trust boundary) and
        // `food-name` (the canonical form of a shared catalog name, used by BOTH
        // services). The barrel is inside the recipe service's contract corpus,
        // so anything re-exported from it lands in `CONTRACT_HASH` — see that
        // barrel's note, and `food-name`'s own header for why a Unicode-hygiene
        // fix must not move a wire fingerprint. (`ingredient-quantity` was a
        // fourth until U8 promoted it TO the barrel in the same commit that put
        // it on the wire, which is when moving the hash was already the point.)
        // `recipe-state` (ADR-0103): the recipe state model. A subpath for the same reason: the barrel is inside the contract
        // corpus, and the state model is not a wire shape. `recipe-state/planned` is read only by the doc generator.
        '!@kitchensink/*/recipe-state',
        '!@kitchensink/*/recipe-state/planned',
        // `recipe-core`'s unit words. A subpath, so that a new reader of one does not widen the barrel.
        '!@kitchensink/*/units',
        // `copy/banned-words` (003B-FR-064): read by the copy guard. Off the barrel, so no app bundles it.
        '!@kitchensink/*/copy',
        '!@kitchensink/*/copy/banned-words',
        // `recipe-core`'s one rule for "a step with text" (008-FR-033a), off the barrel like the modules above.
        '!@kitchensink/*/step-text',
        // `recipe-core`'s key of a web link, off the barrel like the module above.
        '!@kitchensink/*/source-link-key',
        '!@kitchensink/*/keyring',
        // `recipe-core`'s step engine: subpath entries, and no barrel.
        '!@kitchensink/*/step-writing',
        '!@kitchensink/*/step-writing/*',
        '!@kitchensink/*/public-version',
        '!@kitchensink/*/public-version/*',
        // `wording-fingerprint` publishes its entry points and no barrel.
        '!@kitchensink/*/comparison-words',
        '!@kitchensink/*/script-mix',
        '!@kitchensink/*/stand-ins',
        '!@kitchensink/*/golden-set',
        '!@kitchensink/*/word-shingles',
        '!@kitchensink/*/keyed-shingle-hash',
        // `difference-check`'s parser for Unicode's confusables file.
        '!@kitchensink/*/parse-confusables',
        // `deadClassSelectors` (board-css): the dead-selector detector the repo guards read.
        '!@kitchensink/*/deadClassSelectors',
        '!@kitchensink/*/scaling',
        '!@kitchensink/*/external-url',
        '!@kitchensink/*/food-name',
        // `locales/route-locales` (003A U12): the route locales, the negotiation rule and the format tag, read by
        // `@commise/i18n`. A subpath, not the barrel, because the barrel is inside the recipe service's contract corpus.
        '!@kitchensink/*/locales',
        '!@kitchensink/*/locales/route-locales',
        // `resolution/normalized-key` (plan U10) — the PERSISTED match grain of
        // the ingredient-resolution knowledge base. It is a subpath for the same
        // reason `food-name` is, and the reason is stronger here: TWO processes
        // derive it (recipe-service's correction write and tier-1 read, and from
        // U11 the verification gate inside recipe-workers, which cannot import
        // recipe-service's `src`), and a one-character divergence between two
        // copies would partition the tables into key-spaces that never intersect
        // with nothing failing anywhere. Kept OUT of the barrel because the
        // barrel is inside the recipe service's contract corpus.
        '!@kitchensink/*/resolution',
        '!@kitchensink/*/resolution/normalized-key',
        // The verification gate's three pure modules (plan U11, ADR-0024). Same
        // reasoning one step further: the gate's DECISION runs at both ends — the
        // recipe service decides whether to enqueue at all (ADR-0024 layer 0: the
        // cheapest control is the message never sent) and the worker re-runs it on
        // the parsed message, because a producer bug must not be able to skip an
        // identity check silently. `confidence` is the verdict-to-publish mapping
        // the worker WRITES and the service READS, and `verification-key` is a
        // PERSISTED key derivation, so a second copy of either drifts exactly as
        // `normalized-key` would. All three stay OUT of the barrel because the
        // barrel is inside the recipe service's contract corpus.
        '!@kitchensink/*/resolution/verification-gate-policy',
        '!@kitchensink/*/resolution/verification-key',
        '!@kitchensink/*/resolution/confidence',
        // `parsing/parse-key` (plan U20 / KTD-13) — the PERSISTED key of the
        // ingredient parse cache, and `normalized-key`'s reasoning verbatim: TWO
        // processes derive it (recipe-service's DAL and U22's pipeline inside
        // recipe-workers, which cannot import recipe-service's `src`), and a
        // one-character divergence between two copies would partition the cache
        // into key-spaces that never intersect — no error, no failing test, the
        // cache simply stops hitting and both engines are re-invoked for every
        // line. Kept OUT of the barrel because the barrel is inside the recipe
        // service's contract corpus.
        '!@kitchensink/*/parsing',
        '!@kitchensink/*/parsing/parse-key',
        // `analytics/event-payload` (analytics plan U4 / KTD3) — the client
        // analytics door's ONE shared payload contract. TWO ends validate it (the
        // web/mobile emitters and the recipe service's ingest controller), and it
        // must stay OUT of the barrel because the barrel is inside the recipe
        // service's contract corpus while this route is OFF the domain contract
        // by design — a barrel export would put an off-contract wire shape inside
        // the contract's demanded-symbol reach.
        '!@kitchensink/*/analytics',
        '!@kitchensink/*/analytics/event-payload',
        // `spend/spend-arithmetic` (ADR-0024 §2) — the rate table, worst case,
        // headroom, period key and settle delta. Arithmetic over MONEY with no I/O
        // in it, i.e. exactly the kind of thing that gets quietly re-derived at a
        // second call site, and where a second derivation means a ceiling that
        // does not hold.
        '!@kitchensink/*/spend',
        '!@kitchensink/*/spend/spend-arithmetic',
        // `parsing/parse-prompt` and `parsing/parse-answer` (plan U18) — the LLM
        // parse leg's half of the model contract. The prompt is a MEASURED
        // ARTIFACT: every figure in the 2026-08-23 model comparison is denominated
        // in its exact 511 bytes, and THREE packages read it — the worker that
        // ships the parse, the harness that measured it, and (through
        // `PARSE_PROMPT_VERSION`) the parse cache, whose key must move the day the
        // wording does. A second copy drifts invisibly in both directions: the
        // harness keeps reporting figures for a prompt the worker no longer sends.
        // `parse-answer` is its inverse and must move with it — it is where the
        // model's `null`-vs-`""` measure collapses to ONE value, and two copies of
        // that rule would partition the cache on a distinction carrying no
        // meaning. Both stay OUT of the barrel because the barrel is inside the
        // recipe service's contract corpus.
        '!@kitchensink/*/parsing/parse-prompt',
        '!@kitchensink/*/parsing/parse-answer',
        // `food-service` spells the same barrel `db/schema`, not `database/*`. It
        // has no importer yet, which is exactly why the omission was invisible.
        '!@kitchensink/*/db',
        '!@kitchensink/*/db/*',
        '!@kitchensink/*/infra',
        '!@kitchensink/*/types',
        '!@kitchensink/*/types/*',
        '!@kitchensink/*/hooks',
        '!@kitchensink/*/testing',
        '!@kitchensink/*/local-aws-pin',
        '!@kitchensink/*/integration-aws-pin',
        // `service-test-harness`'s one rule for "this address can only mean this machine": dependency-free, and read by the
        // seed's local-only database guard as well as the harness's own doors.
        '!@kitchensink/*/loopback-host',
        '!@kitchensink/*/users',
        '@kitchensink/*/users/*',
        '!@kitchensink/*/users/handle-sync-publisher',
        // The k6 harness publishes its pure helpers as subpaths so the load tier and its
        // guards can import them without reaching into `src/`; `e2e-fixtures` does the same
        // for the Clerk session handle. All three are DECLARED exports, and their absence
        // here was invisible for the reason `db` above was: turbo hashes this package's test
        // task over this package's own files, while the test reads every OTHER workspace's
        // `package.json` — so a new export elsewhere never invalidated the cached pass.
        '!@kitchensink/*/session',
        '!@kitchensink/*/pool',
        '!@kitchensink/*/load-tier',
        // `e2e-fixtures`' fixed Clerk test pool (owner ruling 2026-09-13): `testPool` is the roster every tier
        // leases from and `lease` the Facade that signs a slot in. Separate entry points rather than additions to
        // the package barrel, which is an `export *` barrel this rule's own house style forbids extending.
        '!@kitchensink/*/testPool',
        '!@kitchensink/*/lease',
        // `e2e-plan`'s selector entry points the local web door calls: `runPlan` asks which specs a change affects and
        // `recordedRoutes` compares the routes a run recorded with the registry. The package barrel stays the lane planner.
        '!@kitchensink/*/runPlan',
        '!@kitchensink/*/recordedRoutes',
        '!@kitchensink/*/recordedScreens',
        // `plannedFlows` lists every flow id the runner plans: the lane door refuses a named id with no row there.
        '!@kitchensink/*/plannedFlows',
        // `packLanes` splits the listed tests across the lanes by recorded duration (the web door's `e2eLanes.ts`).
        '!@kitchensink/*/packLanes',
        // `ciMatrix` sizes the CI web matrix from the selection (`e2eSelectCi.ts`); the pool's size comes from `testPool`.
        '!@kitchensink/*/ciMatrix',
        // `stampRun` moves the last-green stamp after a local run (ADR-0086); the web door and the Maestro lanes call it.
        '!@kitchensink/*/stampRun',
        // `maestroFlows` reads the files a Maestro flow runs: the lane door checks a one-off flow's targets with it.
        '!@kitchensink/*/maestroFlows',
        // `runLedger` is the run ledger's schema and verdicts, `appendLedger` its one writer, and `hostRoom` the machine-room check.
        '!@kitchensink/*/runLedger',
        '!@kitchensink/*/appendLedger',
        '!@kitchensink/*/hostRoom',
        // `hostMemory` is the one reader of the machine's free memory, for the lane planners (the web door and local-sandbox).
        '!@kitchensink/*/hostMemory',
        // `registeredMobileScreens` gives the screen recorder's guard (mobile `screenTrace.integration.test.ts`) the selector's own
        // list of registered screens.
        '!@kitchensink/*/registeredMobileScreens',
        // `checkScope` (`ownerOf`) and `checkScopeGraph` (the workspaces, task facts and package filters) give the ADR-0091
        // graph guards in `repoGuards` the changed-only selector's own graph, so they cannot check a different one.
        '!@kitchensink/*/checkScope',
        '!@kitchensink/*/checkScopeGraph',
        // `hostLock` is the one-orchestrator-per-machine lock; the web door takes its own file with it (ADR-0088).
        '!@kitchensink/*/hostLock',
        // `laneCosts` is the one source of lane costs.
        '!@kitchensink/*/laneCosts',
        // `poolAdmin` (2026-10-18): the only writer of a pool user's `public_metadata`, which the CI job that rebuilds the
        // downgraded owner's world drives through `setLanePhase` rather than writing metadata of its own.
        '!@kitchensink/*/poolAdmin',
        // `remote-search-edge` (the loopback stand-in for the search service's CloudFront distribution): food's own suites
        // and the local sandbox's tests drive the SAME edge model, so it is one package with two declared entries rather
        // than a copy in each. `e2e-seed/remoteProbeWords` is the pure judge of which words the remote-food flows may type;
        // the stand-in's USDA double is tested against it, so a probe word it cannot serve fails there.
        '!@kitchensink/*/edge',
        '!@kitchensink/*/signature',
        '!@kitchensink/*/remoteProbeWords',
        // The three PURE entries, whose entire reason for existing is that a consumer takes the rule
        // WITHOUT the runtime the barrel drags in. `observability-scrubbers/denylist` imports nothing at
        // all, so React Native can load it; `observability-scrubbers/core` is the same package's scrubbing
        // ENGINE with no Node built-ins, which is what finally let `@commise/web` and `@commise/mobile`
        // stop carrying their own copies (the barrel imports `node:crypto` for `pseudonymizeId`, and that
        // one import is what had excluded every browser and Hermes bundle); `service-logging/logAttributes`
        // has no `@sentry/nestjs`, so an esbuild-bundled Lambda can take the Error-rendering rule without
        // the Nest SDK. Forcing any of them through its barrel would defeat the split and re-create the
        // copy each one deleted.
        '!@kitchensink/*/denylist',
        '!@kitchensink/*/core',
        '!@kitchensink/*/logAttributes',
        // `edge-verifier`'s two entries (ADR-0047, ADR-0020): `routes` imports nothing, so `EdgeStack` reads the
        // route table at synth without loading `@clerk/backend`, which `verifier` carries into the edge bundle.
        '!@kitchensink/*/routes',
        '!@kitchensink/*/verifier',
        // `retry-after`'s `bearer-replay`: the replay of a refused bearer every service client shares, an entry of its
        // own beside the package's `Retry-After` parser.
        '!@kitchensink/*/bearer-replay',
        // `cdk-bootstrap` (ADR-0065) has NO barrel: its declared subpaths ARE its API (`appProps` for every CDK app,
        // `qualifiers`, `boundary`, `executionPolicy`, `customizeBootstrapTemplate`), so a consumer takes one module
        // without the template transform's `yaml` dependency. Allowed per-package, like the tooling packages below.
        '!@kitchensink/cdk-bootstrap/*',
        // The four shared TOOLING packages, allowed per-package rather than
        // per-name: each declares a wildcard `"./*"` export, so subpath import IS
        // their entire API (`@kitchensink/eslint/nativeA11y`,
        // `@kitchensink/esbuild/library`, `@kitchensink/vitest/base`,
        // `@kitchensink/typescript/fixDeclarationPaths`). There is no "internal"
        // to protect, and naming each subpath would rebuild the copy above.
        '!@kitchensink/esbuild/*',
        '!@kitchensink/eslint/*',
        '!@kitchensink/typescript/*',
        '!@kitchensink/vitest/*',
        // `repo-guards`' test helpers, which infra's own suites share with the repo-wide guards. Allowed per-package for
        // the same reason: every subpath is a declared export, one helper module each, with no barrel to route through.
        '!@kitchensink/repo-guards/*',
    ],
    message:
        "Import a package's barrel '@kitchensink/<package>' or one of its declared subpath exports (database/*, database-name, recipe-state, step-text, source-link-key, keyring, step-writing/*, public-version/*, deadClassSelectors, scaling, external-url, food-name, infra, types/*, hooks, testing, users/handle-sync-publisher, denylist, core, logAttributes, or any subpath of the shared tooling packages) — don't reach into other internals.",
};

/**
 * The shared `no-restricted-imports` rule entry, extended with a package’s own restricted `paths` and `patterns`.
 *
 * A package with a module to confine (a credential accessor, a single-caller factory) or a directory to fence (the
 * food catalog verifier, which may import only the archive reader) declares it here instead of writing its own rule
 * entry, so the shared `patterns` allow-list survives the override that would otherwise replace it. A package's
 * patterns are APPENDED to the shared one, never substituted for it: each pattern object reports on its own, so an
 * import any of them matches is reported. Called with no argument by {@link createConfig} itself.
 *
 * @param {import("eslint").Linter.RuleEntry[]} [paths] - Package-specific restricted paths, in the
 *   `no-restricted-imports` `paths` shape (`{ name, importNames, message }`).
 * @param {object[]} [patterns] - Package-specific restricted patterns, in the `no-restricted-imports` `patterns`
 *   object shape (`{ group | regex, message }`).
 * @returns {import("eslint").Linter.RuleEntry} The complete rule entry.
 */
export function restrictedImportsRule(paths = [], patterns = []) {
    return [
        'error',
        {
            patterns: [PACKAGE_INTERNALS_PATTERN, ...patterns],
            paths,
        },
    ];
}

/**
 * Creates the base ESLint configuration for KitchenSink packages.
 *
 * Returns an array of ESLint flat config objects that:
 * 1. Ignores build artifacts (dist/), dependencies (node_modules/), and config files
 * 2. Applies ESLint recommended rules for JavaScript
 * 3. Applies typescript-eslint recommended rules for TypeScript type checking
 * 4. Configures the TypeScript parser with project-based type information:
 *    - Uses tsconfigPath to locate the project's tsconfig.json
 *    - Uses tsconfigRootDir for resolving relative paths in tsconfig
 *    - Enforces strict rules: no unused variables (ignoring _ prefixed), always use braces, padding between statements
 * 5. Relaxes rules for test files (__tests__/**\/*.ts, \*.test.ts) to allow 'any' types and non-null assertions
 * 6. Machine-enforces the §1 file-naming convention via `eslint-plugin-check-file`, picking the
 *    single camelCase/PascalCase regime -- there is no per-package variant (see §1).
 *
 * Platform-agnostic (no node/browser globals) for code that runs on web, node, and react native.
 *
 * @param {string} tsconfigPath - Path to the tsconfig.json file (defaults to './tsconfig.json')
 * @param {string} [tsconfigRootDir] - Root directory for tsconfig resolution (defaults to process.cwd())
 * @returns {import('eslint').Linter.Config[]} ESLint configuration array (flat config format for ESLint 9+)
 */
export function createConfig(tsconfigPath = './tsconfig.json', tsconfigRootDir = process.cwd()) {
    return [
        {
            /**
             * ⚠️ These are the ONLY thing standing between `eslint .` and a package's build output.
             *
             * Every package's `lint` script is the bare `eslint .` (pinned by
             * `packages/tools/repoGuards/__tests__/staticAnalysisCoverage.test.ts`) because a per-package glob is a
             * claim about a file tree that only the tree can settle — `lib/**\/*.ts` looked correct beside a
             * `lib/` directory while 62 conformance suites in the `__tests__/` next to it were linted by nothing.
             * Handing ESLint the directory removes the glob, and moves the whole exclusion decision HERE, where
             * it is written once.
             *
             * The generated-output entries are not speculative tidiness: measured before they were added,
             * `eslint .` in `packages/infra/global` picked up 9 files from `cdk.out/` and 3 from `dist-lambda/`.
             * They are all gitignored, so they are invisible to the coverage guard and would have failed the
             * lint run instead — a synthesized CDK asset or an esbuild bundle is not source and is in no
             * tsconfig project, so type-aware parsing reports it as a fatal error rather than a rule violation.
             *
             * ⚠️ EVERY output entry is `**\/`-prefixed, and that prefix is load-bearing. A flat-config `ignores`
             * pattern with no slash-prefix is anchored at the config's directory, so a bare `dist/**` matches
             * `<pkg>/dist` and NOT `<pkg>/infra/dist` — measured: 35 compiled `infra/dist/**` files became fatal
             * parse errors in four services the first time `eslint .` ran.
             *
             * The `*.config.*` entry is the one that is deliberately NOT recursive: the exemption is for a
             * workspace-ROOT tool manifest (`vitest.config.ts`, `playwright.config.ts`, `metro.config.cjs`),
             * which most packages cannot put in a project rooted at `src` anyway (TS6059) and which fails loudly
             * when its own tool runs it. A nested `src/sentry.server.config.ts` is ordinary application code and
             * stays linted — `@commise/web` used a `**\/*.config.*` ignore and hid exactly that.
             */
            ignores: [
                '**/node_modules/**',
                // Compiler / bundler / framework output.
                '**/dist/**',
                '**/dist-lambda/**',
                // The Lambda@Edge verifier bundle (ADR-0020) — a separate output root from `dist-lambda`
                // because CDK packages the directory it is given, and the viewer-request code limit is 1 MB.
                '**/dist-edge/**',
                // The catalog seed function's asset (curated catalog plan KTD-4): its bundle, `data/` and verifier SQL.
                '**/distSeed/**',
                '**/.next/**',
                '**/.expo/**',
                '**/build/**',
                '**/out/**',
                // Tool caches and reports.
                '**/cdk.out/**',
                '**/.turbo/**',
                '**/coverage/**',
                '**/playwright-report/**',
                '**/test-results/**',
                // Workspace-ROOT tool manifests only — see the note above on why this one is not recursive.
                '*.config.js',
                '*.config.cjs',
                '*.config.mjs',
                '*.config.ts',
                '**/*.mjs',
            ],
        },
        eslint.configs.recommended,
        ...tseslint.configs.recommended,
        {
            languageOptions: {
                parserOptions: {
                    project: tsconfigPath,
                    tsconfigRootDir: tsconfigRootDir,
                },
            },
            rules: {
                '@typescript-eslint/no-unused-vars': [
                    'error',
                    {
                        argsIgnorePattern: '^_',
                        varsIgnorePattern: '^_',
                    },
                ],
                curly: ['error', 'all'],
                'padding-line-between-statements': [
                    'error',
                    { blankLine: 'always', prev: 'block-like', next: '*' },
                    { blankLine: 'always', prev: '*', next: 'block-like' },
                    { blankLine: 'always', prev: '*', next: 'return' },
                    { blankLine: 'always', prev: '*', next: 'function' },
                    { blankLine: 'always', prev: 'function', next: '*' },
                ],
            },
        },
        {
            /**
             * Plain-JS sources are parsed WITHOUT a project — and are therefore LINTED rather than skipped.
             *
             * `tseslint.configs.recommended` spreads its `base` block with no `files` restriction, so the
             * TypeScript parser is applied to `.js` as well, and the `project` set above then makes every `.js`
             * file outside a tsconfig a FATAL parse error. Measured when `eslint .` first ran: the 17 k6 load
             * scripts under `packages/services/*\/tests/load/`, which the k6 BINARY (not Node) executes and which
             * no tsconfig covers, plus `metro.config.cjs`.
             *
             * Adding them to `ignores` was the easy answer and the wrong one: they are real code, and
             * `no-unused-vars`, `curly`, `no-irregular-whitespace` and the bracket-notation `process.env` rule
             * all apply to them without needing a type. Clearing `project` costs nothing here because this config
             * enables `recommended`, NOT `recommendedTypeChecked` — no enabled rule asks for type information.
             *
             * ⚠️ MUST come AFTER the block that sets `project`: flat config resolves later matching objects over
             * earlier ones, so an override placed above the block it overrides does nothing.
             */
            files: ['**/*.js', '**/*.cjs', '**/*.jsx'],
            languageOptions: {
                parserOptions: {
                    project: null,
                },
            },
        },
        {
            /**
             * Interpolating a value whose string form is not its meaning. A template literal calls `String()` on
             * whatever it is given, and for an object that is `[object Object]` — which is how a PostgreSQL error
             * reached a deploy log as `master login probe failed: [object Object]`. Both rules need type
             * information, so they apply to TypeScript only (the block above gives plain JS no project).
             */
            files: ['**/*.{ts,tsx,mts,cts}'],
            rules: {
                '@typescript-eslint/restrict-template-expressions': 'error',
                '@typescript-eslint/no-base-to-string': 'error',
            },
        },
        {
            /**
             * A class method passed as a value loses its `this`, so its first field read throws "Cannot read
             * properties of undefined". It typechecks, because TypeScript does not track `this` on a method. Wrap the
             * call in an arrow function, bind the method, or declare `this: void` on a method that uses no `this`.
             */
            files: ['**/*.{ts,tsx,mts,cts}'],
            rules: {
                '@typescript-eslint/unbound-method': 'error',
            },
        },
        {
            /**
             * The Vitest form of the same rule. It reports the same defect and accepts `expect(client.load)` and
             * `vi.mocked(client.load)`, which only inspect a mocked method. A `*.spec.ts` file is Playwright, so it
             * keeps the base rule.
             */
            files: ['**/__tests__/**/*.{ts,tsx}', '**/tests/**/*.{ts,tsx}', '**/*.test.{ts,tsx}'],
            ignores: ['**/*.spec.ts'],
            plugins: { vitest },
            rules: {
                '@typescript-eslint/unbound-method': 'off',
                'vitest/unbound-method': 'error',
            },
        },
        {
            /**
             * A promise whose rejection nobody observes. `no-floating-promises` reports a call whose promise is
             * dropped; `no-misused-promises` reports an async function handed to a slot that expects a void
             * return (an `onClick`, a `forEach` callback), where the rejection is dropped by the CALLER instead;
             * `await-thenable` reports an `await` that waits for nothing. All three need type information, so they
             * apply to TypeScript only.
             *
             * Taken individually rather than as `recommendedTypeChecked`: that preset also enables `no-unsafe-*`
             * and `require-await`, and `require-await` alone measured 503 reports across the tree — nearly all an
             * `async` method satisfying a Promise-returning interface — which would have buried the defects these
             * three find. Every report these three raised when first enabled was fixed, so they land with no
             * baseline.
             */
            files: ['**/*.{ts,tsx,mts,cts}'],
            rules: {
                '@typescript-eslint/no-floating-promises': 'error',
                '@typescript-eslint/no-misused-promises': 'error',
                '@typescript-eslint/await-thenable': 'error',
            },
        },
        {
            /**
             * React's own rules: the Rules of Hooks, exhaustive effect dependencies, and the React Compiler's
             * purity checks — among them `refs` (a ref read or written during render, i.e. state React cannot see),
             * `set-state-in-render`, `set-state-in-effect`, `static-components` (a component type created during
             * render, which remounts its subtree every time) and `globals` (render reassigning an outer binding).
             *
             * Before this block the resolved config for every React package held ZERO `react-hooks` rules, so the
             * repo's "refs are near-forbidden" rule (CLAUDE.md, design-pattern-first §3) was enforced by review
             * alone, and `ed273e20` had to fix render-mutated refs by hand in six components.
             *
             * Applied to `.ts` as well as `.tsx`: a custom hook in a `.ts` file is where a ref-as-state most often
             * hides. The rules key on component and hook NAMES, so non-React packages report nothing.
             *
             * Every rule the preset ships is raised to `error`. The preset leaves three at `warn`
             * (`exhaustive-deps` among them), and every package lints with a bare `eslint .`, so a warning fails
             * nothing and becomes a census nobody gates on.
             */
            files: ['**/*.{ts,tsx,jsx}'],
            plugins: { 'react-hooks': reactHooks },
            rules: Object.fromEntries(Object.keys(reactHooks.configs.recommended.rules).map((rule) => [rule, 'error'])),
        },
        {
            /**
             * Registered with NO rule enabled, so repo lint reports what it always did. The code-quality overlay in CI
             * runs sonarjs; a source comment may now name one of its rules in an `eslint-disable` (a reasoned, single
             * rule exception) instead of failing here with "Definition for rule not found". The version equals the
             * overlay's pin (`sonarjsRegistration.test.js`).
             */
            plugins: { sonarjs },
        },
        ...filenameConventionConfig(namingRegimeForRoot(tsconfigRootDir)),
        {
            // Web/native accessibility PARITY (#123). `accessibilityState` reaches no DOM attribute on
            // react-native-web, so any key of it that lacks a projecting sibling prop is announced on device and
            // silent on the web build. Applied to every JSX file rather than only `*.native.tsx`: the prop is
            // meaningless outside React Native, so the false-positive surface elsewhere is nil, and scoping it
            // by filename would miss shared `.tsx` leaves and mobile screens that carry it. See
            // `nativeA11y.js` for why this is hand-rolled (no published plugin covers it — the obvious
            // candidate closed the request as `not_planned` and peer-caps at ESLint 8).
            files: ['**/*.{tsx,jsx}'],
            plugins: { 'native-a11y': nativeA11yPlugin },
            rules: {
                'native-a11y/accessibility-state-needs-aria-sibling': 'error',
            },
        },
        {
            // §4: a relative path may never leave its own workspace. `eslint-plugin-import-x` was already
            // installed and a declared peer dependency here, but was never REGISTERED — so the rule that
            // encodes the convention has been shipping as prose only.
            //
            // This is the AST-level half of a pair: `turbo boundaries` (the code-quality toolchain's ratchet,
            // run only by the local staff-code-quality GATE — NOT in CI) catches a bare specifier that the
            // manifest does not declare, and this catches the other
            // evasion — reaching into a sibling package by relative path, which needs no declaration at
            // all and therefore slips past the manifest check entirely. Neither rule sees what the other
            // sees.
            //
            // Measured at ZERO violations across the tree before being enabled, so it lands as a pure
            // ratchet with no baseline. (A grep for `../../../` is NOT how you measure this: 215 such
            // imports exist and every one is intra-package, which the rule correctly permits — it flags
            // only relative paths that resolve into a DIFFERENT package.)
            plugins: { 'import-x': importX },
            settings: {
                // WITHOUT a resolver the rule is a NO-OP: import-x cannot map the specifier to a target
                // package.json, so it bails silently and every violation passes. Verified by mutation —
                // a genuine cross-package relative import produced zero output until this was added.
                // `createNodeResolver` ships inside import-x v4, so this needs no extra dependency.
                'import-x/resolver-next': [
                    importX.createNodeResolver({
                        extensionAlias: { '.js': ['.ts', '.tsx', '.js'], '.jsx': ['.tsx', '.jsx'] },
                        extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
                    }),
                ],
            },
            rules: {
                'import-x/no-relative-packages': 'error',
            },
        },
        ...appServiceTypeOnlyConfig(tsconfigRootDir),
        ...imageRuntimeDependenciesConfig(tsconfigRootDir),
        {
            /**
             * The k6 load tier runs in the k6 BINARY's own JS runtime, not Node, so its four injected globals
             * exist in no `globals` package: `__ENV` (the CLI's `-e` map), `__VU` / `__ITER` (the virtual-user and
             * iteration counters) and `open()` (k6's synchronous init-context file read).
             *
             * Declared rather than silenced: measured at 79 `no-undef` errors across the three services' load
             * tiers the first time those files were linted, and every one was this. Turning `no-undef` off for the
             * directory instead would also stop it catching a genuine typo, which is the only reason to run it.
             *
             * Scoped by PATH because that is where the k6 tier lives: `docs/CODING_STANDARDS.md` §7 puts each
             * service's scripts under `tests/load/`, and the shared harness's own k6 modules sit in
             * `packages/tools/loadtest/k6/`. Those are the only places these globals are legitimate.
             */
            files: ['**/tests/load/**/*.js', '**/k6/**/*.js'],
            languageOptions: {
                globals: {
                    __ENV: 'readonly',
                    __ITER: 'readonly',
                    __VU: 'readonly',
                    open: 'readonly',
                },
            },
            rules: {
                /**
                 * ⛔ A MODULE-SCOPE USE-BEFORE-DECLARE IS FATAL HERE, AND ONLY HERE IS IT INVISIBLE.
                 *
                 * These files are executed by the k6 binary and by nothing else: no typecheck reads them, no
                 * unit tier imports them, and the only thing that runs them is a deployed load run costing
                 * ~20 minutes of sandbox. So a temporal-dead-zone reference — a `const` read above its own
                 * declaration — surfaces as `ReferenceError: Cannot access a variable before initialization`
                 * at INIT, killing every scenario in the tier, and it surfaces there first.
                 *
                 * ⚠️ MEASURED: moving one `export const` below its readers took all eight recipe scenarios
                 * down on both profiles, and lint, typecheck and a source-reading guard were all green over
                 * it. This rule reports it in milliseconds.
                 *
                 * `functions: false` because function declarations ARE hoisted and calling one above its
                 * definition is both legal and idiomatic; `classes: false` for the same reason the repo does
                 * not otherwise forbid it. Only `variables` is a real runtime hazard, and the k6 tier is
                 * clean under it today.
                 */
                'no-use-before-define': ['error', { variables: true, functions: false, classes: false }],
            },
        },
        {
            files: ['**/__tests__/**/*.ts', '**/*.test.ts'],
            rules: {
                '@typescript-eslint/no-explicit-any': 'off',
                '@typescript-eslint/no-non-null-assertion': 'off',
            },
        },
        {
            rules: {
                'no-restricted-imports': restrictedImportsRule(),
                'no-restricted-syntax': [
                    'error',
                    {
                        selector: 'ImportDeclaration[source.value=/\\.tsx?$/]',
                        message:
                            'Do not use .ts or .tsx extensions in import paths. Use .js or .jsx extensions instead.',
                    },
                    {
                        // CODING_STANDARDS: environment variables are read with BRACKET notation. The rule was
                        // prose only, so it drifted — 47 dot-access sites had accumulated across tests, CDK
                        // entry points and config modules with nothing to catch them.
                        //
                        // Worth enforcing rather than relaxing: under TypeScript's
                        // `noPropertyAccessFromIndexSignature`, `process.env.FOO` is a type error while
                        // `process.env['FOO']` is not, so bracket access is what keeps the index-signature
                        // discipline honest — and it makes every environment read greppable as ONE shape,
                        // which matters for a repo whose worst outages have all been misconfiguration.
                        //
                        // The one real exception (bundler inlining in a frontend `runtimeEnv` map) is granted
                        // by PATH in the final config object below, not by an inline disable.
                        selector:
                            "MemberExpression[computed=false][object.type='MemberExpression'][object.object.name='process'][object.property.name='env']",
                        message:
                            "Read environment variables with bracket notation: process.env['KEY'], not process.env.KEY (CODING_STANDARDS). The sole exception is a bundler-inlined `runtimeEnv` map in a frontend src/config/env.ts, allowed by path in the shared ESLint config.",
                    },
                    {
                        // `sql.raw` SPLICES ITS ARGUMENT INTO THE STATEMENT TEXT, bypassing parameterisation by
                        // design — so the value's provenance is the only thing between it and SQL injection.
                        //
                        // Banned outright rather than reviewed case-by-case, because the audit that motivated
                        // this found the repo's three `sql.raw` sites were all safe *by virtue of their
                        // callers* (each argument was a module constant or a construction default), with
                        // nothing in the build that would notice when a later refactor turned one of those
                        // constants into a request value. Safety that has to be re-derived by hand on every
                        // future edit is not safety. All three were rewritten to bound parameters — an interval
                        // as `${VALUE}::interval`, a row cap as `LIMIT ${value}` — which is both injection-proof
                        // AND fails closed on a malformed value (Postgres rejects the cast) instead of
                        // executing it. That left ZERO call sites, so this rule costs nothing to keep.
                        //
                        // The parameterising `sql` tag and its `${}` interpolations are untouched: those ARE
                        // the correct form, and every DAL should keep using them.
                        selector:
                            "CallExpression[callee.type='MemberExpression'][callee.object.name='sql'][callee.property.name='raw']",
                        message:
                            'Do not use sql.raw() — it splices its argument into the statement text and bypasses parameterisation. Use a bound parameter instead: `${value}` for a LIMIT/OFFSET, `${value}::interval` for an interval. If an identifier really must be dynamic, map it through a hard-coded allow-list first.',
                    },
                ],
            },
        },
        {
            /**
             * The ONE exception to bracket-notation environment reads, granted by path so it stays visible and
             * bounded instead of being disabled inline at each site.
             *
             * Next and Metro inline `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*` at BUILD time by substituting a literal
             * `process.env.X` member expression. A computed lookup (`process.env['X']`) is NOT substituted, so
             * bracket notation in these `runtimeEnv` maps compiles to `undefined` in the browser — the variable
             * silently vanishes from the shipped bundle. That is the very silent-misconfiguration class these
             * modules exist to prevent, so here the convention yields to the bundler.
             *
             * Scoped to the config modules themselves. Everywhere else in the frontend packages — components,
             * hooks, tests, scripts — the rule still applies, because nothing else is read through inlining.
             *
             * ⚠️ MUST remain the LAST object in this array. Flat config resolves later matching objects over
             * earlier ones, so an exception placed above the object that defines the rule is silently
             * overridden. That happened on the first attempt here, and an automated fix then rewrote these
             * exact files and broke inlining — caught only by reading the diff.
             */
            files: ['**/src/config/env.ts'],
            rules: {
                'no-restricted-syntax': [
                    'error',
                    {
                        selector: 'ImportDeclaration[source.value=/\\.tsx?$/]',
                        message:
                            'Do not use .ts or .tsx extensions in import paths. Use .js or .jsx extensions instead.',
                    },
                ],
            },
        },
    ];
}

export default createConfig;
