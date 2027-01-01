FROM node:24-slim

RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY node_modules ./node_modules
# ⛔ There is deliberately NO `COPY packages/services/recipe-service/node_modules` here, and re-adding one breaks
# the build. npm workspaces hoist to the ROOT `node_modules` (copied above); a workspace gets its own
# directory only when a version conflict blocks hoisting, so its existence was never a property of this
# service. `c90098ff` aligned `@types/node` across workspaces on 2026-08-27, the last conflict vanished,
# `npm ci` stopped creating the directory, and every deploy failed with:
#     ERROR: failed to compute cache key: "/packages/services/recipe-service/node_modules": not found
# It copied nothing either way: the only entries that directory EVER held were `@types/node` and
# `undici-types`, both dev-only, and the pipeline runs `npm prune --omit=dev` BEFORE this build — so the
# line was copying an empty directory. Asserted by
# `packages/tools/repoGuards/__tests__/serviceImageWorkspaceModules.test.ts`, which permits the COPY again if
# a runtime dependency is ever genuinely pinned into a workspace.
COPY packages/services/recipe-service/prod.package.json ./packages/services/recipe-service/package.json
COPY packages/services/recipe-service/dist ./packages/services/recipe-service/dist
# Shared @kitchensink runtime deps. The root node_modules symlinks (@kitchensink/recipe-core,
# @kitchensink/food-service-client, @kitchensink/clerk-verify, @kitchensink/schema-recipe) resolve to these
# paths, so each package's built dist + a dist-pointing prod.package.json must exist in the image or the
# bare-specifier imports crash-loop at boot. The committed package.json exports ./src for fresh consumers;
# the image copies prod.package.json (which exports ./dist) over it instead.
#
# @kitchensink/schema-recipe is a RUNTIME dep, not a build-time one: `main.ts` imports its `CONTRACT_HASH`
# for the drift-layer-3 boot assertion (CODING_STANDARDS §15.2.5). Omitting it here would turn a gate that
# refuses to start on contract skew into a container that cannot start AT ALL — the exact failure the
# assertion is supposed to prevent, arriving for the wrong reason.
COPY packages/shared/recipe-core/prod.package.json ./packages/shared/recipe-core/package.json
COPY packages/shared/recipe-core/dist ./packages/shared/recipe-core/dist
# Unicode's tables for the word rules; no dependency of its own at runtime.
COPY packages/shared/wording-fingerprint/prod.package.json ./packages/shared/wording-fingerprint/package.json
COPY packages/shared/wording-fingerprint/dist ./packages/shared/wording-fingerprint/dist
COPY packages/clients/food-service/prod.package.json ./packages/clients/food-service/package.json
COPY packages/clients/food-service/dist ./packages/clients/food-service/dist
# TRANSITIVE, and it WILL look redundant — it is not. This service does not import @kitchensink/schema-food
# itself; @kitchensink/food-service-client does, and only since it began reading that package's CONTRACT_HASH
# as a VALUE for the drift-layer-3 skew comparison (CODING_STANDARDS §15.2.5). Before that the import was
# `import type` only, so it erased at compile time and the image never needed the package on disk. The moment it
# became a runtime import, omitting this COPY turned a diagnostic WARNING into `ERR_MODULE_NOT_FOUND` at boot —
# a crash-loop caused by the feature meant to report drift. serviceDockerfileDeps.test.ts now walks the
# TRANSITIVE @kitchensink closure precisely so this class cannot return.
COPY packages/schemas/food/prod.package.json ./packages/schemas/food/package.json
COPY packages/schemas/food/dist ./packages/schemas/food/dist
# TRANSITIVE too, for the same reason: @kitchensink/food-service-client reads every response's `Retry-After` with it.
COPY packages/shared/retry-after/prod.package.json ./packages/shared/retry-after/package.json
COPY packages/shared/retry-after/dist ./packages/shared/retry-after/dist
# Shared @kitchensink/metric-dimensions — the `Stage` dimension every custom metric is emitted under and every alarm
# selects (ADR-0062). A runtime import on the metric-emitting path, so a missing dist here fails the first line emitted.
COPY packages/shared/metric-dimensions/prod.package.json ./packages/shared/metric-dimensions/package.json
COPY packages/shared/metric-dimensions/dist ./packages/shared/metric-dimensions/dist
COPY packages/shared/clerk-verify/prod.package.json ./packages/shared/clerk-verify/package.json
COPY packages/shared/clerk-verify/dist ./packages/shared/clerk-verify/dist
COPY packages/shared/identity-core/prod.package.json ./packages/shared/identity-core/package.json
COPY packages/shared/identity-core/dist ./packages/shared/identity-core/dist
# Shared @kitchensink/wording-fingerprint: the import module reads the fingerprint keyring with its parser, so without
# it the service dies at the import, before any catch.
COPY packages/shared/wording-fingerprint/prod.package.json ./packages/shared/wording-fingerprint/package.json
COPY packages/shared/wording-fingerprint/dist ./packages/shared/wording-fingerprint/dist
COPY packages/schemas/recipe/prod.package.json ./packages/schemas/recipe/package.json
COPY packages/schemas/recipe/dist ./packages/schemas/recipe/dist

