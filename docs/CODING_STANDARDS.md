# Coding Standards

Tactical conventions for the KitchenSink monorepo. This document is the authoritative
reference for day-to-day coding decisions. The [Constitution](../.specify/memory/constitution.md)
summarises the principles. Its Governance section sets the order of authority: the owner's dated
rulings first, then CLAUDE.md, the ADRs and this document together.

**Version**: 1.9.0 | **Created**: 2026-04-19 | **Last Updated**: 2026-10-31

> **1.9.0** — **§3 and §10 now match §4's barrel directive** (owner, 2026-10-31). §3's example tree
> no longer shows an `index.ts` barrel, and its fixed component folder layout (`types.ts`, `styles.ts`,
> `index.ts`) is gone: no `styles.ts` existed in the tree, and the owner ruled there is no fixed layout.
> §10 no longer says to put barrels "at module boundaries"; a barrel exists only as a `package.json`
> `exports` target. The header now defers to the Constitution's Governance order (Constitution 2.0.0).

> **1.8.0** — **§8 gains the `{@link}` resolution rule** and **§9 gains the static-analysis coverage rule**, both
> now mechanically enforced. A link must reach a declaration or be written in backticks; the obvious alternative
> is forbidden with its measured reason, because an import added purely for a docstring passes `tsc` (JSDoc
> counts as a use for `noUnusedLocals`) and then fails `@typescript-eslint/no-unused-vars`, which has no JSDoc
> awareness. The gate parses comments, so writing the literal opener in prose reports your own explanation — it
> did, on the gate's own module. Coverage now spans `.js`/`.jsx`/`.mjs`/`.cjs` as well: the first version was
> `.ts`/`.tsx` only, which left six links in five files unchecked, and all six already resolved, so extending the
> subject was free. §9's rule is written down because it was previously encoded only in tooling: measured across
> 1782 tracked sources, **140 were in no typecheck project and 551 were linted by nothing** — including all 62
> conformance suites and three deployed Lambda handlers in `packages/infra/global`. Every `lint` script is now
> the bare `eslint .`, since a glob is a claim about a file tree that only the tree can settle.

> **1.7.0** — **§8 rewritten** to be information-bearing rather than positional, by OWNER RULING 2026-08-12
> ("don't comment on things that are self explanatory; if a variable isn't self explanatory it needs a good name").
> "Every exported symbol MUST have a JSDoc block" mandated exactly the noise that ruling forbids — a
> `/** Max length of a recipe title. */` over `MAX_RECIPE_TITLE_LENGTH = 200` — and floored a constants module at a
> ~1:1 comment-to-code ratio however much of it was restatement. A block is now required where it carries what the
> name does not; an exported constant whose name states its meaning takes none; and the ceilings are written down
> (≤25-line file header, no docstring longer than its body, no historical narration, no near-duplicate comments in
> one block). Measured driver: 58.9% of the production source lines added by the code-quality PR were comments
> (12,752 comment / 8,882 code). A `z.infer` alias beside its authoring schema is named as taking no block,
> because that pairing is how every service-owned contract is written (§15.2) and the schema is the one
> authoritative description. No gate enforced the old rule — no `eslint-plugin-jsdoc`, no conformance test — so
> this is prose-for-prose, and a future gate must encode the new shape rather than symbol presence.

> **1.6.0** — **§16 added**: persistent-schema and task-identifier uniqueness. A table name has exactly ONE
> declarer (across features, between a feature and shipped code, and between two shipped packages — including
> across different logical databases), a spec declares a table by writing fenced DDL rather than prose, an
> unshipped feature must not `CREATE TABLE` a name that already ships, and a `tasks.md` defines each task ID once.
> Written because feature 010 planned a `webhook_events` table that already ships for Clerk/svix dedup with a
> disjoint column set (resolved by ADR-0018 — one dedup table per sender), feature 011 planned a second
> `recipe_versions` while the recipe service already ships one, and feature 007 defined eight task IDs twice.
> §16.3 requires the gates to **parse rather than grep** and to **discover rather than enumerate**, with the four
> measured reasons tabulated, and makes an exemption's `why` mandatory and its owner set exact.

> **1.5.0** — **§15.5 added**, making §15.2/§15.4 binding on code that does not exist yet and deciding the
> **failure** side of the boundary parse. A new service owes its authored zod, `contract:generate`, a committed
> schema package with a derived `openapi.yaml`, a `CONTRACT_HASH` boot assertion, **`nestjs-zod`'s**
> `ZodValidationPipe`, `z.strictObject()` and validated non-HTTP ingress **from its first commit**; a new client
> owes zero wire types, receipt validation, outbound validation against the callee's zod, and a contract-skew
> guard. Every conformance gate must **discover** its subjects from the filesystem — a hardcoded list is the
> defect. **§15.5.2 closes GR-016 OPEN-GR-016-B** (`z.strictObject()` is the default for mutating bodies) and
> **§15.5.3 closes OPEN-GR-016-A** (the storage floor is a per-service parity test — and the mechanism,
> `@kitchensink/contract-gen`'s `auditStorageCapacity`, is **already wired in all three services**, exhaustive
> over bounded columns in both directions).
> **§15.5.4**: one rejection path, one shape, one `reason`, one counter, one alarm — with the response **status
> derived from the `reason` by a single complete lookup**, because "would a redelivery ever succeed?" genuinely
> differs: a **shape** failure behind a valid signature answers **`2xx`** (svix/Stripe retry on any non-2xx, and
> a body that cannot parse never will), while a **signature** failure answers **non-2xx** (it may be OUR stale
> secret, and the sender's retry is the recovery — answering `2xx` there discarded a real `user.created` once
> already). A rejected event is never written as a row. **§15.5.5**: no sentinel identifiers, id required
> except on create/upsert. **§15.5.6**: where two principals are asserted, require both and reject on mismatch.
> Also corrected §15.4(5), which still described the `strictObject` default as OPEN. Portfolio rules: GR-017 –
> GR-020.

> **1.4.0** — **§15.4 Input validation** added: one boundary parse per service against the service's own
> authored zod (one mechanism, one `400` path), extended to queue/event consumers and webhooks (a signature
> proves origin, not shape), with the **database schema as the validation FLOOR** — asserted, never derived
> from drizzle. Records the `createZodDto`-under-Nest's-own-`ValidationPipe` trap, `z.object` vs
> `z.strictObject`, the `sql.raw()` prohibition, and the **deliberate deferral of response validation**.
> Portfolio rule: `specs/governance-rules.md` GR-016. (§15 itself landed 2026-08-11 without a version bump.)

> **1.3.0** — corrected §1a/§1b test-file rows and rewrote §7 Test File Location against the actual repo
> layout (both regimes, the reserved `.spec` suffix, Maestro/k6 homes). 61 test files were migrated to the
> single vitest `.test.ts` suffix on 2026-08-02, so the suffix rule now holds repo-wide; the integration
> **directory** stays a SHOULD because two shapes legitimately coexist. Also corrected §4 Extensions,
> which prescribed a relative-import extension the compiler rejects (`error TS5097`).

---

## 1. File Naming

> **Enforced, not advisory.** File names are checked in CI by `eslint-plugin-check-file`
> (see `packages/tools/eslint`). A non-conforming name FAILS lint. ESLint sees only JS/TS and checks only the
> first segment of a name, so `packages/tools/repoGuards/__tests__/fileNameConvention.test.ts` holds EVERY tracked
> file — scripts, workflows, Maestro flows, JSON, docs — and every segment of its name to the same rule.
>
> **Two names in one directory must differ by more than case** once the extension and any platform suffix are
> removed. On macOS and Windows `foo.ts` and `Foo.tsx` are ONE module, and an import binds whichever the resolver
> tries first, so a pure module beside a component takes a role suffix (`shortlistPanel.model.ts` beside
> `ShortlistPanel.tsx`). Linux CI cannot see this collision; `caseInsensitivePathCollisions.test.ts` holds it.

## ⛔ ONE regime, every package. NO HYPHENS IN FILE NAMES.

**`camelCase` for everything, except `PascalCase` when the file's subject is a class or a React
component.** This applies to **every** package — services, apps, shared libraries, clients, infra,
tools. There is no backend exception, no frontend exception, and no ecosystem carve-out.

**Hyphens and underscores are PROHIBITED in file names**, with only the three exception classes listed
below. Kebab-case is not an alternative convention here; it is a violation.

| Context                             | Convention                                      | Example                                                                |
| ----------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| Module / util / hook / type / const | `camelCase.ts`                                  | `authState.ts`, `useUserProfile.ts`, `recipeVisibility.ts`             |
| Class (any kind)                    | `PascalCase.ts`                                 | `RecipeRepository.ts`, `FoodEventEmitter.ts`                           |
| React component                     | `PascalCase.tsx`                                | `RecipeCard.tsx`, `AccountStateGate.tsx`                               |
| NestJS provider / injectable        | `camelCase.<role>.ts` or `PascalCase.<role>.ts` | `recipes.service.ts`, `clerkAuth.service.ts`, `apiException.filter.ts` |
| Mobile (Expo/RN) variant            | `<source>.native.ts(x)`                         | `RecipeCard.native.tsx`, `storage.native.ts`                           |
| Unit / component test               | `<source>.test.ts(x)`                           | `authState.test.ts`, `RecipeCard.test.tsx`                             |
| Integration test                    | `<name>.integration.test.ts(x)`                 | `createUserFlow.integration.test.ts`                                   |
| E2E test (vitest)                   | `<name>.e2e.test.ts` in `tests/e2e/`            | `usersValidation.e2e.test.ts`                                          |
| E2E (Playwright)                    | `<feature>.spec.ts` in `tests/e2e/`             | `signIn.spec.ts`                                                       |

The dot-separated role suffix (`.service`, `.controller`, `.filter`, `.dao`, …) is **retained** for
NestJS providers — it is a _dot_, never a hyphen. `clerkAuth.service.ts` is wrong;
`clerkAuth.service.ts` is right.

> **⛔ Why this section is emphatic.** A prior revision of this document split §1 into a "backend
> (kebab)" regime and a "frontend (camelCase)" regime, justified as framework-idiomatic for NestJS.
> The linter implemented that split faithfully. The result: **505 hyphenated files passed lint and read
> as compliant**, and every audit run against the standard reported clean, because the standard, the
> linter and the audits were mutually consistent and all wrong. NestJS does **not** require kebab file
> names — it resolves modules through imports, not filenames. Do not reintroduce a per-package regime.

### The only three exception classes

1. **Names a library or framework resolves BY FILENAME** (allowed, not renameable) — and only where the tool
   genuinely offers no hyphen-free spelling: Next.js special files (`not-found.tsx`, `global-error.tsx`,
   `instrumentation-client.ts`, `next-env.d.ts`); Expo Router route files (`_layout.tsx`, `+*.tsx`,
   `[param].tsx` — none is tracked today, so the guard carries no mandate for them until one lands, because a
   mandate that excuses nothing fails); `package-lock.json`; husky hook scripts, which must carry the git hook name
   (`.husky/pre-commit`); `nest-cli.json`, the only spellings the Nest CLI discovers being `nest-cli.json` and
   `.nest-cli.json`; and the Spec Kit tree (`.specify/` and the
   `.forge-status.yml` / `sync-report.json` files left in older feature directories). "The tool's default is hyphenated" is
   NOT this class when the tool also accepts another name — `docker-compose.yml` is `compose.yml`,
   `lint-staged.config.js` is `.lintstagedrc.js`, and Playwright's hyphenated baseline names are overridden
   by `expect.toHaveScreenshot.pathTemplate`.
2. **Persisted identifiers**: SQL migrations under `**/database/migrations/**` and `**/db/migrations/**`
   (e.g. `0005_identity_reset.sql`). `@kitchensink/db-schema-guard`'s `applyMigrations` records each one in
   every deployed database's `schema_migrations` ledger **by filename**, with no checksum — renaming one
   re-applies it against every live database.
3. **Exempt by owner ruling (2026-09-13): GitHub workflow files and markdown files.** Every `*.md` file,
   anywhere, and every workflow directly under `.github/workflows/`. This is a POLICY exemption, not a tool
   requirement — a workflow's name is not resolved by GitHub, and a markdown file's is not resolved by
   anything — so it is recorded as the owner's ruling rather than dressed up as a mandate. A markdown file
   _named_ freely still has to keep every path it cites _correct_.

`packages/tools/repoGuards/__tests__/fileNameConvention.test.ts` carries classes 1 and 2 as `MANDATED` (each
entry naming the tool and its evidence) and class 3 as `EXEMPT_BY_OWNER_RULING`. Nothing else is exempt, and
there is no legacy allow-list.

## One file, one thing

> **Enforced, not advisory.** The class/component half is checked in CI by
> `packages/tools/repoGuards/__tests__/oneFileOneThing.test.ts`, which parses every tracked source with the
> TypeScript AST and fails a file exporting more than one class or more than one React component. The
> tree carries **no pending violations**: the nine god files the gate was born recording have been split.
> The 17 files still listed there are the **ruled exemptions** below, each pinned to its **exact** export
> counts with a written reason, so a new violation fails and a ruled file may not grow. Core ESLint's
> `max-classes-per-file` is deliberately not what runs: it counts private classes too, says nothing about
> components, and cannot express a reason — only a count — for the shapes that are ruled acceptable.

**A file does exactly ONE thing.** One class, or one component, or one cohesive piece of
functionality — never a mix, never several.

- **One class per file.** A second exported class means a second file, even a small one.
- **One React component per file.**
- **No god files.** If a file needs "and" to describe it — an emitter _and_ a console fake _and_
  builder functions _and_ constants _and_ eight interfaces — it is several files wearing one name.
- **The filename names the thing.** `FoodEventEmitter.ts` exports `FoodEventEmitter` and nothing that
  isn't part of it. Types that exist solely to describe that class's inputs/outputs may live beside it;
  an unrelated implementation may not.
- Files should be **as simple as possible** and have **one purpose**.
- Barrel `index.ts` files MUST contain only named re-exports. No logic, no side effects.
  **`export *` is NOT a named re-export** and is therefore prohibited: it makes a package's public API
  implicit, re-exports internals by accident, and defeats tree-shaking. List the names.

### What counts as "one thing" — rulings (2026-08-15)

"One class per file" is the rule; these four shapes are **cohesive units** where the class count is
incidental, and are **exempt**. An exempt file must contain that unit and **nothing else** — the
exemption covers the shape, not the file. That qualifier does real work: `authState.ts` looked like an
error taxonomy and was not — it was a state module that happened to declare two error classes, so the
errors moved to `authState.errors.ts` and the state model stayed put.

| Shape                                           | Ruling        | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Error taxonomy** (`errors.ts`, `*.errors.ts`) | **One thing** | The unit is "the errors this boundary can raise". They share a base, are imported together, and are exhaustively matched together. Splitting 11 classes into 11 files makes the surface harder to read and use, with no isolation gained.                                                                                                                                                                                                                                           |
| **Icon set** (`icons.tsx`)                      | **One thing** | The unit is "the glyphs this surface draws". Each is a few lines of path data with no behaviour and no independent lifecycle.                                                                                                                                                                                                                                                                                                                                                       |
| **Test double** mirroring a subject             | **One thing** | A double must present its subject's surface to be substitutable. Splitting it makes the fake harder to use than the real thing, which is how doubles drift out of sync.                                                                                                                                                                                                                                                                                                             |
| **NestJS zod-DTO adapter** (`*.dto.ts`)         | **One thing** | Only when every class is an EMPTY-BODIED `createZodDto(...)` extension. Such a class holds no knowledge — the authored zod (§15.2 / ADR-0014) does — it is only the runtime metatype Nest resolves a validator from. Splitting yields N files of one `extends` clause each, at a granularity that competes with the `*.schema.ts` files they mirror. A class that grows a BODY (constructor, method, `class-validator` decorator, hand-written field) leaves this shape and splits. |

Everything else splits. In particular a file mixing an implementation with an unrelated second
implementation is **never** one thing — `FoodEventEmitter` plus `ConsoleEventBus` is two, regardless of
how small the second is. (That worked example is now history: `FoodEventEmitter.ts` was split into the
`eventBus.ts` port, the `ConsoleEventBus.ts` adapter, and the emitter itself.)

The gate pins each exempt file to an **exact** count, so an exempted file that grows still fails.

