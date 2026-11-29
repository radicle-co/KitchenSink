# Implementation Plan: [FEATURE]

**Branch**: `[###-feature-name]` | **Date**: [DATE] | **Spec**: [link]

**Input**: Feature specification from `/specs/[###-feature-name]/spec.md`

**Note**: This template is filled in by the `/speckit-plan` command; its definition describes the execution workflow.

## Summary

[Extract from feature spec: primary requirement + technical approach from research]

## Technical Context

<!--
  ACTION REQUIRED: Replace the content in this section with the technical details
  for the project. The structure here is presented in advisory capacity to guide
  the iteration process.
-->

**Language/Version**: [e.g., Python 3.11, Swift 5.9, Rust 1.75 or NEEDS CLARIFICATION]

**Primary Dependencies**: [e.g., FastAPI, UIKit, LLVM or NEEDS CLARIFICATION]

**Storage**: [if applicable, e.g., PostgreSQL, CoreData, files or N/A]

**Testing**: [e.g., pytest, XCTest, cargo test or NEEDS CLARIFICATION]

**Target Platform**: [e.g., Linux server, iOS 15+, WASM or NEEDS CLARIFICATION]

**Project Type**: [e.g., library/cli/web-service/mobile-app/compiler/desktop-app or NEEDS CLARIFICATION]

**Performance Goals**: [domain-specific, e.g., 1000 req/s, 10k lines/sec, 60 fps or NEEDS CLARIFICATION]

**Constraints**: [domain-specific, e.g., <200ms p95, <100MB memory, offline-capable or NEEDS CLARIFICATION]

**Scale/Scope**: [domain-specific, e.g., 10k users, 1M LOC, 50 screens or NEEDS CLARIFICATION]

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

Verify compliance with each KitchenSink Constitution principle before proceeding:

| #   | Principle                                                                                                                          | Status         | Notes |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------- | ----- |
| I   | **Correctness & Type Safety** — strict TS, no `any`, proper error types, ISO dates                                                 | ☐ Pass / ☐ N/A |       |
| II  | **Readability & JSDoc** — JSDoc on all exports, braces, blank-line rules, named exports                                            | ☐ Pass / ☐ N/A |       |
| III | **Code Organization & Imports** — aliased imports, `.js` extensions, `utils/`/`lib/`/`dal/` layout, no `helpers/`                  | ☐ Pass / ☐ N/A |       |
| IV  | **Testing Discipline** — pyramid ratios, `getByRole`/`getByLabel` only, no `waitForTimeout`, test-plan comments                    | ☐ Pass / ☐ N/A |       |
| V   | **Monorepo & Workspace Governance** — workspace registered, shared tooling extended, Turbo tasks declared, per-PR schema isolation | ☐ Pass / ☐ N/A |       |
| VI  | **Formatting & Tooling** — Prettier/ESLint shared configs, git hooks active, CI gates passing, `generate:types` runs first         | ☐ Pass / ☐ N/A |       |
| VII | **Accessibility & UX Consistency** — accessible names, design tokens, domain-grouped components, platform parity                   | ☐ Pass / ☐ N/A |       |

Any justified deviation MUST be documented in the **Complexity Tracking** table below.

## Architecture

Required section, written by the architecture author (the `staff-architect` role).

<!--
  REQUIRED. Do not leave a heading or a subsection empty; write "N/A" with the reason where a subsection does not apply.
-->

- **Code and systems architecture**: modules, layers, services, data flow and the boundaries between them.
- **Design patterns**: every pattern in use, how several combine (for example statechart + headless hook + adapter), and where a language or library feature already satisfies a pattern's intent.
- **Seam architecture**: each seam, what crosses it, who owns each side, and the contract (concrete fields, defaults, error shapes, ordering).
- **Other architectural patterns**: every further pattern to use, such as failure handling, idempotency, caching, data ownership and migration order.
- **Rejected alternatives**: what was considered and why it lost.

## Quality

Required section, written by the quality author.

<!--
  REQUIRED. Tests are required in every tier (docs/CODING_STANDARDS.md §7.1), written first except the end-to-end wrap-up (§7.1b). A tier is N/A only where §7.1 does not require it for that code type (unit and integration for non-UI code; component, Playwright and Maestro for UI; local e2e for schema; k6 for services); say which.
-->

- **Test matrix**: for each requirement and each state, the unit, component, integration, e2e and (for services) k6 test that proves it.
- **Failing-test-first order**: which test is written red first for each task.
- **Mutation lens**: what would still pass if the logic were broken, and the test that closes it.
- **Gates and scanners**: what CI and GATE check, and the risks they cannot see.

## Mockups

Required section, written by the design author (the `staff-ux-engineer` role).

<!--
  REQUIRED. The full mockups for every screen and state of the feature, on web and mobile.
-->

- **Mockups**: a link to or a copy of the full mockups for every screen, on web and mobile, at the sizes the design standard names.
- **States**: empty, loading, partial, error, offline, permission-denied, success and first-run, each with its copy and localisation key.
- **Design approval**: the design author's approval of these mockups, with the date.
- **No user-facing surface**: write "N/A" with the reason.

## Project Structure

### Documentation (this feature)

```text
specs/[###-feature]/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/           # Phase 1 output (/speckit-plan command)
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)

<!--
  ACTION REQUIRED: Replace the placeholder tree below with the concrete layout
  for this feature. Delete unused options and expand the chosen structure with
  real paths (e.g., apps/admin, packages/something). The delivered plan must
  not include Option labels.
-->

```text
# [REMOVE IF UNUSED] Option 1: Single project (DEFAULT)
src/
├── models/
├── services/
├── cli/
└── lib/

tests/
├── contract/
├── integration/
└── unit/

# [REMOVE IF UNUSED] Option 2: Web application (when "frontend" + "backend" detected)
backend/
├── src/
│   ├── models/
│   ├── services/
│   └── api/
└── tests/

frontend/
├── src/
│   ├── components/
│   ├── pages/
│   └── services/
└── tests/

# [REMOVE IF UNUSED] Option 3: Mobile + API (when "iOS/Android" detected)
api/
└── [same as backend above]

ios/ or android/
└── [platform-specific structure: feature modules, UI flows, platform tests]
```

**Structure Decision**: [Document the selected structure and reference the real
directories captured above]

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation                  | Why Needed         | Simpler Alternative Rejected Because |
| -------------------------- | ------------------ | ------------------------------------ |
| [e.g., 4th project]        | [current need]     | [why 3 projects insufficient]        |
| [e.g., Repository pattern] | [specific problem] | [why direct DB access insufficient]  |