# Shared @kitchensink/nest-error-envelope — the ONE Nest->{ code, message, details? } normalization every
# service's ApiExceptionFilter runs (it replaced ~100 lines copied into each of the three). Same pattern as the
# shared leaves above: the root node_modules symlink resolves to this path, so its built dist + dist-pointing
# prod manifest must be in the image or the bare-specifier import from common/filters crash-loops at boot with
# ERR_MODULE_NOT_FOUND -- and it is on the request-failure path, so the first thing it would break is the
# ability to report anything.
COPY packages/shared/nest-error-envelope/prod.package.json ./packages/shared/nest-error-envelope/package.json
COPY packages/shared/nest-error-envelope/dist ./packages/shared/nest-error-envelope/dist
# Shared @kitchensink/nest-http-setup — the ONE ordered JSON-body setup (CORS, parser, refusal strip link) every
# service's `config/httpSetup.ts` builds on. Same pattern as the leaves above: without its built dist and
# dist-pointing prod manifest the bare-specifier import crash-loops at boot with ERR_MODULE_NOT_FOUND.
COPY packages/shared/nest-http-setup/prod.package.json ./packages/shared/nest-http-setup/package.json
COPY packages/shared/nest-http-setup/dist ./packages/shared/nest-http-setup/dist

# Shared @kitchensink/rds-iam-auth — the ONE RDS-IAM pool config (signer, per-connection token function, TLS)
# every service's pool is built from. Same pattern as the shared leaves above: the root node_modules symlink
# resolves here, so without its built dist + dist-pointing prod manifest the database module crash-loops at
# boot with ERR_MODULE_NOT_FOUND before a single connection is attempted.
COPY packages/shared/rds-iam-auth/prod.package.json ./packages/shared/rds-iam-auth/package.json
COPY packages/shared/rds-iam-auth/dist ./packages/shared/rds-iam-auth/dist

# Shared @kitchensink/db-schema-guard — the boot-time schema-currency check (`main.ts` calls it before
# `listen`), and the one apply engine the migration runner Lambda shares. Same pattern as the shared leaves
# above: the root node_modules symlink resolves to this path, so its built dist + dist-pointing prod manifest
# must be in the image or the bare-specifier import crash-loops at boot.
COPY packages/shared/db-schema-guard/prod.package.json ./packages/shared/db-schema-guard/package.json
COPY packages/shared/db-schema-guard/dist ./packages/shared/db-schema-guard/dist

# Shared @kitchensink/observability-scrubbers — the ONE denylist of what may leave a host (plan U16/U22).
# `instrument.ts` imports it before the app loads, so a missing dist here is a boot failure rather than a
# degraded one: `node --import` resolves it at startup, not lazily.
COPY packages/shared/observability-scrubbers/prod.package.json ./packages/shared/observability-scrubbers/package.json
COPY packages/shared/observability-scrubbers/dist ./packages/shared/observability-scrubbers/dist

# Shared @kitchensink/service-logging — WHERE A LOG LINE GOES (plan U22a step 2). `main.ts` imports
# `NestRoutedLogger` and hands it to `NestFactory.create`, so a missing dist here is a boot failure rather
# than a degraded one — and a degraded one would be worse, because the symptom of this package being absent
# is silence, which reads exactly like a healthy quiet service.
COPY packages/shared/service-logging/prod.package.json ./packages/shared/service-logging/package.json
COPY packages/shared/service-logging/dist ./packages/shared/service-logging/dist

# ⛔ THIS RELEASE'S ORDERED `.sql`, copied to the place the compiled `schemaCurrency.js` resolves as its
# own SIBLING. This build emits `dist/src/**` (the CMD above runs `dist/src/main.js`), so the compiled module
# and its migrations sit at the same relative offset as the source pair — ONE path is correct both from
# source and inside the image, with no probing and no branch that is only ever exercised in one of the two. Without it the boot check reports
# a packaging fault on every start (and, under `SCHEMA_CURRENCY_MODE=enforce`, refuses).
COPY packages/services/recipe-service/src/database/migrations ./packages/services/recipe-service/dist/src/database/migrations

EXPOSE 3000

# WORKDIR the recipe package so the ECS task command (`node dist/src/main.js`) resolves; bare
# @kitchensink/* specifiers still resolve via the copied root node_modules symlinks.
WORKDIR /app/packages/services/recipe-service

# ⛔ `--import` LOADS SENTRY BEFORE ANYTHING ELSE (plan U17). `@sentry/nestjs` instruments modules by
# patching them as they load, so anything imported before `instrument.js` is never instrumented —
# importing Sentry first inside `main.ts` still loses everything the framework loaded on the way in.
CMD ["node", "--import", "./dist/src/instrument.js", "dist/src/main.js"]