- The `.mobile.ts` / `.mobile.tsx` suffix is **prohibited**. Use `.native.ts(x)` —
  see [§14 Cross-Platform File Conventions](#14-cross-platform-file-conventions).

Directories, and the reason `.test` (not `.spec`) is the vitest suffix, are in
[§7 Test File Location](#test-file-location). Integration and E2E tests are wired into their own
vitest configs and MUST NOT run in the default `test` task.

---

## 2. Function Purity

Functions MUST be pure unless they perform I/O, mutations, or external calls.
This is not a preference — it is a requirement. Violations MUST be caught in code review.

```typescript
// Good — pure function
function calculateNutrition(ingredients: Ingredient[]): NutritionSummary {
    return ingredients.reduce(
        (totals, item) => ({
            calories: totals.calories + item.calories,
            protein: totals.protein + item.protein,
        }),
        { calories: 0, protein: 0 },
    );
}

// Bad — side effect (mutates external state)
let totalCalories = 0;
function addCalories(ingredient: Ingredient): void {
    totalCalories += ingredient.calories;
}
```

### Impure Function Isolation

When side effects are necessary (I/O, database, external APIs), isolate them and
document with a `@sideEffect` JSDoc tag:

```typescript
/**
 * Uploads a recipe photo to the CDN.
 *
 * @param recipeId - The recipe to attach the photo to.
 * @param file - The image file buffer.
 * @returns The public URL of the uploaded photo.
 * @sideEffect Writes to S3 via the CDN upload API.
 */
async function uploadRecipePhoto(recipeId: string, file: Buffer): Promise<string> {
    // implementation
}
```

Push side effects to the boundary of the call stack (handlers, controllers, entry points).
Compose pure functions for all transformations and business logic.

### ⛔ Every style keeps its own rules (absolute law)

Owner ruling, 2026-12-06: "We can mix styles - I.e. have functional and OO in a module or package, if that's what you're asking? We just can't have it where if something should have been functional but instead it's a dirty function that violates pure functional programming. The same goes for any architectural style."

**The rule.** Mixing styles is allowed: one module or package may hold functional and object-oriented code. Code that breaks the style it belongs to is banned.

- **Functional.** A function that is meant to be pure (not tagged `@sideEffect`: a selector, reducer, policy, mapper, formatter, render component, the pure part of a hook) has no side effect. It does no I/O, mutates neither its inputs nor module or global state, and reads no hidden changing input (clock, random, environment, a mutable module variable). The same inputs give the same output. A function that must do any of these is impure by design and says so with `@sideEffect`. A "dirty" function presented as pure is the violation.
- **Object-oriented.** A class owns its state. Its state changes only through its own methods; no outside code writes its fields; no class is a mutable bag that callers reach into.
- **Reactive (React).** Render is pure (no effect, fetch, mutation or subscription during render); state is replaced, never mutated in place; side effects live in handlers or effects.
- **Any other architectural style** the code uses is held to that style's own rules in the same way.

A row names a tool only for what that tool checks. `react-hooks/purity` flags known impure calls (`Date.now`, `Math.random`, `performance.now`) and `react-hooks/globals` flags writes to globals. Neither sees a read of `process.env` or of a mutable module variable, and no rule sees a subscription made during render.

| Rule                                                                                          | Checked by                                                                              |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Render and hooks call no clock or random source                                               | `react-hooks/purity` (components and hooks only)                                        |
| Render and hooks write no global                                                              | `react-hooks/globals` (components and hooks only)                                       |
| Render and hooks read no other hidden changing input (environment, a mutable module variable) | review item                                                                             |
| Components and hooks do not mutate props, state or hook arguments                             | `react-hooks/immutability`                                                              |
| No state write during render                                                                  | `react-hooks/set-state-in-render`                                                       |
| No ref read or write during render                                                            | `react-hooks/refs`                                                                      |
| No component defined inside render                                                            | `react-hooks/static-components`                                                         |
| No subscription, fetch or mutation during render                                              | review item                                                                             |
| State replaced, never mutated                                                                 | `react-hooks/immutability`                                                              |
| A non-React pure function does no I/O and reads no hidden input                               | review item (`@sideEffect` is a declaration nothing checks mechanically)                |
| A non-React function does not mutate its inputs                                               | TypeScript `readonly` where declared; otherwise a review item                           |
| A class's fields are written only by its own methods                                          | TypeScript `private` / `#` / `readonly` where declared; declaring them is a review item |
| Side effects live in handlers or effects                                                      | review item (§11.0 for fetches)                                                         |

Owner law 2026-12-06. Checked by the tools in the table; every other row is enforced in review.

---

## 3. Folder Structure

Organize by feature domain, not by generic type.

```
src/
  recipes/              # Feature domain
    recipeService.ts
    recipeService.test.ts
    parseIngredient.ts
    RecipeCard.tsx
    types.ts
  ingredients/
    ...
  photos/
    ...
  common/               # Cross-cutting utilities (not "lib/" or "helpers/")
    ...
  dal/                  # Server-only data access layer
    ...
```

### Rules

- `helpers/` directories are banned. Use `utils/` co-located with consumers, or `common/`
  for cross-cutting concerns.
- `lib/` is reserved for third-party library wrappers only.
- There is no fixed component folder layout (owner, 2026-10-31). File names follow §1, and an
  `index.ts` exists in a folder only when it is a `package.json` `exports` target (§4).

### Utility Placement

Utility and helper functions must live in a `utils/` directory co-located with the
source code that uses them. Group related helpers into descriptive files by domain.

```
src/recipes/
├── recipeService.ts
├── routes/
│   ├── createRecipe.ts
│   └── searchRecipes.ts
└── utils/
    ├── response.ts       → jsonResponse, errorResponse
    ├── validation.ts     → type guards, request parsers
    └── nutrition.ts      → calorie calculations, unit conversions
```

Guidelines:

- **Deduplicate**: If two or more files share the same helper, extract it to `utils/`.
  Never duplicate a helper across files.
- **Group by domain**: Put related helpers in one file (e.g., all response builders
  in `response.ts`, all type guards in `validation.ts`).
- **Single-use helpers**: If a helper is only used by one file and is small (under ~15 lines),
  keep it in that file. Extract it when it grows or gains a second consumer.
- **Pure functions preferred**: Utility functions should be pure when possible. If a util
  needs side effects, document it with `@sideEffect`.
- **Export explicitly**: Only export helpers used outside the file. Keep internal-only
  helpers unexported.

```typescript
// Good — deduplicated in utils/response.ts
import { jsonResponse, errorResponse } from '@/utils/response.js';

// Bad — duplicated across route files
function jsonResponse(statusCode: number, payload: unknown): ApiResponse { ... }
// (same function copy-pasted in another file)
```

---

## 4. Import Conventions

### Order

1. External packages (`react`, `@nestjs/common`, `sharp`)
2. Aliased internal imports (`@kitchensink/*`, `@kitchensink/*`, `@kitchensink/<pkg>`)

Blank line between groups. No other grouping required.

### Extensions

The extension follows the package's `moduleResolution`, which is not a matter of taste — the compiler
rejects the alternative.

| Regime                                                                                                | Aliased imports | Relative imports |
| ----------------------------------------------------------------------------------------------------- | --------------- | ---------------- |
| `NodeNext` — backend services, clients, shared libs (the `@kitchensink/typescript/base.json` default) | `.js` / `.jsx`  | `.js` / `.jsx`   |
| `bundler` — `@commise/web` (Next.js)                                                                  | `.js` / `.jsx`  | extensionless    |

**A relative import MUST NEVER end in `.ts` / `.tsx`.** Under `NodeNext` that is `error TS5097`
("An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled"),
which the base config does not set. There are zero first-party relative `.ts` imports in the repo, and
653 of 653 relative imports in `recipe-service` use `.js`.

```typescript
// Good — external, then aliased, blank line between groups
import { describe, it, expect } from 'vitest';

import type { Recipe } from '@kitchensink/recipe-core';
import { makeRecipe } from '@/e2e/__fixtures__/makeRecipe.js';

// Good — relative import inside a NodeNext package
import { RecipeServiceClient } from '../index.js';

// Good — relative import inside the web app (bundler resolution)
import { RecipeCard } from './RecipeCard';

// Bad — .ts on a relative import: error TS5097 under NodeNext
import { makeRecipe } from '../__fixtures__/recipes.ts';

// Bad — relative import crossing workspace boundaries (use an alias)
import type { Recipe } from '../../../shared/recipe-core/src/index.js';
```

### Aliases

Every workspace MUST use path aliases. Direct relative imports crossing workspace
boundaries are prohibited. Aliases follow the `@<workspace>/*` pattern.

Exception: `e2e/`, `__fixtures__/`, and `__testing__/` directories where no alias exists.

### React Imports

Use named imports from `react`, never namespace imports. Import only the hooks, types,
and utilities you need.

```typescript
// Good — named imports
import { useState, useEffect, useCallback } from 'react';
import type { ReactElement, ComponentPropsWithRef } from 'react';

// Bad — namespace import
import * as React from 'react';
```

### Type-Only Imports

Use `import type { X }` when importing only types. This enables tree-shaking and
makes the import's purpose explicit.

```typescript
// Good — type-only import
import type { Recipe } from '@kitchensink/models';
import type { DatabaseAdapter } from '@kitchensink/data';

// Good — mixed import (values + types)
import { RecipeStatus } from '@kitchensink/models';
import { parseIngredient, type IngredientInput } from '@kitchensink/core';

// Bad — importing types without 'type' keyword
import { Recipe } from '@kitchensink/models';
```

### ⛔ Barrel Files — only where a PACKAGE EXPORT needs one (owner directive)

A **barrel** is a file whose entire body is `export … from` / `export *` re-exports and which declares
nothing of its own. A barrel is permitted **only when it is the target of a `package.json` `exports`
entry** — that is, when it IS the public surface of a workspace package (`@kitchensink/*`, `@commise/*`),
including the `src` entry of a package whose `exports` name its built `dist` counterpart. Everywhere else
a barrel MUST NOT be created, and an existing one is to be removed rather than extended.

**Import the module that declares the thing, not a file that forwards it.**

```typescript
// Good — the declaring module, named directly
import { applyDraftAction } from '../form/props.js';
import { recipeVersionMessages } from './messages.js';

// Bad — an intra-package barrel that only forwards
import { applyDraftAction, recipeVersionMessages } from '../index.js';
```

**Why this is a rule and not a preference.** A package export is a **contract**: consumers write
`@kitchensink/recipe-service-client/hooks`, so `src/hooks.ts` must keep naming all 55 hooks and is
correctly a barrel. An intra-package barrel is a contract with nobody — it buys one shorter specifier and
charges for it four ways:

- **It hides the real dependency graph.** Every consumer appears to depend on the whole folder, so
  "who uses this?" and "what does this pull in?" stop having honest answers.
- **It manufactures import cycles.** Two modules in one folder that both import the folder's barrel are
  cyclic through it even though neither references the other, and the cycle is invisible at both call
  sites. `versions/model.ts` hit exactly this shape when split by concern.
- **It is a second place the surface is stated**, so it drifts from the modules it forwards — the same
  DRY failure as any other copied list.
- **It defeats the file-level rules above.** A barrel re-exporting 44 symbols reads as one small file
  while naming the surface of a 1,281-line module.

### The four barrels that stay, and the measured reason for each

The rule was applied across the repo in one pass. **Four** files survive it, and each was kept on evidence
rather than preference — do not "finish the job" by deleting them:

| File                                                                                                  | Why removing it breaks something                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `services/recipe-service/src/database/schema/index.ts`                                                | `database/client.ts` does `import * as schema` from it and hands that namespace to `drizzle(pool, { schema })`. It is the ORM's schema object, not an indirection. It is also the DISCOVERY surface for `schemaModelConformance.integration.test.ts` — replacing it with an explicit table list would mean a new table is no longer automatically conformance-checked, which trades a barrel for a weaker guard. |
| `schemas/food/src/schemas.ts`<br>`schemas/identity/src/schemas.ts`<br>`schemas/recipe/src/schemas.ts` | **GENERATED** — each carries "⚠️ GENERATED FILE — DO NOT EDIT", is produced by `npm run contract:generate --workspace=@kitchensink/<svc>`, and CI fails on any difference from a fresh regeneration. The aggregator is the generator's output format under ADR-0014, so the change would belong in `packages/tools/contract-gen` and in that ADR, not here.                                                      |

⚠️ A barrel with **zero** importers is not a barrel question at all — it is dead code. Delete it outright
(eleven were, in that pass).

---

## 5. Naming Conventions

| Construct                         | Convention                                                              | Example                                 |
| --------------------------------- | ----------------------------------------------------------------------- | --------------------------------------- |
| Variables, functions, parameters  | `camelCase`                                                             | `getRecipeById`, `ingredientCount`      |
| Classes, interfaces, type aliases | `PascalCase`                                                            | `RecipeService`, `IngredientInput`      |
| Constants (module-level)          | `UPPER_SNAKE_CASE` or `camelCase`                                       | `MAX_UPLOAD_SIZE`, `defaultConfig`      |
| Enums                             | `PascalCase` (name), `PascalCase` (members)                             | `RecipeStatus.Draft`, `Cuisine.Italian` |
| Interface vs Type                 | `interface` for data shapes/contracts; `type` for unions/aliases/mapped | —                                       |
| Unused parameters                 | Prefix with `_`                                                         | `_unusedParam`                          |
| Boolean variables/props           | Prefix with `is`, `has`, `should`, `can`                                | `isLoading`, `hasError`                 |
| Event handlers                    | Prefix with `on` (prop) or `handle` (implementation)                    | `onClick`, `handleSubmit`               |

### 5.1 Package & workspace naming — the platform/product split

Two publish scopes, split by **platform vs. product**:

- **`@kitchensink/*` — the KitchenSink _platform_.** Reusable backend + tooling: everything under `packages/{services,clients,shared,tools,infra,utils}/*`. The existing style is kept (role suffixes are fine): `@kitchensink/food-service`, `@kitchensink/food-service-client`, `@kitchensink/clerk-verify`, `@kitchensink/infra-global`, `@kitchensink/eslint`.
- **`@commise/*` — the Commise _product_.** Everything under `packages/apps/commise/`: the apps (`@commise/web`, `@commise/mobile`, `@commise/ui`) and the feature packages under `packages/apps/commise/features/*` — `@commise/features-<name>` (e.g. `@commise/features-recipes`, `@commise/features-core`, both introduced by feature 001).

**Rule of thumb: if it lives under `packages/apps/commise/`, it's `@commise/*`; otherwise it's `@kitchensink/*`.** A domain's _backend_ (service/client/types) is platform, while its Commise _widget / feature UI_ is product — e.g. feature 001 adds the recipe backend as `@kitchensink/recipe-service` (alongside today's `@kitchensink/food-service`) and its Home widget as `@commise/features-recipes`. CDK stack/resource names (`kitchensink-*`) are a separate namespace and are **not** governed by this rule.

---

## 6. TypeScript Rules

- Strict mode always. Zero `any` outside test doubles.
- No `@ts-ignore`, `@ts-expect-error`, or `as any` — ever.
- Prefer `const` enums and string literal unions over raw strings/numbers.

### ⚠️ `exactOptionalPropertyTypes` is a CONVENTION here, not a compiler setting

An optional property is **omitted**, never set to an explicit `undefined` — spread-when-present
(`...(x === undefined ? {} : { x })`) rather than `{ x: undefined }`. Write every optional field that way.

⛔ **But the compiler does NOT enforce it.** `exactOptionalPropertyTypes` is absent from
`packages/tools/typescript/base.json`, so nothing fails when someone writes the explicit `undefined`. Several
docstrings used to say the flag "forbids" it, which told readers `tsc` had their back when it did not — the
same false-safety shape as a docstring claiming an alarm exists. They now name this convention instead.

⚠️ **Measured 2026-09-12, so the next person has a number instead of a guess:** turning it on produces **417
errors** repo-wide — `@commise/features-recipes` 150, `@commise/mobile` 68, `@kitchensink/recipe-service` 43,
`@kitchensink/food-service` 27, then a long tail. Mostly `TS2375`/`TS2379`. Note the two packages whose
docstrings cited it hardest are the two worst offenders, so enabling it is its own migration, not a
tidy-up — and per-package adoption is not a cheap first step either, for the same reason.

### `interface` vs `type`

Use `interface` for data shapes and contracts. Use `type` for unions, aliases, and mapped types.

```typescript
// Good — interface for data shapes
export interface Recipe {
    id: string;
    title: string;
    ingredients: Ingredient[];
    createdAt: string;
}

// Good — type for unions and aliases
export type Cuisine = 'Italian' | 'Mexican' | 'Japanese' | 'Indian';
export type RecipeField = keyof Recipe;
export type SortDirection = 'asc' | 'desc';
```

### Custom Errors

Custom errors MUST extend `Error` with a corresponding `is*` type guard.
Always call `Object.setPrototypeOf` in the constructor to ensure `instanceof`
works correctly across module boundaries.

```typescript
export class RecipeNotFoundError extends Error {
    readonly recipeId: string;

    constructor(recipeId: string) {
        super(`Recipe not found: ${recipeId}`);
        this.name = 'RecipeNotFoundError';
        this.recipeId = recipeId;
        Object.setPrototypeOf(this, RecipeNotFoundError.prototype);
    }
}

export function isRecipeNotFoundError(error: unknown): error is RecipeNotFoundError {
    return error instanceof RecipeNotFoundError;
}
```

### Type Guards

Name type guard functions with an `is` prefix. Return type must use `x is T` predicate syntax.
Provide a type guard for every custom error class and every discriminated union.

```typescript
export function isPublishedRecipe(recipe: Recipe): recipe is PublishedRecipe {
    return recipe.status === 'published' && recipe.publishedAt !== undefined;
}
```

### Date Representation

Use ISO 8601 strings (`string` type) for dates in interfaces, never `Date` objects.
This ensures serialization compatibility across all platforms and storage backends.

```typescript
// Good — ISO 8601 string
export interface Recipe {
    /** When this recipe was created. ISO 8601 */
    createdAt: string;
    /** When this recipe was last updated. ISO 8601 */
    updatedAt: string;
}

// Bad — Date objects (not serializable)
export interface Recipe {
    createdAt: Date;
    updatedAt: Date;
}
```

### Unused Parameters

Prefix unused parameters with `_` to satisfy the linter. Do not delete required
parameters to avoid breaking function signatures.

```typescript
// Good — unused parameter prefixed with _
export function registerIngredient(name: string, _metadata: unknown): void {
    ingredientRegistry.set(name, _metadata);
}
```

---

## 7. Testing Conventions

- Test pyramid: >= 70% unit, <= 20% integration, <= 10% E2E.
- ~~"E2E" in that pyramid means the **hermetic contract** tier.~~ ⚠️ SUPERSEDED (2026-09-05, owner ruling):
  **"E2E" means a test whose target is a DEPLOYED environment**, and it skips when the PR has none. The
  pyramid's `<= 10%` band still bounds that tier's SIZE; what it no longer describes is a locally-booted
  suite. A test that boots its own target is not an end-to-end test of the system, and does not get to run
  under that name — see [§7.1a](#71a-integration-mocks-end-to-end-uses-the-real-thing--and-every-suite-states-its-target).
- Every test file opens with a block comment mapping requirement IDs to test descriptions.
- Global registries MUST be cleared in `beforeEach`.

### 7.1 Test Mandate — ABSOLUTE, NON-NEGOTIABLE (every phase, every feature, every contributor)

**This is the single highest-priority rule in this document. It is NOT a guideline, NOT a "best effort", and NOT subject to judgment calls.** Tests are written **BEFORE** the code they cover — TDD red → green — with **one exception, the end-to-end wrap-up in §7.1b**. Code that lacks the tests its category requires below is, by definition, **INCOMPLETE**: it **MUST NOT** be merged, **MUST NOT** be marked "done", and **MUST NOT** be called shippable — regardless of deadline, scope, or author (human **or** AI agent). The following are all **VIOLATIONS**, not acceptable trade-offs: "I'll add tests later", "the happy path is enough", "it's just a small change", "the test can't run in my environment so I skipped it", and thinning, deferring, downgrading, or omitting **any** required test tier. The one allowed deferral is the end-to-end wrap-up PR in [Cheapest tier first](#71b-cheapest-tier-first-and-the-end-to-end-wrap-up).

This applies to **EVERY** phase, **EVERY** feature, and **EVERY** change to this repository — permanently.

| Work under test                                                                                  | REQUIRED tests — write **ALL** of them, test-first. Omitting **any one** = the work is INCOMPLETE.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UI code** (components, screens, hooks)                                                         | (1) a **vitest component test** (React Testing Library) for **EVERY** UI path/state — loading, empty, populated, error, gated, disabled, and every other branch — **NOT just the happy path, NOT a representative sample; every single path**; **AND** (2) a **Playwright** test (web) for **EVERY** happy-path / user story — Playwright **IS** the UI's integration test. Mobile parity: a **Maestro** flow per story.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Non-UI code** (services, DALs, domain logic, controllers, DTOs, workers, libraries, utilities) | **unit tests AND integration tests — BOTH, always.** ⛔ Integration **MOCKS** its dependencies (§7.1a) — a unit test alone is a **VIOLATION**, and so is an "integration" test that opens a real connection. **PLUS a LOCAL-target e2e test wherever the real dependency is what is under test** — a constraint, an index, an FK cascade, a migration, a concurrency race, a LocalStack side effect. Those live in `tests/e2e/` and run on `npm run test:e2e`.                                                                                                                                                                                                                                                                                                                                                                                    |
| **Services** (deployable HTTP APIs)                                                              | everything above **PLUS DEPLOYED-target end-to-end tests** that drive the service at a **real deployed origin** — this PR's sandbox or prod ([§7.1a](#71a-integration-mocks-end-to-end-uses-the-real-thing--and-every-suite-states-its-target), ADR-0032) — **AND k6 load/performance tests** against those same deployed origins (assert the service's latency/throughput SLOs). ⚠️ The **LOCAL-target e2e** tier is what exercises the real dependency and carries the fixture-seeded and forced-error paths a deployed suite structurally cannot reach; it is required in its own right, it **never skips**, and it is **not** discharged by the deployed tier nor it by the local one. ⚠️ The **DEPLOYED** e2e and k6 tiers **SKIP** when the PR has no live sandbox — the test is still **WRITTEN**, and a skip is never reported as a pass. |

**Absolute rules — no interpretation, one exception (§7.1b):**

- **EVERY UI path/state gets a vitest component test.** Every branch, every state. Not a sample, not the happy path only — every one.
- **EVERY happy-path / user story gets a Playwright (web) AND a Maestro (mobile) test.**
- **EVERY non-UI unit gets BOTH a unit test AND an integration test.** Never one without the other. ⛔ And wherever the **real** dependency is the thing under test, a LOCAL-target e2e test too — a mocked integration test structurally cannot observe a constraint, an index, a cascade or a migration.
- **EVERY service additionally gets DEPLOYED end-to-end AND k6 tests**, on top of unit + integration + local e2e, and both target a **real deployed origin**. A green unit/integration suite is not evidence that anything is deployed, and neither is a green LOCAL e2e suite, and a green deployed suite is not a licence to thin unit or integration ([§7.1a](#71a-integration-mocks-end-to-end-uses-the-real-thing--and-every-suite-states-its-target)). ⚠️ Those two tiers **skip** on a PR with no live sandbox; the mandate is that the test EXISTS and is wired to the deployed target, not that it runs on every PR.
- A feature is **NOT DONE** — not "done pending tests", not "done except CI", not "done, tests to follow" — until **every** category it touches has **passing** tests of **every** required kind.
- This is a **HARD MERGE GATE.** A change that adds or modifies code without its required tests is incomplete by definition and **MUST be rejected in review**, except for the end-to-end wrap-up deferral that §7.1b allows.
- **"It can't run in this environment" is NEVER an excuse to omit a test.** A required test is always **written**, and it runs where its tier runs: unit, integration and guards in CI; LOCAL e2e on a developer's machine (owner ruling 2026-10-03, [§7.1a](#71a-integration-mocks-end-to-end-uses-the-real-thing--and-every-suite-states-its-target)); DEPLOYED e2e and k6 against a deployed target. A missing test file is a violation. ⚠️ The deployed e2e and k6 tiers are the one place where "did not run" is a legitimate CI outcome, and only for the ruled reason: there was no deployed target ([§7.1a](#71a-integration-mocks-end-to-end-uses-the-real-thing--and-every-suite-states-its-target) rule 2). That excuses the RUN, never the WRITING, and never the reporting of a skip as a pass.
- The `>= 70% unit / <= 20% integration / <= 10% E2E` pyramid still holds; **k6 is a separate, additional performance gate**, not part of the pyramid.

### 7.1a Integration MOCKS; end-to-end uses the REAL thing — and every suite states its TARGET

⛔ **OWNER RULING, 2026-10-03 — it outranks the 2026-09-20 text below and any ADR:**

> "Local e2e tests only mean on the developer's machine - not running locally inside the GitHub runners. ...
> Observe the pipeline and get it green omitting the e2e tests."

So a LOCAL e2e suite runs only on a developer's machine. No workflow runs one. CI's merge gate is unit +
integration (mocked) + guards. The DEPLOYED tier is unchanged: it runs when the PR's sandbox is up.

⛔ **OWNER LAW, 2026-11-06 — which e2e tests run, and how:** run only the impacted Playwright specs and Maestro flows,
selected by the script, at the most parallelism the machine allows, through npm or turbo scripts, locally and in CI.
Selection is ADR-0086 (local) and ADR-0087 (CI). Maestro lanes are ADR-0088. `FULL_SUITE=1` runs everything, and the
manual `deployedE2e.yml` always runs the whole suite. No workflow step starts a test runner by hand.

⛔ **The fast tiers run only on what a change affects (owner request 2026-11-11, ADR-0091).** Unit and integration
tests, lint, typecheck and format run through one selector, `npm run scope`. The root `npm run test`, `lint`,
`typecheck`, `format`, `format:check` and `format:check:docs` already go through it. It selects the packages that
hold a changed file and every package that depends on them. It adds the tasks turbo.json marks `cache: false`, and any
task whose declared `$TURBO_ROOT$` input changed. A change it cannot attribute runs the whole tier: a root config, the
lockfile, a workflow, a script or a docs asset. Locally it measures from the merge base with `origin/main`. On a pull
request CI measures from the base branch, in one `select-checks` job. A push to main runs everything. `FULL_SUITE=1`
runs everything anywhere. A test that reads a file outside its package declares it in turbo.json, or both the cache
and the selector will miss it.

⛔ **OWNER RULING, 2026-09-20 — still in force where 2026-10-03 does not narrow it:**

> "Integration tests should mock databases. E2E tests are the only ones that work against real databases."
>
> "We can run e2e locally. Sandboxes not being available all the time is a money savings thing and it's
> temporary."
>
> "We don't need labels; we can run e2e manually via an npm script that uses turbo repo to run all e2e
> tests. When the sandbox is up the e2e tests run automatically."

This is Fowler's own split. A **narrow** integration test "exercises only that portion of the code in my
service that talks to a separate service" and "uses test doubles of those services"; a **broad** one
"requires live versions of all services", and Fowler prefers to call those "system test" or "end-to-end
test". We use his preferred naming.

**The two tiers:**

| Tier            | Dependencies                                                    | Runs                                                                 |
| --------------- | --------------------------------------------------------------- | -------------------------------------------------------------------- |
| **Integration** | ⛔ **MOCKED.** No real database, no LocalStack, no live service | every push, unconditionally. Part of the merge gate.                 |
| **End-to-end**  | ⛔ **REAL.** A real database, real LocalStack, or a real origin | LOCAL: a developer's machine only. DEPLOYED: when the sandbox is up. |

**⛔ An end-to-end suite declares which TARGET it needs, and the two are not interchangeable:**

1. **LOCAL** — a real Docker Postgres and/or LocalStack on the developer's machine. It proves the **code and
   the schema**: a CHECK constraint, a unique index, an FK cascade, a migration's derivation, a concurrency
   race, a real `SELECT`'s ordering. ⛔ It runs only on a developer's machine, never in CI. It **never
   skips**: with no `DATABASE_ADMIN_URL` (or, for a LocalStack-only suite, no `AWS_ENDPOINT_URL`) its setup
   throws. A real browser on the developer's machine is also a LOCAL dependency, when the browser is what is
   under test (`@kitchensink/design-artifact` renders the real components in Chromium). If no browser is
   installed, its setup throws. That suite also needs `DESIGN_CANVAS_RUNTIME`, the path of the host's canvas
   runtime script (get it with the Artifact tool's read of `artifact-type/dc-runtime.js`), and network access
   to jsDelivr on a cold cache (the React 18 files are then kept); without either its setup throws.
2. **DEPLOYED** — a real deployed origin: this PR's sandbox, or production. It proves the **deploy**: image
   tag, DNS, listener rule, the schema that actually shipped, cross-service wiring, CORS, the origin a
   client really receives. It runs automatically when the PR's sandbox is up, and **SKIPS when it is not**.

**⛔ THE ONE RULE THAT DID NOT CHANGE, AND MUST NOT:** a suite that stands up its own backend proves the
code and is **structurally incapable of proving a deploy**. Until 2026-09-04 every job in `_ci.yml` named
`E2E` stood its own backend up on the runner, and the worst read `E2E (recipe ↔ food LIVE — both services,
one real Clerk token)` while pointing at `LINKAGE_FOOD_URL=http://localhost:3002`. A stale, pre-CORS recipe
build then served `pr-73` for **fifteen days** behind unbroken green checks, because k6, Playwright, Maestro
and every service e2e suite passed — each booting or mocking its own backend (ADR-0032). **A local-target
e2e suite may never be quoted as evidence that anything is deployed.**

⚠️ **What the 2026-09-20 ruling SUPERSEDES from 2026-09-05:** that a locally-booted suite may not be called
`e2e` at all, and the blanket refusal of any locally-targeted e2e suite "under ANY label". A LOCAL e2e suite
is now the _correct_ home for a real-database test. Since 2026-10-03 it runs on a developer's machine, not in
a CI job. What it does **not** supersede is the deploy-proof rule above, rule 3 below, or ADR-0032's ownership
of the deployed tier's triggers.

⛔ **The reclassification is done, and a guard holds it.** Plan 002's cleanup unit X1 moved every integration-named
suite that opened a real database or LocalStack into its package's LOCAL e2e tier, and the fully mocked e2e-named
suites the other way. `packages/tools/repoGuards/__tests__/testTierDependencies.test.ts` derives both tiers from the
vitest configs and fails when an integration suite reaches a real dependency, or when a LOCAL e2e tier holds a suite
that reaches none. A LOCAL e2e suite does not skip when its dependency is absent: its global setup throws instead.

**The rules, in force:**

1. **An integration test mocks its dependencies.** A test that opens a real connection is an e2e test
   wearing the wrong name, whatever directory it sits in.
2. **Every e2e suite names its target** — LOCAL or DEPLOYED. A CI job runs only a DEPLOYED suite, and its
   displayed name says `deployed`. A DEPLOYED-target job may not point at `localhost`.
3. **⛔ A skip is never reported as a pass.** No PR description, report, status line or agent summary may
   say "end-to-end passed" for a run in which a deployed-target tier skipped. False status is worse than a
   known gap. A PR whose sandbox is down is **green having run no DEPLOYED e2e tests**, and that is correct.
4. **⛔ A deployed-target tier must not be a required check that a skip satisfies silently**, for the same
   reason. CI's merge gate is unit + integration + guards.
5. **The developer's door is `npm run test:e2e`** at the repository root, which is `turbo run test:e2e` and
   fans out to every workspace declaring that script. It is the only place a LOCAL suite runs.
   `.github/workflows/deployedE2e.yml` remains the dispatch door for the deployed tier and the only door to
   production.
6. **k6 is unchanged and still never runs automatically** (owner rulings 2026-09-13), and it is a
   DEPLOYED-target tier by construction.

**What each tier can and cannot prove:**

| Tier                     | Target                                              | Can prove                                                                                                                                                  | CANNOT prove                                                               |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| **Unit**                 | in-process code, no I/O                             | pure logic, every branch, every UI state                                                                                                                   | anything about a real dependency                                           |
| **Integration** (mocked) | test doubles                                        | orchestration: which collaborator is called, in what order, with what arguments; error and degraded branches; wire mapping                                 | ⛔ anything the database actually does — a constraint, an index, a cascade |
| **E2E — LOCAL**          | real Docker Postgres / LocalStack on a dev machine  | the code **and the schema**: constraints, indexes, FK modes, migrations, concurrency races, real query behaviour, LocalStack side effects, seeded fixtures | ⛔ anything at all about the deployed system                               |
| **E2E — DEPLOYED**       | a real deployed origin — this PR's sandbox, or prod | the deploy itself: image tag, DNS, listener rule, the shipped schema, cross-service wiring, CORS, the origin a client receives                             | anything needing a fixture, a mock, a forced error, or a seeded row        |

- A green unit/integration suite is **NOT** evidence that anything is deployed. It never issued a request
  that left the runner — and under this ruling it never even opened a database connection.
- A green LOCAL e2e suite is **NOT** evidence of a deploy either. It proves the code and the schema.
- A green DEPLOYED suite is **NOT** a replacement for the tiers below it and MUST NOT thin them.

**Naming is enforced, not advisory**, and the reason is that the fifteen-day failure was a naming failure
before it was a testing failure. A CI e2e job declares its target as a job-level literal,
`env: E2E_TARGET: deployed`, and its displayed name says `deployed`.
`packages/tools/repoGuards/__tests__/e2eTargetDeclaration.ts` defines what counts, and three guards hold the rule:

- `workflowInvariants.test.ts` **invariant 7**: no job declares `E2E_TARGET: local`. Every job named `E2E`
  declares DEPLOYED, and its name and shape agree: no service containers, no runner address, and a remote
  origin named.
- `deployedE2eTiers.test.ts` **case 1**: e2e jobs live only in `deployedE2eTiers.yml` (and `_ci-heavy.yml`).
- `testTierWiring.test.ts`: no workflow step runs a LOCAL tier, and every DEPLOYED tier has a CI run site. A
  tier's target is declared by its config's file name: `vitest.e2e.config.ts` is LOCAL and `vitest.deployed.config.ts`
  is DEPLOYED. `testTierDependencies.test.ts` verifies the declaration against what the suites reach
  (`realDependencyReach.ts`).

⛔ Read the guards in the correct direction — the fix for a flagged LOCAL job is to remove it from CI, never to
rename it or relabel its target so the guard goes quiet.

⚠️ A backend suite's target follows its config: LOCAL suites live in `tests/e2e/*.e2e.test.ts` under
`vitest.e2e.config.ts`, and DEPLOYED suites in `tests/deployed/*.e2e.test.ts` under `vitest.deployed.config.ts`.
Playwright (`tests/e2e/*.spec.ts`) and `.maestro/` keep their folders. CI job **keys** never change (`GITHUB_JOB` is
folded into the run-scoped Clerk fixture identity by `deriveRunKey`, so renaming a key silently re-keys every
fixture user).

### 7.1b Cheapest tier first, and the end-to-end wrap-up

This section is the one full statement of the end-to-end timing and deferral rule.

- **Unit tests are always written**, for every change. They are the automatic floor of coverage.
- **Prove each behaviour at the cheapest tier that can observe it**: unit, then component or integration, then end to
  end. Do not run an end-to-end suite (Playwright, Maestro, local e2e, deployed e2e) when a component or integration test
  already proves the behaviour.
- **During development, write and run an end-to-end test only when no lower tier can prove the behaviour**, for example a
  migration, a real-dependency constraint, or a native device behaviour that a component test cannot show.
- **Every other end-to-end flow still has to exist**: Playwright for web, Maestro for mobile, and local and deployed e2e
  where §7.1 requires them. They prevent regression, so a feature's stories may land their flows together in ONE wrap-up
  PR at the end of the feature.
- **A story PR that defers its end-to-end flows names the wrap-up task in its PR body.** GATE does not read the PR body.
  The deferral counts only when that task already exists on the base branch, in a plan or tasks file at one of
  `specs/<feature>/plan.md`, `specs/<feature>/tasks.md` or `docs/plans/<name>.md`, and covers this story's flows. A task
  in any other file never counts. A wrap-up task that this diff adds or changes does not count. The feature is NOT DONE
  until the wrap-up PR merges and its flows pass.
- **A phone run selects from the last passed run, and a phone run with no pass record selects from the merge base** with
  the pull request's base. A change that only touches paths nothing in the app, its build, the lane door or the local
  stack reads (documents, specs, tooling and service test folders, and a workflow that reaches no device run) selects no
  flow, and the run names those files (ADR-0086 sections 1 and 3).
- **An end-to-end test that is the only proof (a schema or migration change's local e2e, a real-dependency constraint) is
  never deferred.**
- **Unit, component and integration tests are never deferred.** A story PR without them is incomplete.

#### Review rules for device (Maestro) flows

These rules bind every PR. GATE does not read the PR body, so it judges only what the diff shows: a justification lives
in a comment beside the flow step, the fix, the component or the test, or, for a removal, in the record's `reason:`,
never in the PR text.

- **Every check in a new or changed flow is device-only or has a cheaper test.** A device-only check is native layout,
  the keyboard, gestures of the phone system, real moves between screens, or the real service behind the app. Every
  other check has a cheaper test that fails when the behaviour breaks, already on the base branch or added in this PR.
  A comment beside each device-only flow step names which of these it checks.
- **The escape rule.** Every defect that a device run finds gets the cheapest test that catches it, in the same PR as
  the fix. When no cheaper test can see it, a comment beside the fix or the flow step says why. GATE sees it when the
  diff adds or changes a device-flow step or a layout check for the fix; reviewers judge the rest.
- **Environment states.** For a change to mobile UI, the required test states are the data states (empty, loading,
  error and the rest) and the environment states: the largest text size, landscape, the keyboard up and the safe area.
  Cover each one at the cheapest level that can see it. A state the screen cannot reach needs no test when a comment
  beside the component or its test says so.
- **Placement logic is a plain function.** A change that decides where an element sits relative to the keyboard, the
  safe area, the tab bar, a sheet or a snackbar makes that decision in a pure function over rectangles, with unit tests
  on each rectangle edge. A decision made inline in a component or an effect, or by a function that reads the view
  tree, breaks the rule.
- **A Node layout test may stand in for a device check of a component only after a red on its own planted defect.** The
  test must fail (a failed check, not a crash) when you plant a layout defect in that component. Even then a device run
  stays the final word, because the layout engine in Node can differ from the one in the phone app. The evidence of the
  red run is kept in a comment beside the test. A browser screenshot never proves phone layout.
- **Removing a flow needs the owner's word.** The test-change record (below) has `kind: removal` and names the ruling in
  its `reason:`. A flow that is renamed or moved, with its checks staying, is not a removal.

#### The door's ready rule and diagnosis runs

The local door (`npm run maestro:lanes`, and `local:maestro flows`, which calls the same gate) starts a device run only
when the pull request is ready. ADR-0111 holds the full reasoning.

- **The ready rule.** The door refuses, and names the cause and the next step, when the branch has no pull request, when
  the pull request is closed or a draft, when its head is not the local head, when CI has not passed at that head (every
  `ci / CI verdict` run at the head must have passed), when the tree has uncommitted changes, when HEAD is not on a
  branch, when `TURBO_SCM_BASE` is set, or when a `gh` or `git` call fails. A failed call is a refusal, never a pass.
  Each cause has a stable name (`REFUSAL_NEXT` in `readyGate.ts`), and ADR-0111 cites the names, not numbers. A run of
  one named flow whose own file the draft changes is the one exception: it skips the draft and CI refusals. The runner
  `runMaestroFlows.sh` refuses a device run that carries neither the door's marker nor CI. The marker guards against
  accidental runs. It is not a security boundary, because anyone can set it by hand. `npm run e2e:maestro` is the CI
  entry for the runner, so it refuses on a developer machine on purpose.
- **Diagnosis runs.** `MAESTRO_DIAGNOSIS='<reason>'` starts a run on a commit that is on `origin/main`. It waives the
  draft, closed, CI and head refusals, keeps the refusal for uncommitted changes, and writes no pass record.
- **Device evidence.** The door's report says, per platform, whether a run is device evidence for the pull request
  head. One pure rule decides it, `evidenceVerdict` in `packages/tools/e2ePlan/src/runLedger.ts`, over the run ledger
  alone. A run is evidence only when it is a complete tier run on that platform at that head. A one-off run, a `--flows`
  run and a diagnosis run are never evidence. An iPad run is a one-off run, so it is never iOS evidence, and it moves
  no iOS stamp. A platform's run also proves nothing when a lane did not exit 0, the screen check failed, a text size
  or locale did not hold, or HEAD or the tree moved while it ran: its run is left without an end line. The run must
  start from a base the rule accepts: the merge base with the fetched base, the branch's own pass record, or no base
  with the whole tier selected. It must pass every flow: a failed flow is never evidence, even when the same failure
  is at the merge base. A flow that did not run is reported as "not run", never as "passed", and a skipped flow stops
  a run from being evidence.
- **Flows only the sandbox can run.** The runner's local filter (`MAESTRO_SANDBOX_ONLY_FLOWS` in `runMaestroFlows.sh`)
  leaves these flows out of a local run. They are not selected, not in the run's counts and not in its digest. The tier
  digest comes from the same filter, so a whole local run can still be evidence. The report names them "not run on this
  host". A local run gives no device evidence for them. They run only against the sandbox Clerk instance.
- **A failure that also fails on main.** The report prints it as "fails on main too", never as passed. It still counts
  as a failure, and it still blocks a merge. Owner ruling 2026-12-14: always fix in the PR. A failure already on main,
  on a run a PR requires at its final head, is fixed in that PR. Pairing only tells a reader that the PR did not cause
  it. The same failure means the same flow, first failed step and stored error text, byte for byte, in a run on the same
  platform at the merge base. The failure class is not compared, and a failure with no step or no text never pairs. Only
  the door's own ledger files give base runs, because the door refuses a dirty working copy.

#### The test-change record

This record replaces the earlier convention of a record kept outside the repository. A record outside the repository
does not count, because GATE and other sessions cannot read it. The inline `TEST-CHANGE` comments already in tests
stay as the reason beside the test, and are not rewritten. An existing comment or spec that asks for qse's record or a
qse TEST-CHANGE means this record. For a deleted test, the commit message also says where the coverage went; a
rewritten test says so in its doc comment (CLAUDE.md, deleting or weakening a test).

A change that deletes, skips, loosens or special-cases a test, edits an assertion, narrows which flows a change
selects, or removes a flow, comes with one record file for the PR: `docs/quality/testChanges/<yyyymmdd><topic>.md`, for
example `20261214maestroFlowRemoval.md`. One file per PR, with no hyphens in its name. For each test file, flow file or
narrowing row changed in one of these ways the record holds one line `TEST-CHANGE: <repo path> blob=<blob>` (for a
narrowing, the path of the row table it edits, named in ADR-0086 section 4), followed by:

- `kind:` one of delete, skip, loosen, specialCase, assertionEdit, narrowing, removal;
- `reason:` why the test changed;
- `coverage:` where the proof lives now: the test paths, and the red run on a planted defect that shows each one fails
  when the behaviour is weakened;
- `reviewer:` the person who reviewed the change; that person approves the pull request's final head, by a GitHub
  approval or a pull request comment `approved: <reviewer> <head sha>`.

`<blob>` is what `git rev-parse HEAD:<repo path>` prints for the file as the pull request leaves it, or `absent` for a
file it deletes or renames out of the test paths. A renamed test is recorded under its new path. A later edit of the
file changes the blob, so the line must be written again. CI's repository guards (`testChangeRecords`) refuse, without
such a line: a deleted test file, or one renamed out of the test paths; an added skip or `.only`; a net loss of
assertions. They do not see an assertion weakened at the same count, a special case or a removed step that asserts
nothing, and they cannot judge a record's honesty: reviewers hold all of the rules above.

A record covers only the test changes in the pull request that adds the record file. A record already on main covers
nothing in a later pull request: a later change to the same test file needs a new record in that pull request.

A reviewer rejects a record whose `reason:` does not match the diff, or whose `coverage:` names no test that fails when
the behaviour is weakened. A diff that only adds tests or assertions needs no record.

CI does not yet check the flow-screen tables (`maestroFlowScreens.tsv`, `specScreens.tsv`) or `narrowings.json`. A lost
screen or row there still needs a `TEST-CHANGE` record, and the reviewer checks by hand that it is there. The CI check
does not see `ctx.skip()`, a test config's `exclude` or `testIgnore`, or an assertion inside a `/* */` block whose lines
do not start with `*`. The reviewer looks for these.

### Test File Location

Two regimes, matching the [§1 File Naming](#1-file-naming) split. Pick by the package the test lives in.

#### Backend services & clients (`packages/services/*`, `packages/clients/*`)

| Tier           | Location                            | Name                    | Wired by                       |
| -------------- | ----------------------------------- | ----------------------- | ------------------------------ |
| Unit           | `__tests__/` co-located with source | `*.test.ts`             | `vitest.config.ts`             |
| Integration    | `tests/`                            | `*.integration.test.ts` | `vitest.integration.config.ts` |
| E2E (LOCAL)    | `tests/e2e/`                        | `*.e2e.test.ts`         | `vitest.e2e.config.ts`         |
| E2E (DEPLOYED) | `tests/deployed/`                   | `*.e2e.test.ts`         | `vitest.deployed.config.ts`    |

#### Frontend & shared libraries (`packages/apps/*`, `packages/shared/*`)

| Tier                  | Location                             | Name                       | Wired by                       |
| --------------------- | ------------------------------------ | -------------------------- | ------------------------------ |
| Unit / component      | `__tests__/` co-located, or `tests/` | `*.test.ts(x)`             | `vitest.config.ts`             |
| Integration           | `tests/__integration__/`             | `*.integration.test.ts(x)` | `vitest.integration.config.ts` |
| E2E (Playwright, web) | `tests/e2e/`                         | `*.spec.ts`                | `playwright.config.ts`         |
| E2E (Maestro, mobile) | `.maestro/`                          | `*.yaml`                   | `runMaestroFlows.sh`           |

#### Every regime

- **Every `E2E` row above uses REAL infrastructure, and each suite states its TARGET** — LOCAL (a real Postgres/LocalStack on the developer's machine) or DEPLOYED (a real origin). See ([§7.1a](#71a-integration-mocks-end-to-end-uses-the-real-thing--and-every-suite-states-its-target)):
  ⚠️ The backend `*.e2e.test.ts` regime carries BOTH targets: a real-database suite is LOCAL and never
  skips; a suite driving a deployed origin is DEPLOYED and skips when the PR has no live sandbox. Playwright
  and Maestro are DEPLOYED. ⛔ A LOCAL suite may never be quoted as evidence of a deploy. The deployed
  tier's wiring and triggers remain ADR-0032's to define.
- **Load / performance (k6)**: `packages/tools/loadtest/` — scripts are shared across services, not
  colocated per package. Required for every deployable service ([§7.1](#71-test-mandate--absolute-non-negotiable-every-phase-every-feature-every-contributor)).
- **Mocks**: `__mocks__/` directories co-located with source.
- **Fixtures**: `__fixtures__/` directories co-located with tests.

#### `.test.ts` vs `.spec.ts` — the suffix is reserved, not stylistic

**Bare `*.spec.ts` means Playwright and nothing else.** Every vitest tier — unit, integration, E2E —
uses a `.test.ts` suffix. This is not a preference: Playwright's default `testMatch` also collects
`*.test.ts`, so a shared suffix makes it try to run vitest files as browser specs and crash the run on
their `vitest` imports. `packages/apps/commise/web/playwright.config.ts` pins `testMatch: '**/*.spec.ts'`
for exactly this reason. Keeping the two suffixes disjoint is what stops the collision from recurring.

#### Integration and E2E MUST NOT run in the default `test` task

Per [Constitution Principle IV](../.specify/memory/constitution.md#iv-testing-discipline-with-pyramid-enforcement),
each tier gets its own vitest config and its own `package.json` script (`test:integration`, `test:e2e`),
and the default `test` include globs MUST exclude the other tiers' patterns. A package that adds an
integration or E2E tier MUST also be added to the corresponding CI job — CI invokes these per-workspace
by name (`.github/workflows/_ci.yml`), so a new script that no job calls is a test that never runs.

#### Suffix is a hard rule; the integration directory is a SHOULD

The **suffix** table above is mandatory — it is what keeps vitest and Playwright from colliding, and every
package now conforms (61 files were migrated to it on 2026-08-02).

The integration **directory** is deliberately a SHOULD, because the repo genuinely runs two shapes and
neither is wrong:

| Layout                       | Packages                                     |
| ---------------------------- | -------------------------------------------- |
| `tests/` (preferred for new) | `identity`, `food-service`, `@commise/web`\* |
| `__tests__/integration/`     | `recipe-service`, `recipe-workers`           |
| `src/__integration__/`       | `recipe-service-client`                      |

\* web uses `tests/__integration__/` per the frontend regime.

New packages SHOULD use `tests/` (it matches the `tests/e2e/` layout that all six service packages already
share). Relocating the existing suites would rewrite import depths across ~45 files for zero functional
gain, so it is explicitly **not** required. What IS required, in every layout: the tier has its own
`vitest.integration.config.ts`, its own script, an exclude that keeps it out of the default `test` glob,
and a CI job that calls it.

### Test Structure

- Top-level `describe` for the module or class under test
- Nested `describe` per method or feature
- `it` for individual behaviors — describe what should happen, not how

```typescript
import { describe, it, expect, beforeEach } from 'vitest';

describe('RecipeService', () => {
    describe('getById', () => {
        it('returns the recipe when it exists', () => { ... });
        it('throws RecipeNotFoundError when recipe does not exist', () => { ... });
    });

    describe('search', () => {
        it('filters recipes by cuisine', () => { ... });
        it('returns empty array when no recipes match', () => { ... });
    });
});
```

### Test Imports

Always explicitly import test functions from `vitest`, even though globals are enabled.

```typescript
// Good — explicit imports
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Avoid — relying on globals
describe('test', () => { ... }); // works but implicit
```

### Fixture Factories

Create `make*` functions in `__fixtures__/` that accept `Partial<T>` overrides and
return a complete object with sensible defaults.

```typescript
// __fixtures__/makeRecipe.ts
import type { Recipe } from '@kitchensink/models';

/** Creates a minimal Recipe fixture. */
export function makeRecipe(overrides: Partial<Recipe> = {}): Recipe {
    return {
        id: 'recipe-1',
        title: 'Classic Margherita Pizza',
        cuisine: 'Italian',
        servings: 4,
        ingredients: [],
        instructions: [],
        createdAt: '2026-01-15T12:00:00Z',
        updatedAt: '2026-01-15T12:00:00Z',
        ...overrides,
    };
}
```

### Registry Isolation

When testing code that uses global registries, call the registry's `clear*` function
in `beforeEach` to prevent cross-test pollution.

```typescript
import { clearIngredientRegistry } from '@kitchensink/core';

describe('ingredient registry', () => {
    beforeEach(() => {
        clearIngredientRegistry();
    });

    it('registers an ingredient by name', () => { ... });
});
```

### Accessible Selectors Only

Playwright selectors: `getByRole` and `getByLabel` only. `data-testid` is banned.
`page.waitForTimeout()` is banned. Use `waitForURL`, `waitForSelector`, or
`expect(locator).toBeVisible()`.

```typescript
// Good — accessible selectors
const submitButton = page.getByRole('button', { name: /save recipe/i });
const titleInput = page.getByLabel('Recipe title');

// Bad — data-testid (FORBIDDEN)
const submitButton = page.locator('[data-testid="submit-button"]');
```

This rule applies to all testing layers: unit tests (Testing Library), E2E tests
(Playwright), and component tests.

---

## 8. Documentation

> **Amended 2026-08-12 (v1.7.0) by OWNER RULING**: _"don't be verbose with the comments and don't comment on things
> that are self explanatory — i.e. variables should be self explanatory; if they aren't then they need to have good
> names. Don't have slightly duplicated comments in the same code block."_ The rules below are therefore
> **information-bearing, not positional**: a comment earns its place by carrying what the code does not say.

- A JSDoc block is REQUIRED wherever it carries what the name does not — specifically on every exported
  **function, method, class and type**; on every exported **constant whose unit, consequence or provenance is not
  in its name**; and on anything **deliberate that looks wrong**, any **measured fact with a consequence**, any
  **stated precondition**, and any **gate whose shape resists a naive simplification**.
- An exported **constant whose name fully states its meaning takes NO block**. `MAX_RECIPE_TITLE_LENGTH = 200` is
  complete, and `/** Max length of a recipe title. */` above it is noise. By contrast
  `MIN_RECIPE_INGREDIENT_QUANTITY` keeps its block, because "a smaller value rounds to `0.000` and then violates
  `CHECK (quantity > 0)`" is a consequence no name can carry.
- ⛔ If a name needs a comment to be understood, **rename the identifier** — that is the fix, not prose.
- A `z.infer` TYPE ALIAS adjacent to the schema that authors it takes NO block of its own. In the
  service-owned-contract pattern (§15.2) the zod schema is the single authoritative description of the shape;
  a second block on `export type X = z.infer<typeof xSchema>` two lines below it is the near-duplicate this
  section forbids, not the type documentation it looks like.
- Every source file MUST open with a module-level JSDoc summary, **≤ ~25 lines**. Longer rationale is design
  material: it belongs in an ADR, with at most a one-line pointer from the code.
- **No docstring longer than the body it documents.** This governs functions and methods; a one-line
  `export const` cannot meet it, so the constants rule above governs there instead.
- **No historical narration in code.** Benchmark changelogs, CI run IDs, "this said X until <date>", and
  self-corrections of an earlier revision of the same comment belong in the ADR, the task record, or the commit
  message. Git already stores history.
- **No near-duplicate comments in one block.** Where the same reason is restated two or three ways, keep the
  clearest and let the rest point at it.
- A **`{@link}` MUST resolve to a declaration**; if the target is not in scope, write it in **backticks**
  instead. An unresolved link is dead plain text — no editor navigates it and nothing warns the author, so it
  rots exactly like a stale ADR path. ⛔ **Do NOT add an import to make a link resolve**: an import that exists
  only for a docstring passes `tsc` (JSDoc counts as a use for `noUnusedLocals`) and then FAILS
  `@typescript-eslint/no-unused-vars`, which has no JSDoc awareness — measured against this repo's config, so
  nobody re-litigates it. Two further forms never resolve and must not be used: `{@link import('./x.js').Y}`
  (TypeScript's JSDoc parser stops the entity name at the `(`) and a target wrapped onto the next comment line
  (the leading `*` is read as the target). Also never write the literal opener sequence in prose — the check
  parses comments, so an opener in your own explanation is reported as a dead link. Enforced across `.ts`,
  `.tsx`, `.js`, `.jsx`, `.mjs` and `.cjs` by
  `packages/tools/repoGuards/__tests__/docLinkResolution.test.ts`, which resolves every target through the
  compiler rather than by pattern-matching.
- Non-trivial functions: `@param`, `@returns`, `@throws` tags required.
- Impure functions: `@sideEffect` tag required.
- **`@pattern` on a unit that implements a named design pattern.** One tag per pattern; the text is the
  pattern's name, optionally with what it wraps. A pattern whose intent is already satisfied by a language or
  library feature is declared the same way, naming the feature that satisfies it. Put it LAST in the block —
  the JSDoc grammar gives every line after a tag opener to that tag, so a `@pattern` written mid-block
  swallows the prose below it. ⛔ The tag NEVER restates the orchestration/render layer:
  `@pattern Presentational Component` restates what `@componentKind` already says, it is the
  near-duplicate this section forbids, and the gate rejects it. Scope and enforcement: §11.2.
- Inline comments explain _why_, never _what_.

### Function Comments

```typescript
// Good — detailed JSDoc with params, returns, and throws
/**
 * Searches recipes by ingredient name and optional cuisine filter.
 *
 * Queries the recipe index using full-text search on ingredient names.
 * Returns results sorted by relevance score descending.
 *
 * @param ingredientName - The ingredient to search for.
 * @param cuisine - Optional cuisine filter.
 * @returns Matching recipes sorted by relevance.
 * @throws SearchIndexError if the search index is unavailable.
 */
async function searchByIngredient(ingredientName: string, cuisine?: Cuisine): Promise<Recipe[]> {
    // implementation
}

// Good — simple function, single-line JSDoc is sufficient
/** Returns the display name combining quantity and unit. */
function formatQuantity(quantity: number, unit: string): string {
    return `${quantity} ${unit}`;
}
```

### Interface and Type Comments

```typescript
// Good — every field documented
/**
 * Input for creating a new recipe.
 */
export interface CreateRecipeInput {
    /** The recipe title. Must be 3-200 characters. */
    title: string;

    /** The primary cuisine classification. */
    cuisine: Cuisine;

    /** Number of servings this recipe yields. Must be >= 1. */
    servings: number;
}

// Bad — no field comments
export interface CreateRecipeInput {
    title: string;
    cuisine: Cuisine;
    servings: number;
}
```

### Inline Comments

Use inline comments sparingly for non-obvious logic. Do not comment obvious code.

```typescript
// Good — explains non-obvious business rule
// DynamoDB does not support empty strings, so we store null for empty optional fields
export const recipes = defineTable({
    description: attribute('S').optional(),
});

// Bad — states the obvious
// Create a new date
const now = new Date();
```

### Module-Level File Headers

Each source file should have a top-level JSDoc block summarizing what the module does.

```typescript
/**
 * Recipe search service using OpenSearch for full-text ingredient matching.
 * Supports cuisine filtering and relevance-based ranking.
 */
```

---

## 9. Formatting (Enforced by Tooling)

All formatting is enforced by Prettier and ESLint. These are not discretionary:

- 4-space indentation, spaces (not tabs)
- Semicolons always
- Trailing commas everywhere
- Single quotes
- 120-character print width
- Braces required for all control structures (even single-statement bodies)
- Blank line after block statements and before `return`

### Every package's `typecheck` and `lint` cover everything it owns

A package's `lint` script is spelled exactly **`eslint .`** — never a glob. A glob is a claim about a file tree
that only the tree can settle, and `lib/**/*.ts` looked correct beside a `lib/` directory while the 62
conformance suites in the `__tests__/` next to it were linted by nothing. Correspondingly, the `tsconfig.json`
a package's `typecheck` runs must `include` every `.ts`/`.tsx` the package owns — tests included, because
vitest transpiles without typechecking, so a spec outside the project has no static analysis at all. Where the
emit must be narrower, that belongs in `tsconfig.build.json`, not in the check project.

The two halves are coupled: widening the lint glob without widening the tsconfig makes every newly-matched file
a **fatal parse error**, which is worse than not linting it — ESLint opens the file, runs no rule on it, and the
file still appears in a passing run. Directory-level exclusions (build output, workspace-root `*.config.*`) live
once, in `packages/tools/eslint`. `packages/tools/repoGuards/__tests__/staticAnalysisCoverage.test.ts` enforces
all of this by asking TypeScript's config parser and ESLint's own API for actual project membership, never by
comparing glob text.

### Blank Lines After Blocks

```typescript
// Good — visual breathing room
const title = getTitle();
const servings = getServings();

if (servings < 1) {
    throw new Error('Servings must be at least 1');
}

const result = createRecipe(title, servings);

return result;

// Bad — no breathing room
const title = getTitle();
const servings = getServings();
if (servings < 1) {
    throw new Error('Servings must be at least 1');
}
const result = createRecipe(title, servings);
return result;
```

---

## 10. Exports

- Named exports exclusively.
- Default exports only where framework-mandated: Next.js `page.tsx`/`layout.tsx`, Expo entry.
- React components follow §11.1: no prop selects a behaviour, and no prop carries a component.

```typescript
// Good — named export
export function createRecipeService(db: DatabaseAdapter): RecipeService { ... }
export class ImageProcessor { ... }

// Bad — default export (unless framework-required)
export default function createRecipeService() { ... }
```

### Barrel Files (`index.ts`)

A barrel is permitted ONLY as the target of a `package.json` `exports` entry — the public
surface of a workspace package (§4). Do not add one at any other module boundary. Inside a
permitted barrel, separate type-only exports from value exports.

```typescript
// src/index.ts — the target of this package's `exports["."]`
export { RecipeService } from './RecipeService.js';
export { parseIngredient } from './parseIngredient.js';
export type { Recipe, Ingredient, CreateRecipeInput } from './types.js';
```

Use `// === Section Name ===` separators for logical groupings in larger barrel files:

```typescript
// === Core Exports ===

export { RecipeService } from './RecipeService.js';
export { IngredientParser } from './IngredientParser.js';

// === Types ===

export type { Recipe, Ingredient } from './types.js';
```

---

## 11. React Components

### ⛔ 11.0 react-query fronts every call to one of our services (owner directive)

No component, container or hook calls a service client directly. Every read is a `useQuery` or a
`useSuspense*` read (or an `ensureQueryData` promise handed to `use`), and every write a `useMutation`, so
status, errors, retries and invalidation live in the query cache instead of in hand-rolled `useState`. `ENGINEERING_EXCELLENCE.md` states the principle — _"Treat server data as a cached
snapshot you don't own"_ — and this is the enforceable form of it.

⚠️ **What counts, and what does not.** Three shapes are NOT violations, and naming them here is cheaper than
re-auditing:

- **A direct-to-S3 PUT with a presigned URL.** It reaches AWS, not us; the URL is itself the credential; and
  there is no cache key to own. `useAvatarUpload` wraps its presign **and** PUT in one `mutationFn` because
  the pair is atomic to the caller, not because the PUT needed react-query.
- **`fetch(asset.uri)` to read a locally picked file into a `Blob`.** No network.
- **A fire-and-forget startup probe on an injected `fetch`** (`contractSkew.ts`) — it is the thing that
  REPORTS contract skew, so it sits outside the client funnel by design and renders nothing.

⛔ **Do NOT wrap a SEQUENCE of mutations in an outer `useMutation` where the steps are already mutations.**
Intent is already satisfied (CLAUDE.md §1 — "TanStack mutations ARE Command"), so the wrapper adds machinery
and nothing else — and it can subtract. `useRecipePhotoUpload` was converted this way on 2026-09-12 and
**reverted**: react-query propagates status through its notify manager (asynchronously, correctly), while
`useRecipePhotoUploadQueue` used `uploading` as a **scheduling** primitive that must flip synchronously. The
"settle" effect then fired before the upload began and marked a photo `ok` that never uploaded; eight queue
tests caught it. The cache is a snapshot, not a scheduler. Where a sequence needs a per-step verdict, have it
RESOLVE an outcome value and await that — never infer one from a status flag's edge.

⛔ **A read's first load suspends, under ONE boundary (owner directive).** A read a surface cannot render
without is a `useSuspense*` read under `QueryBoundary` (`@commise/query/boundary`), which composes
TanStack's `QueryErrorResetBoundary` into `react-error-boundary`'s reset — without that reset, Try again
re-renders the cached failure instead of refetching. Suspense owns pending, the boundary owns failed, and the
leaf receives settled data and takes no `status` or `onRetry`.

On web every suspense read sits under `ClientQueryBoundary`. It renders `loading` on the server and through
hydration **unless every key in `prefetchedKeys` already holds data in the cache**. On a prefetched route that data
IS the dehydrated prefetch, so a successful prefetch ships its HTML and a failed one ships the skeleton, with no
server fetch. Build the query options once and pass the same object's key to the boundary and to the read. ⛔ Never
let React's server-error recovery carry a designed degradation: Next reports every client-rendered Suspense boundary
through `onRecoverableError`, so it would file one phantom error per degraded request. The browser query client
retries nothing during the server pass (`createAppQueryClient`), because the Clerk session its retry waits for exists
only in the browser.

⛔ **Chrome above a read's first data-dependent element renders OUTSIDE the boundary** (a frame + results split: the
list, collections and discovery surfaces each ship `*Frame`, `*Results`, `*Loading` and `*LoadError` leaves), so a
pending or failed read never unmounts the search field or the tabs. What the frame needs from inside the boundary
crosses it as a value, never a callback into render: a `useRecoverySignal` counter for heading focus after a
recovered refresh, and a PASSIVE observer (`enabled: false` on the read's own options) for anything the chrome shows
from the settled data, such as discovery's facets.

⛔ **A surface's primary results read whose key changes under a focused input suspends on a `useDeferredValue`
key**, which keeps the previous results on screen, marked `aria-busy` with the design-system `PendingBar`, while
the next key resolves (discovery's `useDeferredDiscoveryCriteria`). The deferred value must be memoized on
primitives, because `useDeferredValue` compares with `Object.is`; and the boundary's `resetKeys` take that settled
value, so a failed read clears once the viewer changes what they asked for. Debounce and deferral are not
alternatives: the debounce limits requests, the deferral keeps results visible.

These stay OFF suspense, each for a stated reason:

| Shape                                                                                  | Why not                                                                                                    |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A mutation                                                                             | A Command, not a render read; its pending state is `busyControlProps` and its error an inline banner.      |
| An `enabled`-gated read                                                                | Suspense forces `enabled`; compose a child that renders only when the condition holds, or keep `useQuery`. |
| Debounced typeahead or disambiguation list, polling, a background refetch or load-more | The query already holds data, or its next keystroke is the retry; the state is inline.                     |
| A lazy chunk                                                                           | `React.lazy` caches a rejection, so a retry cannot recover; its boundary offers none.                      |
| Enrichment the surface renders without (a heading's name, a profile tier)              | Not a read the surface cannot render without; on a suspense read's cache key it costs no second request.   |

⛔ **A failed REFRESH never replaces what is on screen.** TanStack sets `isError` when a refetch fails too, while the
data it already loaded stays in the cache; only `isLoadingError` means there is nothing to show. A suspense read
gets this structurally, and a remaining `useQuery` surface's page error comes from `toDetailQueryView`
(`@commise/features-core`), which takes the query result itself and reads `isLoadingError`, never a hand-written
`isError` branch. A failed refresh of data on screen (`isRefetchError`) is reported by `useRefreshNotice`
(`@commise/query/refresh-notice`) through the `RefreshNotice` primitive (`@commise/ui/refresh-notice`): a polite announcement, a Try again, and focus moved to
the surface's heading only when a retry started from the notice succeeds. A suspense read gets this for free —
`isRefetchError` does not throw into the boundary — and takes the same notice. A group of reads that fail together
(the discover rails share one endpoint) reports ONE notice for the group. Stay silent only where a retry would
change nothing on screen: an editor or form seeded once from the read (a stale base is caught at save by the
409), not a surface showing what the read returned. Two shapes are exempt from the notice, each for its reason:
a typeahead or disambiguation list, whose next keystroke IS the retry (the key changes); and the erasure donation
list, which blocks on ANY `isError` on purpose, because erasure destroys every recipe the viewer is not shown.

⛔ **`useErrorBoundary().showBoundary` escalates ONE kind of failure**: an async failure that starts in an event handler or effect, is not returned into a query or mutation promise (those already reach the boundary, or their designed inline state), and has no designed inline state of its own. Reaching for it anywhere else throws away context — a form, a dialog, loaded rows — that the failure did not destroy.

### ⛔ 11.1 No prop selects a behaviour, and no prop carries a component (absolute law)

Owner rulings, 2026-12-06: "we should NEVER be passing a Boolean or any other prop that changes a component's behavior - we MUST use composition for that"; "Props like disabled doesn’t change the component behavior - it changes how the HTML element appears and its interactivity"; "We shouldn't be passing in components to other components either ... unless absolutely necessary"; on `children`: "Children allowed, props banned". Owner law 2026-12-06. Enforced in review until the NOPROPS guard lands.

**The rule.** No component takes a prop that selects a behaviour or a subtree, and no component takes an element, a component or a render function through a prop: behaviour varies only by composition, in which an orchestration component chooses the right components and nests them as plain `children`. It binds every component in every package and every layer, orchestration included.

**What a component is.** A function, `memo` / `forwardRef` wrapper or Tamagui `styled()` bound to a capitalised name that renders. A hook, an element factory (a lowercase function returning JSX) and a design-artifact card render are not components.

**Every component has one of two kinds.** Every component declares its kind with `@componentKind render` or `@componentKind orchestration` as the last tag of the JSDoc directly above it. A render component holds no data, route or auth hook and chooses no subtree from its own state; it may hold presentation state (focus, measurement, animation) but never chooses a subtree or a behaviour from it. An orchestration component does at least one of: nests our components with element children, reads data, chooses from its own state, provides a context. A `styled()` binding is render by construction and takes no tag.

**Allowed — these kinds of prop and branch, and only these:**

1. **State** — a prop on the closed state list, by name AND type: `checked`, `disabled`, `expanded`, `pressed`, `selected`, `busy`, `invalid`, `hidden` (boolean; `checked` may be `'mixed'`), `open` with `onOpenChange`, `value` with its change handler. A state prop may be forwarded, may gate our own handler (`onPress={busy ? undefined : save}`), and may show its state in a subtree (`busy ? <Spinner/> : <Label/>`, `open && <Content/>`). It may not choose a component type (`const C = open ? A : B`), feed a hook's arguments, or be a `key`.
2. **Appearance** — a closed union mapped to design tokens, with the SAME element tree, handlers, role, accessible name, focus order and motion for every value. A "variant" that adds or removes an element, or changes the role, layout arrangement, focus, dismissal or what a press does, is behaviour.
3. **Data shown** — values the component shows. A nullable data prop may render its own element only as `x != null && <X x={x}/>`, where the element receives the data. A collection prop may show its empty state as `xs.length === 0 ? <Empty/> : <List xs={xs}/>`. Those are the only branches a render component takes on a data prop.
4. **Callbacks** — an event handler prop (`onPress`, `onSave`, `onChange`) the component calls in its own handler, `onSave?.(draft)` included, or forwards unchanged. Its presence never switches the tree.
5. **Data not shown** — identity and inputs: an id passed to a query (`useRecipe(recipeId)`), a list `key` taken from each item (`items.map((item) => <Row key={item.id} …/>)`), a memo, callback or effect dependency. Allowed for data props. A prop's kind is fixed where it is declared, and a value derived from it keeps that kind: a state prop, a boolean, a literal union or an optional callback may not feed a hook's arguments or be a `key`. Dependency arrays are never a use.
6. **Orchestration branching** (owner ruling 2026-12-06, "Orchestration may branch") — an orchestration component picks its pure children from its OWN data and state: a query result, loading, error or empty, a statechart, the route. It never picks them from a prop passed in.
7. **`children`** — typed `ReactNode` (never a function), rendered exactly once as `{children}`, never tested, mapped, counted, cloned or inspected, and nested by an orchestration parent. A component may pass its own `children` on, once and unchanged, as the children of another component.

**Banned:** `kind`, `mode`, `isOwner`, `isEditing` or any other prop not on the state list that reaches a condition choosing a subtree or a handler; an optional callback whose presence switches the tree (`onSave && <SaveBar/>`); a data prop whose derived test selects a subtree, other than the display forms in item 3; a component chosen from a prop (`MAP[kind]`, `as=`, `component=`); an element, component or render function in a prop, at any depth of its type (`footer: ReactNode`, `filters: { panel: ReactNode }`); a render prop; function-as-children; `Children.*`, `cloneElement`, `isValidElement`; a slot in any form, `slot ?? <Default/>` included. A `role` or `accessibilityRole` computed from any prop, state props included, is also banned, because state belongs in `accessibilityState`; that rule is the quality engineer's (2026-12-06), stricter than the owner's "state props allowed", and is not an owner ruling.

```tsx
// Banned — a mode prop selects the subtree, and the selection comes from props even in a "container"
function RecipeContainer({ recipe, viewerId }: Props): ReactElement {
    return recipe.ownerId === viewerId ? <RecipeEditor recipe={recipe} /> : <RecipeReadOnly recipe={recipe} />;
}
// Banned — an element passed through a named prop
<SheetPanel footer={<SaveBar onSave={save} />}>{body}</SheetPanel>

// Allowed — the orchestration component selects from what it owns (a query, a statechart, the route), not from a prop
function RecipeScreen(): ReactElement {
    const recipe = useRecipe(useRecipeIdParam());
    const viewer = useViewer();

    return isOwnedBy(recipe, viewer) ? <RecipeEditor recipe={recipe} /> : <RecipeReadOnly recipe={recipe} />;
}
// Allowed — state forwarded and shown; token-only tone; data rendered when present; children from orchestration
<Button disabled={busy} tone="danger" icon={icon} onPress={remove}>{label}</Button>
<Sheet open={open} onOpenChange={setOpen} title={title} closeLabel={closeLabel} size="content">{form}</Sheet>
```

**Exceptions (element props only).** A third-party API that requires an element or a component (`FlashList` `renderItem`, navigator screens) is necessary by definition, and its callback is stable (module-level or memoised, rows memoised). An element prop on one of OUR components is allowed only when absolutely necessary. An exception is approved by the owner and recorded in the PR description until the exceptions register lands. A prop that selects behaviour has no exception.

**How to remediate (owner, 2026-12-06, verbatim):** "Orchestrational - composition, composition, composition. And inversion of control of we are prop drilling as well as observable data managers or injected streams with projections. These are common react app architecture, which is why reactive functional architecture is a huge thing in react, as is composition." So an orchestration component composes pure children; where data would be drilled through layers, control is inverted (the orchestrator composes the consumer directly), or the consumer reads an observable data manager or an injected stream through a projection (a selector), never a prop chain.

✅ **The fix for a failure:** split the component per behaviour and let the orchestration component that owns the deciding state choose between them; replace an element prop with a compound part nested as `children`.

### 11.2 Naming the pattern — the `@pattern` tag

CLAUDE.md's design-pattern section requires a unit's JSDoc to name the pattern it implements. This section
says **where that binds for components**, because a rule that binds everywhere binds nowhere.

**The measurement that produced this section (2026-09-02, over the committed catalogue at
`docs/generated/components/`).** 224 components carried **zero** `@pattern` tags. That number did not mean
what it looked like: `@pattern` appeared in eight files repo-wide, all eight inside the generator's own
package, because nothing had ever asked for a tag. The house convention was PROSE — `DESIGN PATTERN:` in
**190 files**, `Pattern:` in another 23 — with about twenty component leaves carrying a substantive one
(`Null Object for the loading phase`, `Decorator over RN's Modal`, `Adapter over
@radix-ui/react-dropdown-menu`). ⚠️ A keyword scan of that prose suggested 144 of 224 already complied;
reading the hits in context put the real rate near 11%. Prose is evidence of culture, not compliance —
"visitor" is a human being in `RedactedAnalytics`, "provider" is a hosting provider in `HomeGreeting`,
"factory" is a TanStack query factory in four route pages, and "slot" is a visual slot in six components.
That is the same finding `docgen-components/src/classify.ts` recorded before this section existed, which is
why it extracts only the explicit tag.

**A component MUST carry at least one `@pattern` tag when any of the following holds:**

1. (Removed 2026-12-06, owner ruling: a design-system component no longer owes a tag for being in the design
   system. The numbers are kept because other files cite them. A design-system component still owes one when
   clause 2, 3 or 4 holds, and MAY carry one when it is true.)
2. any of its platform leaves reaches for a **ref API** — CLAUDE.md permits a ref only to wrap a genuinely
   external, non-declarative system, and that permission is itself a pattern claim, made here where it can
   be reviewed;
3. any of its platform leaves has a **boolean prop selecting between two rendered subtrees** — §11.1's
   composition failure, whose resolution is a named shape (or whose "this is display derivation" defence is
   argued in the tag);
4. it declares `@componentKind orchestration` — it decides something, and what it decides
   with is a design choice a reader would otherwise have to re-derive.

⛔ **Clause 2 binds a ref-using MODULE too, not only a component (added 2026-09-03).** Every word of its
reasoning is about the REF and none of it is about being a component, so a `useRef` moved out of a component
and into a hook used to take its justification out of the unit entirely — the catalogue discovers components,
a hook declares none, and the claim survived only as a triage note inside the guard, where no reader of the
hook meets it. Four hooks sat in exactly that position. Enforcement is the same 100%, over the same
anti-stamp rule (`@pattern Hook` is a layer restatement and fails), and the enforced set is a component's
clauses 2 to 4 **plus** every ref-using module under `packages/apps/commise/**`.

**Every other component MAY carry the tag and is encouraged to; its absence is reported as a coverage number
and is never a build failure.** There is no exclusion list, and that is deliberate: route segments
(`page`/`layout`/`error`/`loading`/`not-found`.tsx), icon glyphs and one-leaf wrappers are simply not in
scope. An exclusion list was considered and rejected — it must anticipate every trivial shape in advance and
gets them wrong by name: `ChromeIcon` reads as a glyph and is a Registry keyed by the shared nav model;
`LocaleLayout` reads as a framework file and is a Null Object.

⛔ **A tag that only restates the layer is rejected.** `@pattern Presentational Component`,
`@pattern Container`, `@pattern Orchestration` and the like fail the gate. Without that rule the whole
register is satisfiable by stamping, which would carry no information while reporting green — the outcome
this section exists to prevent, delivered by the gate meant to prevent it. The check still covers the tag of
every design-system component, owed or not (`stampIsChecked`), and no other component that owes no entry.

⛔ **Clauses 2 and 3 are derived from CODE; clause 4 is read from a declared tag, and a tag can be edited.**
An obligation resting on a tag can be escaped by changing the tag to `render` — the gate goes green because the
claim got weaker. Clause 4 is kept because clauses 2 and 3 miss every composition point in the tree. Deleting the tag
leaves the leaf undeclared, which the census counts. Changing it to `render` is caught only for the components pinned
in `DECLARED_ORCHESTRATION`, so a pinned component that stops declaring orchestration fails by name. Components that
are not pinned stay unpinned until NOPROPS T4 checks each tag against the code. **Do not add another clause read from
a tag or from prose without pinning it the same way.**

**What the gate proves and what it cannot.** It proves a claim was made and is not a restatement of the
layer. It cannot prove the claim is TRUE — a `@pattern Adapter` on a component that stopped adapting
anything is a lie with a machine-readable veneer, and only review catches that.

⚠️ `docs/generated/components/index.json`'s `componentsWithPatternTag` is a **raw census over all 224
components, not a coverage target.** It reads 49/224 today and will look like a failing coverage metric; the
target is the gate's empty finding list, not that fraction.

⛔ **Every component declares its kind** (owner ruling 2026-12-06): `@componentKind render` or
`@componentKind orchestration`, except a `styled()` binding, which is render by construction. Undeclared components on
main are counted by the census, which only falls: one key per leaf, held equal to the generator's `undeclared-kind`
findings, so the number is read from `docs/generated/components/` and quoted nowhere else. Module-local components are
checked from NOPROPS T4. This supersedes the ruling of 2026-09-03 that the silent components are a census and not a
backlog, whose premise was that no rule could say which one should have spoken. The failure message names the exact tag
to add. The generator reads the tag and never infers a kind from prose or from code shape.
Until the NOPROPS guard lands, review checks the tag against the code (§11.1).
⛔ Do not teach the register to read a layer out of `@pattern` text:
`Humble Object — the pure render half of the orchestration/render split` sits on a render leaf and contains the word
"orchestration". The ONE part of the undeclared set that is enforced at 100% with no ceiling is a leaf whose `@pattern`
tag names a layer while it declares no kind.

Enforced by `packages/tools/repoGuards/__tests__/patternRegister.test.ts`, over the pure predicates in
`patternRegister.ts`. The same guard carries the triage of every ref site in the tree — CLAUDE.md's
"refs are near-forbidden" rule, made checkable — as a set-equality register with a per-site verdict and a
substantive reason, so a new ref cannot land untriaged and a removed one cannot leave a stale exemption
behind.

### 11.3 Button labels never wrap (owner rulings 2026-12-12 and 2026-12-13)

Every button, on web, iOS and Android, follows these rules at every text size the person can choose.

1. A button label is always on one line. No label wraps to a second line.
2. A button has one height per text size. A long label never makes a button taller. The buttons in a row have the
   same height. All buttons grow together when the person picks a larger text size.
3. When the full label does not fit, the button shows its short label. The short label is its own localized string
   in every locale. It is never the full label cut with an ellipsis. Every button whose full label can fail to fit
   at 320 CSS px at 200% text, or at 300 dp or pt at font scale 2, has a `*Short` message key or a fallback recorded
   under rule 5.
4. The accessible name is always the full label. The words of the visible short label start the accessible name
   (WCAG 2.5.3, Label in Name).
5. When the short label also does not fit, the designer picks the fallback for that button's context and records it
   in the feature's design decision. Allowed fallbacks include:
    - the row's buttons move to separate lines, each at its own width;
    - an icon with the full label as its accessible name (secondary actions with a known glyph only);
    - a build check that holds every locale's short label to the narrowest supported width.
6. These are forbidden on every button, in every context:
    - a label that wraps;
    - a button that runs off the screen, is clipped, or needs a horizontal scroll;
    - a button that is taller, or has bigger label text, on a phone or tablet than on desktop at the same text size
      (width is not covered: a full-width phone button is allowed);
    - an ellipsis, a line clamp, a smaller font, `adjustsFontSizeToFit`, or `nowrap` on the visible label.
7. The shared Button chooses between the full and the short label (an orchestration step; plan 0017 builds it as
   `FitLabel`). A caller passes both strings as data, never measures a label, and never passes a prop that selects
   which label shows (11.1). The choice is valid only where layout sets the button's width.

**Enforced by:** rule 6's size part by `buttonWebSizeNoBreakpoint.test.ts` and `buttonNativeSizeNoMedia.test.ts` in
`packages/tools/repoGuards/__tests__/`; rules 3 and 4, for every `*Short` message key and the native 300 floor, by
`shortButtonLabels.test.ts` in `packages/apps/commise/ui/src/button/__tests__/`. The rest, the web floor and the no-cut
guard included, is checked in review. Existing buttons that do not yet follow these rules are tracked in issue #678.

---

## 12. Environment Variables

Access environment variables using bracket notation, not dot notation.

```typescript
// Good — bracket notation
const apiKey = process.env['RECIPE_API_KEY'];
const dsn = process.env['SENTRY_DSN'];

// Bad — dot notation
const apiKey = process.env.RECIPE_API_KEY;
```

---

## 13. Error Handling

Use typed error classes with corresponding type guards:

```typescript
import { RecipeNotFoundError, isRecipeNotFoundError } from '@kitchensink/models';

try {
    await recipeService.getById(recipeId);
} catch (error) {
    if (isRecipeNotFoundError(error)) {
        return notFoundResponse(error.recipeId);
    }

    throw error;
}
```

Never use empty catch blocks. Every `catch` must either handle the error meaningfully
or re-throw it.

---

## 14. Cross-Platform File Conventions

Implements [Constitution Principle VIII](../.specify/memory/constitution.md#viii-cross-platform-parity-and-code-sharing).
Web (Next.js) and mobile (Expo) are first-class peers — these rules are mandatory
and enforced in code review.

### 14.1 Lockstep Parity (Hard Rule)

- Every user-facing feature MUST ship to **both** web and mobile in the same release.
- A PR introducing a user-facing capability MUST include both web and mobile
  implementations, or it MUST NOT be merged.
- `tasks.md` for any user-facing requirement MUST contain paired web + mobile
  tasks. Reviewers MUST reject task lists missing the mobile counterpart.
- Single-platform rollouts require an explicit waiver recorded in the feature's
  `plan.md` Complexity Tracking table and approved in the PR description.

### 14.2 Shared-Code-First (Hard Rule)

All reasonable attempts MUST be made to share code across platforms. The default
location for new code is a shared workspace; per-platform code is the exception.

| Code type                                | Default location                      | Allowed to fork per platform? |
| ---------------------------------------- | ------------------------------------- | ----------------------------- |
| Domain types, models, validation schemas | `packages/models` (or shared package) | No                            |
| Business logic, pure utilities           | shared package                        | No                            |
| API clients, hooks, query definitions    | shared package                        | No (transport may fork)       |
| State management (stores, reducers)      | shared package                        | No                            |
| UI primitives & design-system tokens     | shared package                        | Render layer only (see §14.3) |
| Screen / page composition                | per-app                               | Yes                           |
| Navigation, routing                      | per-app                               | Yes (Next.js vs Expo Router)  |
| Native-only APIs (haptics, secure store) | `*.native.ts` shim                    | Yes                           |

Duplicating logic across platforms requires a code-review-visible justification
comment (`// PLATFORM-FORK: <reason>`). The comment sits directly above the one statement or declaration it excuses,
and excuses nothing else. `packages/tools/repoGuards/__tests__/crossPlatformLeafDuplication.test.ts` counts the logic a
`.ts(x)` and its `.native` twin share, and fails a pair over its limit.

### 14.3 The `.native.ts(x)` Suffix (Hard Rule)

When a module genuinely requires a platform-specific implementation, the mobile
variant MUST be colocated with the shared/web file using the `.native.` suffix.

**Canonical convention**: `.native.ts` and `.native.tsx`.
**Prohibited**: `.mobile.ts`, `.mobile.tsx`, `.ios.ts`, `.android.ts`
(unless an iOS- or Android-only fork is unavoidable, in which case Metro's
`.ios.*` / `.android.*` resolution is permitted with a `PLATFORM-FORK` comment).

```
src/recipes/
├── RecipeCard.tsx              # Shared + web implementation
├── RecipeCard.native.tsx       # Mobile-only override (Expo/React Native)
├── storage.ts                  # Web (localStorage) + shared interface
├── storage.native.ts           # Mobile (expo-secure-store) implementation
└── RecipeCard.test.tsx         # One test file covers both via shared logic
```

### 14.4 Resolution & Bundler Rules

- Metro / Expo automatically resolves `Foo.native.tsx` over `Foo.tsx` on mobile.
  Imports MUST use the bare name (`import { RecipeCard } from './RecipeCard'`),
  never `./RecipeCard.native`.
- Web bundlers (Next.js / webpack / Turbopack) MUST NOT bundle `.native.*` files.
  If a web build pulls in a `.native.*` file, the bundler config is broken — fix
  the config, do not rename the file.
- A bare `.tsx` file that serves both platforms, because every import it makes resolves per platform, has no
  `.native.tsx` twin. Its docblock carries `@platform shared`, and the component docs then list it for both platforms
  instead of as a web-only singleton. Write it as the LAST tag of the module docblock, because text after a block tag belongs to the tag. The tag is a claim the docs read, not one
  they infer from imports. The generator refuses a claim it can disprove (the refusals are in
  `packages/tools/docgen-components/src/catalog.ts`). A shared file that draws DOM elements is caught only by review.
- Both files MUST export the **same public API** (identical exported names and
  type signatures). Type checking MUST pass for both with the same consumer code.

### 14.5 Review Checklist

PR reviewers MUST verify:

1. New user-facing feature → both web and mobile changes present.
2. New shared logic → lives in a shared package, not duplicated in `apps/web` and
   `apps/mobile`.
3. Any new `.native.*` file → has a same-named non-native sibling with matching
   public API.
4. No `.mobile.*` files introduced.
5. `tasks.md` (if present) lists paired web + mobile tasks.

### 14.6 Native Styling Is Tamagui (Hard Rule)

Mobile UI is styled with Tamagui only (owner rulings 2026-10-31,
[ADR-0080](architecture/decisions/0080-mobile-ui-is-styled-with-tamagui.md)).

- A new native file uses no `StyleSheet` and no `style` or `…Style` attribute. It lays out with `styled()` from
  `tamagui`, or with a design-system primitive, and takes its tokens from `@commise/ui/tamagui-config`.
- An existing file's React Native styling only falls. `nativeStylingRatchet` holds the count per file, and
  `themeColourReadsRatchet` holds the colour reads through `useTheme()` the same way.
- A colour is a theme key (`$paper`), a radius is a radius token (`$md`), and text is set by type role. A raw value
  is a type error under the config's strict style values.
- Tamagui and `@commise/ui/tamagui-config` are imported only by `.native` leaves and the mobile app. The config export
  is native-only and has no web sibling, an exception to §14.3 with `./modal` as the precedent.

ADR-0080 lists every guard that holds this rule.

---

## 15. API Contracts — the service OWNS its wire types

**The rule:** for every HTTP service in this repo, the **service** is the single authoritative source
of its wire contract. That contract is expressed as an **OpenAPI document generated from the
service's own DTOs**, and every client consumes **types the service owns**. A client package MUST NOT
re-declare a request or response shape it does not own.

### 15.1 Why this is a hard rule, not a preference

A hand-written client type is a **second, independent representation of one piece of knowledge** — the
wire contract — and it is the most expensive kind of duplication this codebase can carry, because the
two copies drift _silently_ and the drift surfaces at the worst possible layer.

Measured on 2026-08-11, before this section existed: `@kitchensink/recipe-service-client` declared 276
lines of types and `@kitchensink/food-service-client` 144, and **neither imported anything from the
service it speaks to**. No service had `@nestjs/swagger` installed; no service emitted OpenAPI. So a
backend change that altered a response shape did not break any consumer's `typecheck` — the client
went on asserting its own beliefs about the server. The only place the mismatch could surface was an
end-to-end run against a live deployment: a **~50-minute Android emulator job** for mobile, or
production.

That is the failure this section exists to make structurally impossible. Contract drift must fail at
**`typecheck`** (~1.6 minutes), not in e2e, and never in production.

> **⚠️ Correction to the paragraph above (2026-08-11), because reading it uncorrected leads you to build
> the wrong thing.** The "neither imported anything from the service" figure is literally true and
> materially misleading. `packages/shared/recipe-core` **already owns the recipe DOMAIN types** —
> `Recipe`, `RecipeDetail`, `CreateRecipeInput`, `PaginatedResponse`, `Collection`, `RecipePhoto`,
> `RecipeVersion` — with runtime **zod** schemas, and it is imported by 78 recipe-service files and 13
> client files. The 276 lines are the **residue**: the endpoint envelopes recipe-core does not cover. So
> the duplication axis is `client types.ts` ↔ the service's own `*.types.ts`/`*-response.dto.ts`
> (~25 pairs), NOT "client vs service" wholesale.
>
> **Therefore: a contract package REUSES recipe-core type-only and never re-declares its types.**
> Re-declaring `Recipe` or `PaginatedResponse` to achieve a literally-dependency-free package would
> manufacture the exact drift this section exists to prevent.

### 15.2 The required shape (owner-approved 2026-08-11)

**Zod is AUTHORED IN THE SERVICE. The schema package is a committed COPY of it.**

```
packages/services/<service>/src/**/*.schema.ts   ← zod authored HERE, beside the
                                                    controller it serves, and used
                                                    directly for request validation
                        │
                        │  copy  (turbo: $TURBO_ROOT$ inputs — NOT dependsOn; see 15.2.5)
                        ▼
packages/schemas/<service>/        @kitchensink/schema-<service>  — GENERATED, committed
├── src/schemas.ts                 the zod, assembled from the service's *.schema.ts
├── src/types.ts                   `z.infer` types
├── src/contractHash.ts           hash of the service's schema sources
├── src/index.ts                   barrel — named exports only
└── openapi.yaml                   DERIVED from the zod, for oasdiff / docs / integrators
                        │
                        ▼
packages/clients/<service> → web + mobile    (depend on the leaf, never on the service)
```

Two constraints drove this shape, and both are non-negotiable:

- **Authoring lives in the service.** A contributor adding an endpoint must not have to edit a second
  package to describe it — that is how a contract drifts or the practice gets abandoned.
- **The package lives under `packages/schemas/`.** Not nested in the service, not under
  `packages/services/`.

Together they force a copy, and the copy is accepted deliberately. Naming it plainly matters: **the
"generation" of `schemas.ts`/`types.ts` is a file copy**, not a transformation. Zod schemas are runtime
values, so they cannot be derived from themselves; and every package here exports raw `./src/*.ts`
(see `recipe-core`, the recipe client), so there is no bundle-into-`dist` path that would let a build
inline them instead. The alternatives were a client dependency on the service package (drags the server
graph into web and mobile) or moving the package next to the files (rejected — the location is fixed).

⚠️ **THE COPY'S LOAD-BEARING CONSTRAINT — enforce it in code, not by convention.** A `*.schema.ts` file
may import **only `zod` and other `*.schema.ts` files**. A single import of a service internal — a DAL
type, a drizzle schema, a Nest symbol — either breaks the copied package outright or pulls the server
graph into every client. This WILL be violated: `RecipeSearchResponse.facets` already takes its wire type
from `../dal/search.dal.js`, which is this exact leak in shipped code. A lint rule and/or a generate-time
check must fail loudly, naming the file and symbol.

1. **Derivation flows one way: zod → `z.infer` types, and zod → `openapi.yaml`.** Zod is the authored
   source. `openapi.yaml` is a **derived artifact for external consumption** — `oasdiff`, docs,
   integrators — and is **NOT a codegen input**. Deriving types _through_ OpenAPI was rejected: JSON
   Schema cannot express `readonly`, branded types, or template literals, and discriminated unions
   flatten without explicit `oneOf`/`discriminator`, so it would degrade the strong gate (typecheck) to
   serve the weak artifact.

    The schema package is a copy of the service's zod and **depends on the service** in turbo — never the
    reverse. Nothing in the schema package is hand-edited: to change a contract you edit the service's
    `*.schema.ts` and regenerate. The service consumes its own zod for request validation (via
    `nestjs-zod`'s `createZodDto`), so server and clients validate against one authored definition.

2. **The schema package exports BOTH the types and runtime zod schemas.** A consumer gets compile-time
   types and a runtime validator from one place, so a boundary can be checked at both layers without a
   second representation.
3. **It carries no runtime dependency on the service's graph** (no NestJS, no drizzle, no aws-sdk), so a
   client can depend on it without pulling a server in. An `import type` dependency on a shared domain
   package such as `recipe-core` is fine — it erases at compile time.
4. **Every client imports its wire types and zod from the schema package.** `types.ts` in a client holds
   only genuinely client-side types (config, options, its own error shapes) — never a wire shape.
5. **Three drift layers, each catching what the others cannot. All three are required:**
    - **Rebuild (turbo): use `inputs`.** `$TURBO_ROOT$`-anchored `inputs` covering the service's
      `*.schema.ts` sources, so content hashing rebuilds the package automatically.

        `dependsOn` is not forbidden on principle — it is the intuitive spelling, and where the graph
        permits it, it works. Two things to know before reaching for it. **First, for most services here it
        is unavailable**: a service that devDepends on its own client (a real contract-test tier driving the
        published client against the booted app) closes the cycle `client → schema → service → client`, and
        turbo rejects the graph outright. Measured 2026-08-12: `recipe-service` and `food-service` both do
        this; `identity` does not, and has no client package at all, so the edge would build there.
        **Second, ordering was never the requirement** — the generated files are committed and `build` only
        compiles what is already on disk, so what this layer actually needs is cache INVALIDATION, which
        `inputs` delivers on its own.

        So `inputs` is the uniform choice: it is sufficient everywhere, and it means the three services do
        not diverge on mechanism for a reason (the presence of a self-client devDependency) that has nothing
        to do with contracts. Adding the edge where it happens to build would be a per-service special case
        whose justification is invisible from the file you are reading. If you need it — a future service
        with a genuine ordering requirement and no cycle — add it **alongside** `inputs`, never instead, and
        record why in that package's turbo block.

    - **Correctness (CI):** regenerate and fail on any diff against the committed artifacts. This is the
      strong gate — it is what catches generated output that someone hand-edited.
    - **Skew (runtime):** a `CONTRACT_HASH` over the service's `*.schema.ts` sources, embedded in both the service
      and the schema package and asserted equal at service boot. This catches a **deployed** service
      running ahead of a consumer's pinned schema — invisible to both layers above, and the live case for
      mobile, where a released binary cannot be updated in step with a backend deploy.
    - `oasdiff breaking` against the base branch is worth adding, with a known limit stated honestly:
      `@nestjs/swagger` emits **no response schema** for a handler returning an `interface`, so until
      every response type is a decorated class that check is blind to response changes — most of what
      actually breaks a client.

6. **One document per service, and it REPLACES any hand-written predecessor.** A generated document added
   alongside a hand-maintained one makes the problem worse.
    - `specs/001-commise-recipe-app/contracts/api.openapi.yaml` — 2810 hand-written lines that **57
      source files cite as their authority**, verified by nothing — is **superseded** by recipe's
      generated document. Citations get repointed; the old file is marked superseded. Two documents both
      claiming to be normative is the state this section exists to end.

> **Superseded design note.** An earlier draft of §15.2 put the contract in `packages/contracts/<service>`
> and linked it to the DTOs with `implements` (contract owns the type, DTO owns the validation). That was
> replaced by the owner-approved shape above, which generates types **and zod** and points the turbo
> dependency schema → service. The `implements` draft's one durable finding still applies as a hazard to
> handle, not a reason to deviate: codegen cannot express a discriminated union (`IngredientSuggestion`)
> or an intersection (`Collection`) from a decorated class without explicit `oneOf`/`discriminator`
> handling. Handle those explicitly — a generated schema that silently flattens them to `object` is a
> contract that lies, which is worse than no contract.

### 15.3 Third-party APIs are the OPPOSITE case — do not "converge" them

For an API we do **not** own (USDA FoodData Central, Clerk, Vercel), there is no service of ours to own
the type, and the upstream contract cannot be trusted. Those clients **validate at the boundary with a
runtime schema** (zod) and may legitimately declare their own types.

`packages/clients/usda` is the reference implementation: `schemas.ts` validates the **raw upstream wire
shape** the moment a body arrives, and deliberately differs from the normalized public type the client
returns. **Do not delete those schemas in the name of this section, and do not add an OpenAPI contract
for an API we do not serve.** §15.1's reasoning does not apply: duplication is only wrong when one side
could have been derived from the other, and here it could not.

### 15.4 Input validation — one parse at the boundary, and the database schema is its FLOOR

**The rule:** every input a service accepts is **parsed at the boundary against the service's own authored
zod** — the same `*.schema.ts` §15.2 already requires — before any branch, any write, and any outbound call.
Downstream code receives a parsed type. It never re-checks an `unknown`, and it never hand-writes its own
error path.

§15.1–15.3 decide **who authors** the contract. This subsection decides **where that contract runs**. A
service can satisfy every word of §15.2 and still accept anything, so these are separate obligations.
Portfolio-wide obligation: [`specs/governance-rules.md` GR-016](../specs/governance-rules.md). Reasoning and
rejected alternatives: [ADR-0015](architecture/decisions/0015-input-validation-at-every-boundary.md).

**Measured 2026-08-11, before this subsection existed** — validation is three different mechanisms and one
service has none:

| Service                         | `ZodValidationPipe` | `createZodDto` | State                                                                     |
| ------------------------------- | ------------------- | -------------- | ------------------------------------------------------------------------- |
| `@kitchensink/recipe-service`   | 18                  | 26             | furthest along, **19 files still on `class-validator`** — two mechanisms  |
| `@kitchensink/food-service`     | **0**               | **0**          | **no pipe at all** — `@Body() body: unknown` + per-method `safeParse`     |
| `@kitchensink/identity-service` | 3                   | 4              | smallest surface; `PATCH /users/me` is the wrong-pipe case (15.4.4 below) |

> ⚠️ **Two corrections to that table, measured 2026-08-12 — read these before using its numbers.**
>
> 1. **"19 files still on `class-validator`" is a MENTION count, not an importer count.** `grep -rl "from
'class-validator'"` over service sources (excluding `dist`) returns **one** file:
>    `packages/services/recipe-service/src/search/dto/searchRecipes.query.dto.ts`. The other 18 mention the
>    string in JSDoc **about migrating away from it**. Recipe is **one file** from one mechanism, not nineteen —
>    a difference that changes whether this is a task or a project. **Count importers, not mentions.**
> 2. **Identity is now 6 / 6**, and **food's fix is in the working tree but uncommitted** (5 / 3). Committed
>    `main` still has food at 0 / 0, which is what makes food the standing proof that §15.2 and §15.4 are
>    independent: it has a schema package, a derived `openapi.yaml`, and no validation.

Food's shape is the instructive one: because each method hand-writes its own `safeParse` and its own message,
a **wrong-typed field**, a **missing field** and an **unknown key** all come back as
`{ error: 'Empty name' }`. Three different failures, one wrong answer — the caller cannot fix any of them.

1. **One mechanism per service, and it is `createZodDto` + `nestjs-zod`'s `ZodValidationPipe`.** Bodies, path
   params, query params and any header a handler reads go through it. No second DTO, no `class-validator`
   decorator set alongside it, no per-method `safeParse`. Two mechanisms in one service means two error
   contracts and two sets of edge cases, and which one a route gets becomes a per-file accident.
2. **Validation failure has ONE path per service** — a `400` that names the offending field(s). A
   hand-written message per method is how three distinct failures collapse into one string.
3. **`@Body() body: unknown` is banned.** It moves the parse into the method body, where it is optional by
   construction and gets skipped on the next endpoint someone adds.
4. ⚠️ **`createZodDto` requires `nestjs-zod`'s `ZodValidationPipe`. Under Nest's own built-in
   `ValidationPipe` it validates NOTHING while looking correctly wired.** The schema is present, the DTO is
   referenced, the route reads as validated, and no input is checked. This already bit identity on
   **`PATCH /users/me`** — a route that writes user data. It is invisible in review by construction, so the
   only thing that catches it is a test that posts a **known-bad body to a real route** and asserts the
   `400`. Write that test per controller.
5. ⚠️ **`z.object()` strips unknown keys silently; `z.strictObject()` rejects them.** **`z.strictObject()` is the
   portfolio default for every MUTATING request body** (`POST`/`PUT`/`PATCH`/`DELETE`-with-a-body), ruled
   2026-08-12 — see **§15.5.2**, which closed GR-016 OPEN-GR-016-B. Plain `z.object()` is permitted only where a
   forward-compatibility reason is **documented at the schema**, which in practice means a **read** surface such
   as a query string. Inheriting zod's default by accident means a client that misspells a field gets a `200`
   and no write.
6. **The surfaces a pipe never sees are in scope.** A Nest pipe covers HTTP only:
    - **Queue and event consumers** — `packages/services/recipe-workers/src/handlers/*`, food's
      change-refresh / SQS consumers. An SQS body is a string the producer chose; parse it against an
      authored zod before it becomes a job.
    - **Webhooks** — `packages/services/identity-webhooks/src/handlers/*`. `identityWebhook.ts` verifies the
      **svix signature**, and that stays. **But a signature proves ORIGIN, not SHAPE.** A correctly signed
      Clerk payload whose fields moved or went null is still an unvalidated body being written to the
      identity database. Verify the signature **and then** validate the schema — never one instead of the
      other.
7. **Nothing reaches a database or another service unvalidated.** A DAL is not where input first meets a
   constraint. On a service-to-service call — recipe → food, and identity's erasure fan-out
   (`packages/services/identity-webhooks/src/common/erasureFanout.ts`) →
   `POST /api/v1/internal/account/erasure` on recipe and food — the **outbound body is validated against the
   callee's schema-package zod before the call**, and the **inbound response is validated on receipt**.
   "Internal" is not a synonym for "trusted".
8. **THE FLOOR: every input field that writes a bounded column is validated at least as strictly as that
   column can store.** Numeric range, string length, precision/scale, enum domain, nullability. A value the
   column cannot hold is a **`400` at the boundary**, never a failed `INSERT`.

    The live defect: five int-backed recipe wire fields — `servings`, `prepTimeMinutes`, `cookTimeMinutes`,
    `totalTimeMinutes`, `timerSeconds` — had **no upper bound** while writing `integer` (`int4`) columns
    capped at **2,147,483,647**. `servings: 9999999999` **passed validation** and failed at the `INSERT`:
    **a 500 that should have been a 400**, on a plain user input.

    ⚠️ **This is an ASSERTION about two independently authored artifacts, NOT a derivation between them.**
    **Zod is never generated from drizzle, and a wire type never imports a storage type** — that coupling is
    exactly what §15.2 removed when it flagged `RecipeSearchResponse.facets` taking its wire type from
    `../dal/search.dal.js`. The `*.schema.ts` import constraint is **unchanged** by this subsection. The two
    artifacts stay independent and must agree in **one direction only**: the wire bound is at least as tight
    as the column.

    **And a floor is not a target.** Recipe's text columns are `text()` — **unbounded** in PostgreSQL — so a
    length limit on a title, a step or a note is a **product decision with no storage floor to derive from**.
    "The column allows it" is not an argument for accepting it.

9. **No request-derived value may reach `sql.raw()`.** `sql.raw` **bypasses parameterisation by design**.
   Measured 2026-08-11, only three sites pass it a non-literal, and all three take a config value or a module
   constant, so **none is currently reachable from user input**:
   `packages/services/recipe-service/src/search/dal/search.dal.ts`, and recipe-workers'
   `erasureSweeper.ts` / `erasureOrphanSweeper.ts`. Preserve that. Where a request legitimately selects an
   identifier (a sort column, a partition), the **validated enum maps to a closed allowlist of literals in
   code** — the request supplies the key, never the SQL fragment.
10. ⛔ **Response validation is DEFERRED, deliberately — do NOT "complete" it.** No service validates its own
    responses, and that is an owner decision: TypeScript at the boundary plus client-side validation on
    receipt (rule 7) were judged sufficient for now. Adding server-side response parsing **undoes a
    decision** rather than closing a gap. The cost is recorded honestly instead of hidden — §15.2(5)'s
    `oasdiff` blind spot means response changes are weakly gated — but that is an argument about the drift
    gates, not a licence to reverse the deferral. Reversing it needs its own proposal.

> **Why rule 7's receipt-validation is not rule 10's response validation.** A **consumer** parsing what it
> received is defending itself and can do so unilaterally. A **producer** validating what it emits is a
> different, deferred obligation. Requiring the first does not quietly enact the second.

### 15.5 Conformance for every NEW service, client and app — and what happens when input is REJECTED

§15.2 and §15.4 are written as obligations on **existing** code. This subsection is what makes them binding on
code that does not exist yet, and it is where the **failure** side of the boundary parse is decided. Portfolio
obligations: [`specs/governance-rules.md`](../specs/governance-rules.md) **GR-017** (conformance), **GR-018**
(rejection), **GR-019** (identifiers), **GR-020** (dual-signal principals). GR-017 §17-e carries the fourteen
things a feature spec must state and marks which of them are mechanically checkable.

#### 15.5.1 A new package owes its obligations on the day it is created, and the gate must DISCOVER it

A **new deployable HTTP service** owes, from its first commit: authored zod at `src/**/*.schema.ts`; a
`contract:generate` script; a committed `packages/schemas/<service>` with the derived `openapi.yaml`; a
`CONTRACT_HASH` assertion **at boot**; **`nestjs-zod`'s** `ZodValidationPipe` registered; `z.strictObject()` on
mutating bodies; a parse on every non-HTTP ingress it owns; and the four test tiers §7.1 requires of a
deployable. A **new client or app package** owes: zero declared wire shapes, imports of type **and** zod from
the schema package, **response validation on receipt**, outbound bodies validated against the **callee's** zod,
and a contract-skew guard (`packages/clients/{food-service,recipe-service}/src/contractSkew.ts` is the pattern).

⚠️ **A conformance test that enumerates services or clients from a hardcoded list is itself the defect.** A list
is a thing to forget, and the package created next week will not be on it. Every gate discovers its subjects
from `packages/services/*/package.json`, `packages/clients/*/package.json`, `packages/schemas/*/package.json`
or `git ls-files` — the pattern already used by
`packages/tools/repoGuards/__tests__/appServiceDependency.test.ts` (discovers services, scans `git ls-files`,
counts type-only imports as violations) and by `scripts/contractOwners.mjs` `discoverContractOwners`.

⚠️ **`*.schema.ts` is an overloaded suffix — a globbing gate must not treat every match as a wire contract.**
Each service also has `src/config/env.schema.ts`, its Zod **environment** schema, which is deliberately not
published. `@kitchensink/contract-gen`'s `discoverAuthoredSchemas` already owns the exclusion (exact relative
paths, each with a reason, failing on a **stale** entry, and separately rejecting an authored wire schema that
imports an excluded sibling). A new gate reuses that list rather than inventing a second one.

**The honest state of enforcement is recorded in GR-017 → _Enforcement_, including the gates that do NOT exist**
(clients-declare-no-wire-types, `z.strictObject()`, and the storage-floor mapping-completeness assertion). Read
it before assuming a rule here is checked.

#### 15.5.2 `z.strictObject()` for mutating bodies (closes GR-016 OPEN-GR-016-B)

Every mutating request body uses `z.strictObject()`. Plain `z.object()` needs a documented
forward-compatibility reason at the schema. The trade is genuine in both directions — rejecting unknown keys
catches a client's typo, accepting them lets a newer client talk to an older service — and the ruling picks the
direction whose failure is **visible**: on a mutating body a stripped unknown key is a `200` **plus a silent
partial write**, so the caller is told it succeeded and the stored data is not what it sent.

#### 15.5.3 The storage floor is a per-service parity TEST — and it is ALREADY BUILT (closes GR-016 OPEN-GR-016-A)

§15.4(8)'s floor is enforced by a test, not a review checklist — a checklist cannot survive a migration six
months from now. ✅ **The mechanism exists**: `@kitchensink/contract-gen`'s `auditStorageCapacity` /
`collectBoundedColumns` / `formatStorageCapacityFindings`
(`packages/tools/contract-gen/src/storageCapacity.ts`), wired by a `storageCapacity.test.ts` in **all three**
services (`recipe-service/src/database/__tests__/`, `food-service/src/db/schema/__tests__/`,
`identity/src/types/schema/__tests__/`). **A new service copies that pattern; it does not invent one.** Four
properties are load-bearing:

1. It lives in the **service**, not in the schema package and not in the wire schemas.
2. **It is an assertion over two independently parsed models, never a derivation.** It takes the drizzle tables
   as `unknown` and reads them **structurally** through drizzle's registered symbols
   (`Symbol.for('drizzle:Columns')`), so `contract-gen` carries **no `drizzle-orm` dependency** — it is imported
   by all three services and must not drag an ORM behind it. It reads zod bounds through the **public**
   `z.toJSONSchema`, not zod internals, which is what makes `.optional()`/`.nullable()`/`.default()`/`z.coerce`
   unwrap without a hand-rolled walker. ⛔ Do **not** "tidy" this by adding a `drizzle-orm` dependency or by
   reaching into zod's internals.
3. The field→column **mapping is supplied per service by the caller**, because two wire fields may write one
   column and a column may be written by none — that knowledge is genuinely the service's.
4. **The audit is exhaustive over COLUMNS.** Every bounded column is either bound to the fields that write it or
   declared not-client-writable **with a reason**, so a new `varchar(n)` or `smallint` fails the gate the day it
   is added. `stale-account` and `duplicate-account` findings keep the bookkeeping honest in the other direction.

#### 15.5.4 ONE rejection path, the cause in a `reason`, and an invalid payload is NEVER retried

Every boundary rejection takes **one** code path per ingress and produces **one** structured shape whose
`reason` names the cause. **A credential/signature failure and a shape failure are equally invalid and MUST NOT
have two different behaviours** — they differ only in `reason`. An invalid payload is **never retried**: it
cannot become valid by being sent again, so retrying converts a producer's bug into sustained load. (A
**transient dependency** failure is a different condition with a different `reason` and MAY retry.)

⚠️ **For a signature-verifying third-party sender, "not retried" means answering `2xx` — but ONLY for a SHAPE
failure.** svix (Clerk) and Stripe retry on **any** non-2xx (Stripe for 72 hours), so returning `400` for a body
that cannot parse _requests_ the retry storm this rule forbids. Answer `2xx`, and record the rejection in the
response body, in structured logs with its `reason`, in a per-`reason` counter, and **alarm on that counter**.
**Reject the content, accept the delivery.**

⛔ **A SIGNATURE failure on the same endpoint is answered NON-2xx, and collapsing the two onto one status breaks
something either way.** "Not retried" applies to input that **cannot become valid**. A signature failure has two
possible causes and both argue against `2xx`: the caller may not be the real sender (and on a public endpoint the
signature is the _only_ trust boundary, so a `2xx` tells a forger the forgery landed), or the caller **is** the
real sender and **our** signing secret is stale — a **transient, operator-fixable** condition where the sender's
retry window is exactly the recovery mechanism. Answering `2xx` there says "delivered" and discards every queued
real event permanently, behind a green check. **That incident is on record in this repository** (a dropped
`user.created` left Clerk holding a user the database did not), and an earlier revision of
`packages/services/identity-webhooks/src/common/handlerPipeline.ts` caused it by returning `2xx` for both.

So the rule is **one path, one shape, one `reason`, one counter** — with the **status derived from the `reason`
by a single complete lookup**, so adding a reason fails to compile until its retry disposition is decided.
`WEBHOOK_REJECTION_STATUS` (`shape → 200`, `signature → 401`) in that same file is the reference. The question a
status answers is **"would a redelivery ever succeed?"**

None of this generalises to our own callers: an endpoint called by our own services or clients returns the
`400`/`403` §15.4(1) requires (they do not blind-retry, and a `2xx` would hide a fixable bug from the party able
to fix it), and an ingress with no caller at all (SQS, EventBridge) dead-letters once with the `reason` and
alarms on DLQ depth.

⛔ **A rejected event is NOT recorded as a row.** An invalid payload has no trustworthy identifier, and a table
whose identity column is `NOT NULL` forces the writer to invent one — the sentinel §15.5.5 forbids. This is
live: `webhook_events.identity_id` in the identity database is `text NOT NULL`. The log line, the counter and
(where applicable) the DLQ entry **are** the record, which makes them load-bearing rather than decorative — a
rejection nobody can see is indistinguishable from a success.

#### 15.5.5 Identifiers are never sentinels

No identifier — a user id, a producer name, a tenant, a principal — may be `'unknown'`, `'none'`, `''`, `'n/a'`
or `0`, anywhere it is **stored**, **put on a wire**, used as a **map/cache key**, used as a **metrics
dimension**, or **compared in a branch**. (A sentinel in a log _message_ is prose; in a structured log _field_
it is data.) An id is **REQUIRED** wherever one is consumed and is typed as required, never
optional-with-a-default. The sole exception is a **create/upsert**, where an absent id is **generated** (ULID).
An identifier that cannot be resolved is a **rejection** (§15.5.4), never a placeholder — a sentinel is silently
wrong in every aggregate it touches, is indistinguishable from a real value afterwards, and when the id is a
principal it means an authorization decision was made by a string literal. A legitimately absent relationship
is `NULL` and `| null`, which is checkable; a magic string is not.

#### 15.5.6 Where two principals are asserted, require BOTH and reject on mismatch

Where a request carries both a **transport-asserted** principal (a token `sub`, an EventBridge `source`) and a
**payload-asserted** one, both are REQUIRED, the transport signal must **resolve through a version-controlled
registry to a name** (an allowlist that only answers yes/no cannot attribute a counter or a quota), the two must
be **equal**, and a mismatch is a **rejection** — never resolved by preferring one signal, and the
payload-asserted value is **never** trusted on its own. The registry mapping must be **injective, asserted at
boot**, and must be committed data rather than a table: a runtime write would change a trust boundary with no
review and no deploy. The transport signal proves **origin**, the payload field states **intent**, and a
disagreement is real evidence — a misconfigured producer, a payload copied between environments, an attempt to
spend another principal's quota. Precedent: PR #39 removed the trusted `x-authorizer-context` header from the
identity service because a client-suppliable header behind a public ALB is forgeable; a payload field the sender
controls is the same problem one layer in.

### Rules

1. A `packages/clients/*` package MUST NOT declare a type describing a request or response body of a
   service in `packages/services/*`. Import it from that service's contract package.
2. Every HTTP service MUST emit an OpenAPI document from its DTOs, committed, with the drift and
   breaking-change gates wired in CI.
3. A new endpoint is not complete until its types are reachable from the contract package. "The client
   will add the type" is a contract fork, not a task.
4. A third-party API client MUST validate responses at the boundary with a runtime schema, and MUST NOT
   be given a hand-written OpenAPI document for an API we do not serve.
5. Where this section and an existing hand-written client type conflict, **this section wins** — the
   client is the one that changes.
6. Every service input — HTTP body/params/query, queue message, event, webhook payload — MUST be parsed at
   the boundary by the service's authored zod, through **one** mechanism per service with **one** `400` path.
   `@Body() body: unknown` is banned; a signature check is not a schema check.
7. Every input field writing a **bounded column** MUST be validated at least as strictly as that column can
   store, **asserted** — never by generating zod from drizzle or importing a storage type into a wire schema.
8. A request-derived value MUST NOT reach `sql.raw()`. Request-selected identifiers map through a validated
   enum to a closed allowlist of literals.
9. Server-side **response** validation MUST NOT be added while §15.4(10)'s deferral stands. Consumer-side
   validation **on receipt** is required and is a different obligation — do not conflate them.
10. A **new** service or client package MUST satisfy §15.5.1 from its first commit, and every conformance gate
    MUST **discover** its subjects from the filesystem. A hardcoded list of services or clients in a
    conformance test is itself a violation, because it cannot see the next package.
11. Every **mutating** request body MUST use `z.strictObject()` (§15.5.2). Plain `z.object()` requires a
    forward-compatibility reason documented at the schema.
12. Every boundary rejection MUST take **one** path per ingress carrying the cause in a `reason` field, and an
    **invalid** payload MUST NOT be retried — which for a signature-verifying third-party sender means
    answering **`2xx`** on a **shape** failure, with the rejection recorded, counted **and alarmed**. A
    **signature** failure on that same ingress MUST answer **non-2xx**, because it may be our own stale secret
    and the sender's retry is the recovery (§15.5.4). The status MUST come from **one complete reason→status
    lookup**, never a second branch. A rejected payload MUST NOT be written as a row.
13. An identifier MUST NEVER be a sentinel, and MUST be required everywhere it is consumed except on a
    create/upsert, where it is generated (§15.5.5). Where two principals are asserted, **both** are required
    and a mismatch is a rejection (§15.5.6).

---

## 16. Persistent-Schema and Task-Identifier Uniqueness

**Normative rule**: [`specs/governance-rules.md` GR-021](../specs/governance-rules.md#gr-021-one-declarer-per-table-name-and-one-definition-per-task-id).
**Reasoning and rejected alternatives**: [ADR-0018](architecture/decisions/0018-per-sender-webhook-dedup-tables.md).

Two identifiers in this repository are joined on by other documents and by migrations, so a duplicate is a wrong
answer that reads like a right one. Both were found by accident on 2026-08-12, and both are now gated.

### 16.1 A table name has exactly ONE declarer

Feature 010 planned a `webhook_events` table for Stripe dedup. That name already ships in the same database, for
Clerk/svix dedup, keyed `svix_id text PRIMARY KEY` with `identity_id text NOT NULL` and a disjoint column set. Two
tables under one name is a migration that fails at deploy — or one that succeeds and corrupts dedup for **both**
senders. The same sweep found feature 011 planning a second `recipe_versions` while the recipe service already ships
one, forking a `(recipe_id, version_number)` sequence that has a single writer.

1. A table name is declared by **one** owner: one feature, or one shipped package. This binds across features,
   between a feature and shipped code, and between two shipped packages — **including when the two live in
   different logical databases**, because the name is how humans and tools identify the table.
2. A spec **declares** a table by writing its DDL in a fenced ` ```sql ` (`CREATE TABLE`) or ` ```ts `
   (`pgTable('…')`) block. Prose naming a table is a **reference**, which is normal and correct — a feature that
   reads another's table is not claiming it. A prose-only declaration is **invisible to the gate**, so writing the
   DDL is the author's obligation, not the tool's problem.
3. A **not-yet-implemented** feature MUST NOT `CREATE TABLE` a name that already ships: the statement can only fail
   or clobber. To reuse the table, the **owning service** writes it and the feature calls that service.
4. A table with more than one writer is a design smell to resolve, not to document. The three ways out, in
   preference order: **rename** one, **namespace per writer**, or model **one shared table with a discriminator** —
   and the last is a real migration of a live table, so it needs the constraint analysis ADR-0018 works through,
   not a hunch.

### 16.2 A task identifier is DEFINED once per `tasks.md`

Feature 007 defined eight IDs twice — 60 checkbox lines for 52 IDs — so a traceability row could be closed by the
wrong task and `Depends on: T-043` had no single referent.

1. A **definition** is the line carrying the done-state: a checkbox item, or (in a file using no checkboxes at all)
   a heading. Every other appearance — a `Depends on:` continuation, a matrix row, a node in a fenced dependency
   graph, prose — is a **reference**, and repeating a reference is correct.
2. One task serving two user stories is **defined once**, tagged with every story it serves, its second site a
   **non-checkbox pointer**. Two different deliverables get two identifiers.
3. An identifier's suffix is part of it: `T001`, `T001a` and `T001-alb` are three different tasks.

### 16.3 The gates PARSE, they do not grep — and they DISCOVER, they do not enumerate

A text-matching gate written in this repository passed against deliberately broken code because the docstring above
it contained the words the gate searched for. Four more measured reasons, all from this tree:

| A text gate would…                               | Because                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------- |
| report ~30 phantom duplicate task IDs in 007     | its dependency graph is a fenced block full of `[T-001]` nodes       |
| manufacture ~50 more in 001                      | a `T\d+` match truncates `T001-alb` and `T005-core` to `T001`/`T005` |
| see **3** of this repo's tables, not all of them | drizzle writes `pgTable(` and the name on different lines            |
| count a commented-out `CREATE TABLE`             | SQL comments and string literals name tables constantly              |

So: markdown is scanned with a CommonMark-correct fence tracker, SQL with comments and literals stripped, and
TypeScript with the compiler's own parser. Subjects are discovered via `git ls-files` — a hardcoded list of features
is itself the defect, because the next feature arrives unguarded.

**Exemptions carry a mandatory, substantive `why`** and pin the **exact** owner set, per the precedent of
`contract-gen`'s `AllowedPackageImport.why` and `ColumnAccount.why`. A blank or one-word reason fails, and a third
declarer joining an exempted pair fails. Gates:
`packages/tools/repoGuards/__tests__/specTaskIds.test.ts` and `.../specTableCollisions.test.ts`, over the shared
parser `.../specDeclarations.ts`.
