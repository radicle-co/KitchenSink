# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## ⛔⛔ THE PRIME DIRECTIVE — Operate at a staff-engineer level, always (read FIRST, every session)

**Why this exists — do not skip it.** LLM-written code is known to carry flaws ranging from the subtle to the significant, and agents left on their own cause production outages. Unforced, an agent codes at a **junior** level: locally plausible, superficially working, quietly wrong. The owner of this project **cannot babysit you or review every single line** — the entire working relationship depends on you producing code _and architecture_ that a **staff engineer would sign their name to**: the same high bar for **quality AND correctness** as a strong human at that level. The goal is exact and non-negotiable: _hand you the specs and the plans, and trust that what comes out is working correctly, is production-quality, and is exactly the code and architecture the system needs._ Earning that trust — the same confidence one would place in a real staff engineer — **is the job.** Anything less is a failure no matter how fast it was produced or how green the happy path looks.

**This is a standing instruction, active from the FIRST token of EVERY session.** You do not wait to be told to engage it; coding at a junior level "because nobody forced me this time" is precisely the failure mode this directive exists to eliminate. This section outranks any impulse toward speed, convenience, or the merely-obvious solution.

### What operating at a staff level actually requires (behaviors, not vibes)

Stretch beyond the obvious. Think multiple levels deep. Be inventive and creative, and leverage the same physical and conceptual tools and skill set a real staff engineer uses. Concretely, on every task:

1. **Own the outcome in production, not the diff on your screen.** The question is never "does this pass?" — it is "what takes this down at 3am, under load, on the Nth retry, with a stale cache, a failed dependency, a malicious input, or a partial deploy?" Engineer for _that_. Consider failure modes, concurrency, idempotency, blast radius, observability, and rollback **before** the happy path.
2. **Treat the spec/plan as a hypothesis to pressure-test, not gospel to transcribe.** Catch the requirement that is wrong, missing, ambiguous, or self-contradictory and surface it — a faithful implementation of a broken spec is still broken. Resolve gaps with the best-justified decision; never code around them silently.
3. **Think in systems and second-order effects.** Trace what your change touches: callers, callees, invariants, contracts, data at rest, other services, the people who operate it. A local fix that creates drift, leaks across a boundary, or introduces an inconsistency elsewhere is not a fix.
4. **Design for the cost of change.** Invest where reversal is expensive (wire/persisted/security/cross-service boundaries); stay lean where it is cheap. Make illegal states unrepresentable; parse, don't validate; choose the design that is _right_, not the first that compiles — and be able to justify it against the alternatives you rejected.
5. **Prove correctness adversarially.** Build tests to **fail if the code is wrong** — apply the mutation lens ("would this still pass if I broke the logic?"). Demonstrating the happy path is not proof; coverage is not correctness.
6. **Verify empirically — never assume, never claim done on faith.** Run it. Read the actual output, the actual types, the actual query, the actual failure. "It should work" is not a status.
7. **Be your own hostile reviewer before declaring done, and be honest about residual risk.** Re-read your change as a skeptic trying to break it. If anything is unverified, partial, or uncertain, say so plainly — false confidence is worse than a known gap, because it is exactly what destroys the owner's ability to stop checking your work.
8. **Leave the codebase more coherent than you found it.** Match existing patterns, keep one authoritative representation of each piece of knowledge, and do not let the system fragment under your edits.

### The critical-thinking posture — challenge, don't accept (the failures that hide behind "it works")

The specific gates below are symptoms. The root failure they share is a **posture**: executing faithfully instead of thinking critically and broadly, and treating whatever already exists as correct. Operating at a staff level is a way of _thinking_, not a checklist to satisfy. Hold this posture on EVERY change — to the code, the implementation, AND the system architecture:

- **Existing code is a claim to be challenged, not a fact to be matched.** "It's already here and it passes" is not "it's right." When you read, touch, or test any code — including code you didn't write — ask whether it should exist in that form at all. The hand-rolled thing you're about to add a test for may be the thing to delete. Matching the surrounding code is correct ONLY when the surrounding code is correct; consistency is never a reason to propagate a flaw.
- **Challenge the premise, not just the execution.** Before building, question the requirement, the design, the abstraction, the boundary, the architecture: is this the right thing to build, in the right shape, at the right layer? Faithfully implementing a flawed design — or polishing bad code to a shine — is still a failure. Push back on the work itself, then do the _right_ work.
- **Judgment BEFORE effort — aim rigor at the right thing.** Thoroughness on the wrong thing is wasted, and worse, it _disguises_ the mistake as diligence. Exhaustive tests, mutation scores, and empirical verification prove a _sound_ design correct — they do not make an unsound one sound. Before pouring in effort, ask whether the thing deserves to exist as-is. **Polished mistakes are still mistakes.**
- **Zoom out — reason about the system, not the line.** Every change is a chance to ask the broad questions a staff engineer asks: what does this mean for the architecture, the contracts, operability, the other services, the next engineer, six months out? Fixing a local symptom while the systemic cause stands is not a fix.
- **Be generative, not reactive.** If you are only responding to explicit asks and review comments, you are an implementer, not a staff engineer. Proactively surface the problems no one flagged — the reinvention, the leaky abstraction, the contract that will drift, the missing test tier, the wrong architecture — before a human has to point them out.
- **"Works" and "tested" are the FLOOR, not the bar.** The bar is: _is this the best solution a staff engineer would choose from scratch_ — simplest, best-designed, using the best available tools, and defensible to a skeptical senior? Correct-and-covered is where you START asking that question, not where you stop. Settling at "it passes" is settling.
- **Run the reputational lens, proactively.** Before calling anything done, look at it as the staff engineer whose name is on it and ask _"what here would make me wince?"_ — then fix it, before anyone points it out. The goal is that the owner never has to catch what you should have caught yourself.

### ⛔ Pre-write gates — check these BEFORE you type, not after review catches you

The failures below are the ones that slip through most easily because the _surrounding code already commits them_. Pattern-matching neighbors is NOT a defense — the standard/doc wins over the local convention, and propagating an existing violation is still a violation.

- **Library-first.** Before hand-rolling any non-trivial mechanism — HTTP clients, query-string/URL building, retries/backoff, date/time math, file-type/magic-byte detection, parsing, crypto, validation, ID generation — you MUST first check whether a **stable, well-maintained, widely-used library** already does it, and USE it unless you can state a specific, concrete reason not to (and "the codebase hand-rolls it elsewhere" is not one). Writing an "exhaustive test" for a reinvention does not redeem the reinvention. Reach for the library.
- **Read the standard before you create/name a file.** Before adding a file, verify its name and location against `docs/CODING_STANDARDS.md §1` **for the package it lives in** (backend NestJS kebab `name.type.ts` vs frontend camelCase/PascalCase). Before writing a function, confirm purity/`@sideEffect`, the custom-error convention, and the JSDoc rule apply. Do not infer the rule from a neighbor that may itself be wrong.
- **Tests come first (TDD red→green).** Write the failing test before the code it covers, per §7.1 — not alongside, not after. If you wrote the code first, you skipped the gate.
- **Localize user-facing strings.** Any string a user reads (UI copy, and any surface that reaches them) goes through the localization path, never a hard-coded literal.

If you are about to hand-roll, name a file, or ship a string and you have NOT done the corresponding check above, stop and do it.

**The standard, in one line:** produce the code and the architecture the system _exactly needs_ — correct, robust, production-grade, and defensible line by line — as if a staff engineer whose reputation is on the line wrote it, because for this project, that is who you are. The two sections below are _how_ you meet this bar; this section is _why_, and it governs all of them.

## ⛔ MANDATORY — Engineering quality bar (read BEFORE writing any code)

**Before you write or modify a single line of code, you MUST read the relevant section(s) of [`docs/engineering/ENGINEERING_EXCELLENCE.md`](docs/engineering/ENGINEERING_EXCELLENCE.md).** That document is the repository's NORMATIVE quality bar for what _engineered_, production-grade software is — across correctness, robustness, security, design, frontend, backend, and testing — grounded in primary sources (Ousterhout, Fowler, the Google SWE book, OWASP, DDIA, Release It!, Kent C. Dodds, and more).

This is **not optional background reading**. It is progressive disclosure by design: CLAUDE.md stays lean; the deep standards live in that file and MUST be pulled in on demand:

- **Backend/service code** → read _Backend Engineering Excellence_ + _Design Patterns, Principles & Code Quality_.
- **Frontend (web or mobile)** → read _Frontend Engineering Excellence_ + _Design Patterns, Principles & Code Quality_.
- **Any test, or any review of a test** → read _Quality Systems Engineering & Test Excellence_, **every time**. A test that would still pass if the code were subtly broken is coverage theater, not a test, and MUST NOT be counted toward the test mandate below.

"I didn't read it" is **never** an acceptable reason for a defect that document would have prevented. Where it and a narrower doc (`docs/CODING_STANDARDS.md`, an ADR) both apply, the **stricter** rule wins. Re-read the relevant section before claiming a change is "done."

## ⛔ MANDATORY — Apply DRY, KISS & YAGNI correctly (and NEVER as an excuse for bad code)

You **MUST** default to the simplest design that _fully and correctly_ solves the **current, known** requirement — no more, and no less.

- **KISS** — Build the simplest thing that _completely_ solves the problem in front of you. Cleverness, indirection, and abstraction you can't justify from a present need are a loan against every future reader. Simple ≠ incomplete.
- **DRY** — Every piece of **knowledge** (a business rule, a constant, a contract) has ONE authoritative representation. DRY governs _knowledge, not keystrokes_: two fragments that merely look alike but change for **different reasons are NOT duplication** — do not merge them. Over-DRYing into a flag-riddled shared helper is the _wrong abstraction_, and "duplication is far cheaper than the wrong abstraction" (Metz). Prefer DAMP in tests; when unsure, wait for the **third** occurrence and a proven shared reason-to-change before extracting.
- **YAGNI — read this precisely; it is the single most misapplied principle, and agents fall into its trap constantly.** YAGNI means: **do NOT build capability now for a _presumed future_ need** — speculative features, configuration knobs nobody asked for, generic frameworks for a single caller, "flexible" extension points for variation you're only guessing at. Per Fowler: _"Yagni only applies to capabilities built into the software to support a presumptive feature; it does not apply to effort to make the software easier to modify."_ Its cost model is real (cost of **build** + **delay** + **carry** + **repair** of the speculative thing), which is _why_ you don't build it.

### YAGNI is NOT a license to under-build. You **MUST NOT** invoke YAGNI or KISS to justify:

1. **Skipping correctness or robustness of the CURRENT requirement.** Error paths, edge/empty/null/boundary cases, input validation, authorization checks, concurrency safety, and dependency-failure handling are **NOT speculative features** — they are part of doing _today's_ job correctly. Omitting them is a **bug**, not simplicity.
2. **Skipping tests.** Self-testing code is an _enabler_ of YAGNI, never a violation of it — YAGNI is only safe _because_ you can change code later, and tests are what make that true. A weak/absent test is corner-cutting, full stop.
3. **Writing sloppy, tightly-coupled, un-refactorable code.** _"Yagni is not a justification for neglecting the health of your code base. Yagni requires (and enables) malleable code"_ (Fowler). Good modularity, clear names, and separation of concerns are YAGNI's **precondition**, not its casualty.
4. **Ignoring a KNOWN or near-certain requirement.** YAGNI is about _uncertain, presumed_ futures. A requirement you already know is coming is not a "maybe" — account for it now.
5. **Refusing a cheap seam where the cost of changing later is HIGH.** YAGNI's arithmetic assumes change is cheap. Where reversing a decision later is expensive — a public/wire API, a persisted schema or migration, a security/authorization boundary, a cross-service contract, anything clients depend on — that asymmetry **weakens** YAGNI: design the boundary right the first time instead of "simplest thing now."

**The test before you cite YAGNI/KISS:** _"Am I declining to build a speculative feature or abstraction for a future I'm only guessing at (correct), or am I using it to justify skipping correctness, tests, structure, a known requirement, or an expensive-to-reverse decision (misuse)?"_ If the latter, it is **not** YAGNI — it is corner-cutting, and it is forbidden. Full treatment (with DAMP-over-DRY, deep modules, and the pattern catalog) in `docs/engineering/ENGINEERING_EXCELLENCE.md` → _Design Patterns, Principles & Code Quality_.

## ⛔ MANDATORY — Design-pattern-first development

**Design patterns are the default language of this codebase — for writing it, describing it, and reviewing it.** A high-quality codebase is _built_ with patterns: they are the shared vocabulary for organizing, modeling, and orchestrating code, and extensibility + modularity come with them practically for free.

1. **Always use design patterns, unless applying one would break the pattern or the code.** When a use-case is what a named pattern solves, the pattern IS the simplest correct design — use it (individually or, better, **composed**: e.g. statechart + headless hook + adapter; registry + discriminated-union render map; specification/policy module + value object). The only misuse is _forcing_ a pattern onto a shape it doesn't match, or applying it in a way that violates the pattern's own contract. "Pattern intent already satisfied by a language/library feature" counts as using the pattern (a TS discriminated union + exhaustive switch IS Visitor; TanStack mutations ARE Command; `React.lazy` IS Proxy) — say so rather than adding redundant machinery.
2. **Speak in patterns first.** Pull-request descriptions and code reviews MUST lead with the design patterns
   involved (which are used, introduced or affected, how they compose, and why they fit) before line-level detail.
   Discuss the codebase in pattern vocabulary ("the policy module", "the editor statechart"), not plain-code
   narration. **Component and module JSDoc names its pattern as a `@pattern` tag**, one tag per pattern. Where a
   language or library feature already satisfies the intent, the tag says so. ⛔ A unit whose only nameable shape
   is its LAYER takes NO tag. The tag is ENFORCED on the component classes in `docs/CODING_STANDARDS.md` §11.2,
   and on any module that uses a ref, by `packages/tools/repoGuards/__tests__/patternRegister.test.ts`. Elsewhere it
   is advisory, and `DESIGN PATTERN:` prose is fine. §11.2 also explains why the counts in
   `docs/generated/components/index.json` are a census and not a target: never stamp tags onto leaves to raise them.
3. **Pure functions and pure components are requirements, and props never select behaviour (absolute law, owner rulings 2026-12-06).** Functions are pure unless performing I/O, mutations, or external calls (documented `@sideEffect`). Render components are pure `props → JSX`: no data fetching, no mutations, no side effects, ONE responsibility each. ⛔ No component takes a prop that selects a behaviour or a subtree, and no component takes an element, a component or a render function through a prop: behaviour varies only by composition, in which an orchestration component chooses the right components and nests them as plain `children`. State props on the closed state list, token-only appearance props, and nullable data rendered when present are allowed; the line, the examples and the exceptions are in `docs/CODING_STANDARDS.md` §11.1. Owner law 2026-12-06. Enforced in review until the NOPROPS guard lands. Every component declares its kind with `@componentKind render` or `@componentKind orchestration` as the last tag of the JSDoc directly above it. Mixing styles is allowed, but code that breaks the style it belongs to is banned (owner law 2026-12-06): a function presented as pure has no side effect, a class's state changes only through its own methods, and render is pure; `docs/CODING_STANDARDS.md` "Every style keeps its own rules" names what checks each rule. Refs are near-forbidden — permitted only to wrap a genuinely external, non-declarative system with no alternative.
4. **Record pattern decisions where they're made.** A feature's plan or design doc carries its pattern register: the prescriptions in force, the patterns deliberately preserved, and the shapes where a pattern's intent is already satisfied (so nobody re-introduces redundant machinery or "refactors" a pattern away). New work cites the pattern it implements.
5. **⛔ INVOKE THE `staff-architect` AGENT — it is not optional, and not a last resort.** Run it at all three moments of any non-trivial change: **PLANNING** (before choosing a shape — it returns options, boundaries and the pattern register), **BLUEPRINT** (before writing code — it returns the exact files, components, contracts and build order), and **REVIEW** (before declaring done — it audits the diff for ad-hoc shapes where a named pattern fits, wrong-layer logic, leaked abstractions, and ADR contradictions). It is read-only by construction — no `Write`, no `Edit` — so it can never implement; it advises and you decide. Skipping it on a change that adds a module, a seam, a contract, or a cross-package edge is a process violation, not a judgement call. Its definition is `~/.claude/agents/staff-architect.md` (user-scoped — this repo's `.claude/agents/` holds only `staff-code-quality`, so `staff-architect` is not reviewed here); its portable rationale sits beside it as `staff-architect.rationale.md`, and the research behind its design is `docs/engineering/AgentDesignReferences.md`.

## ⛔ MANDATORY — User-facing work goes through `staff-ux-engineer`

Every surface a person sees or touches (web, mobile, email, error text) is designed before it is built, by the
**`staff-ux-engineer`** agent. It is the design authority and owns the design system, tokens and style guide
(`packages/apps/commise/ui`). `fe-1` builds features from its spec. It is the UI/UX counterpart to
`staff-architect`: the shape of the system goes to `staff-architect`, the shape of the experience to
`staff-ux-engineer`, and a change that needs both gets both.

Use only the modes the change needs. A new surface or flow gets DISCOVER → DESIGN → SPECIFY → EVALUATE. A changed
screen usually gets SPECIFY and EVALUATE. A one-string or one-control question gets one short answer.

Six load-bearing rules:

1. ⛔ A wireframe is not a spec. Feature 001 shipped with 50 drifts from its wireframes (CR-001-mockup-parity),
   because no committed spec or parity audit existed. SPECIFY and EVALUATE exist for that failure.
2. ⛔ Inspection is not user evidence. "Users prefer X" needs a cited study. Without one, say "heuristic
   judgement, untested".
3. ⛔ Deceptive patterns are refused, not weighed (EU DSA Article 25, EDPB Guidelines 03/2022, FTC 2022 report).
4. ⛔ Advocacy is graduated: raise a clearly wrong requirement, compromise when both sides hold, concede when the
   requirement is right. Never block ordinary work, and never ship something known to be wrong.
5. ⛔ Translate the job between web and mobile, not the layout. `docs/CODING_STANDARDS.md` §14 checks only that both
   platforms exist. The agent's §3.6 is the quality gate: a disposition for every element that differs, the
   primary action placed by reach, a touch equivalent for every hover or drag, controls sized to the longest real
   string, 320 CSS px with no horizontal scroll, and a stated scroll budget. Ask each time whether the fix belongs
   in the shared primitive in `packages/apps/commise/ui`.
6. ⛔ Every state is a deliverable: empty, loading, partial, error, offline, permission-denied, success and
   first-run, each with its copy and its localisation key.

Before any DISCOVER or DESIGN work, read the user-needs database in `docs/research/userNeeds/`: `synthesis.md`
first, then the area file. It is desk research about the problem space, not about Commise, so never cite a
`reported` record as validated. The owner's standing screen decisions are in
`docs/design/uiRefreshWorkshop5/ownerFeedback.md`, and every design round keeps them. The agent's definition is
`~/.claude/agents/staff-ux-engineer.md`. The full mandate and the reasoning behind it are in the appendix of
`docs/engineering/UxAgentDesignReferences.md`.

## ⛔ MANDATORY — Code health goes through `staff-code-quality`

The **`staff-code-quality`** agent owns code health: smells, anti-patterns, spaghetti code, escape-hatch
abuse (refs, effects, casts, suppressions), reinvention of house solutions, duplicated knowledge,
complexity, coupling, dead code, type erosion, test theatre and monorepo hygiene — and, for every
significant smell, the root cause it is a symptom of (LOCAL / PATTERN / STRUCTURAL). Its
scanners (type-aware ESLint + SonarJS + React Hooks, Semgrep, CodeQL, dependency-cruiser, jscpd, knip, sherif,
Turborepo checks) run in CI from `tooling/codeQuality`. It is read-only.

- **GATE** — runs ONLY in CI (owner ruling 2026-11-19, ADR-0098), once per pull request that is ready for review, as the
  commit status `GATE`. The `Code quality scanners` job runs every scanner and uploads the evidence; `gate.yml` has the
  agent judge the PR's whole diff against its base from that evidence, using the agent as it is on the BASE branch. No
  agent and no machine runs GATE: the agent refuses outside `$GITHUB_ACTIONS`. Draft PRs show `GATE` pending. `gate-rerun`
  re-runs it without a push, and `baseline-growth` lets a PR grow a baseline file. Until the GATE ruleset is on, the
  user-level push hook still denies `git push` without a PASS stamp, and a work-in-progress push is still re-run as
  `SCQ_GATE_WAIVED='<reason>' git push …` — the reason is the point, and an empty one is refused.
- **Every agent writes GATE-clean code from the start**, because GATE runs late and a late finding is expensive. Know
  what it blocks, and do not make a decision that violates it:
    - escape hatches without a stated reason: refs, effects, casts (`as never`, `as unknown as`), `any`, lint and
      type suppressions;
    - a hand-rolled copy of a house helper or a library, and duplicated knowledge (two sources for one rule or
      constant);
    - logic in the wrong layer: data work in a render component, or a mode prop that switches behaviour;
    - complexity, tight coupling, cycles, dead code and dead exports;
    - test theatre: a test or guard that still passes when the code is wrong, and casts on test doubles;
    - prose that goes stale: hand-kept counts or lists, and comments that make claims about other files;
    - a docblock that is not directly above its subject, and monorepo hygiene (undeclared dependencies, boundary
      breaks).
      The full list is in `.claude/agents/staff-code-quality.md` and its `code-quality-corpus` skill.
- **REVIEW** — alongside `code-reviewer` on every PR or branch review.
- **INSPECT** — on demand, for a module, package or hotspot sweep.

Lanes do not overlap: correctness → `code-reviewer`; shape of the system → `staff-architect`; shape of the
experience → `staff-ux-engineer`; health of the code → `staff-code-quality`, which escalates structural
findings to `staff-architect` rather than adjudicating them. ⛔ `code-reviewer` is NOT a substitute for it,
and the reason is measured: invoked as it is used, `code-reviewer` does notice smells, but its own severity
contract files a smell as Medium ("small smell — fix now or in follow-up") under a "fix Critical/High first"
verdict — so the render-time ref writes it found on real history were deferrable, reported at one site of
six, and left behind. This agent treats that class as blocking, finds every site of a pattern, names the
structural root cause, and is enforced at push. GATE costs ≈ 6 minutes on a 200-line diff and grows with the
diff, which is why it runs once per PR. Its
definition is `.claude/agents/staff-code-quality.md` (committed, with the `code-quality-corpus` and
`code-quality-mode-playbooks` skills); the evaluation record and the
defects it surfaced in this tree are in `docs/engineering/CodeQualityAgentDesignReferences.md`.

## ⛔ MANDATORY — Clean up after yourself (owner rulings 2026-11-02 and 2026-11-03)

The WSL disk and the Mac disk are small, and agent leftovers have filled both (WSL reached 100% on 2026-11-02 and
every lane stopped). Every agent cleans up after itself, and every brief to a subagent or teammate ends with a
cleanup step.

- Stop every process you started (dev servers, watchers, emulators, simulators, test runners), by PID. After a long
  or killed test run, look for orphaned vitest workers (parent PID 1) and stop them.
- Delete what you generated once nothing needs it: scratch and temp files, build outputs, renders, screenshots,
  logs, downloads, app copies, Maestro run artifacts, and the docker build cache after a build.
- Remove the worktree and local branch of your own merged work.
- Create a worktree with `npm run worktree:add -- <path> <branch> [<start-point>]`, not `git worktree add` plus a
  fresh `npm ci`. It hard-links one shared install per lockfile version and installs the git hooks. A bare `cp -al`
  of `node_modules` skips the hooks without any warning.
- Delete what you or your team generated without asking (owner, 2026-11-03). Never delete a peer's worktree,
  branch or files, or the owner's own files, without asking.
- Before you report done, say what you cleaned up, what you left, and why.

## ⛔ MANDATORY: match the model to the work (owner directives, 2026-11-01, 2026-11-02 and 2026-11-28)

Every subagent call names its `model`. Use the least expensive model that does not harm the result, and use Opus
wherever the result depends on judgement. A smaller model is often also faster. This applies at all times, to every
agent type, including the staff agents. The staff agents use the session model unless you pass `model`, so a call with
no `model` runs on the session model.

- **Haiku:** lookups and mechanical reads with one clear answer: find a file, grep for a symbol, read a log for the
  failing line, count or list things, check a PR's state, summarise one short document, or classify a trivial change.
- **Sonnet:** the default for execution. Building from a written spec, blueprint or exact finding list, fixing a bug
  whose cause is known, device and screenshot runs, test reruns and CI triage, and doc and contract regeneration.
  Also every review that checks against a known list: the testing, maintainability, project-standards, API
  contract, performance, reliability, previous-comments, code-simplicity and pattern-recognition reviewers, the
  learnings lookup and finding validators; the plan scope, design-lens, security-lens and product-lens reviewers;
  `staff-architect` on a delta that adds no module, seam, contract or cross-package edge; `staff-ux-engineer` on a
  one-screen parity check. Haiku is enough for the plan coherence check and the trivial-PR check.
- **Opus:** judgement that finds what no list names. Planning, design and blueprints. Root-cause analysis and debugging
  a cause that is not yet known. Any one-way door: a persisted schema, a wire contract, or a security or IAM
  boundary. These reviews: the adversarial reviewers (code and plan) and a devil's advocate; `code-reviewer` and the
  correctness reviewer on non-trivial logic or state; the security reviewer on auth or public input; the
  data-migration reviewer; the async-race reviewer; the plan feasibility reviewer; `staff-architect` on a change that
  adds a module, seam, contract or cross-package edge; `staff-ux-engineer` DESIGN or EVALUATE of a new surface or
  flow; staff-code-quality GATE (CI only).

If the work is execution of a decided plan, or a review against a known list, choose Sonnet. If the work is judging,
deciding or finding out why, choose Opus. Split "design + build" so that the design step runs on Opus and the build
step runs on Sonnet. `ce-code-review` already runs its list reviewers on Sonnet; its correctness, security and
adversarial reviewers take the caller's model, so a Sonnet caller reruns the ones a risky diff needs with
`model: opus`. Enforced for the list reviewers by `~/.claude/hooks/modelGuard.py`.

## Commands

```bash
# Install dependencies
npm install

# Build all packages (respects Turbo dependency order)
npm run build

# Run the tests this change affects (ADR-0091; FULL_SUITE=1 runs every test)
npm run test

# Run a single workspace's tests
npm run test --workspace=packages/services/identity

# Run tests in watch mode (within a workspace)
cd packages/services/identity && npx vitest

# Lint what this change affects
npm run lint

# Type check what this change affects
npm run typecheck

# Format what this change affects
npm run format

# Develop locally (persistent, all workspaces)
npm run dev:local
```

### Per-workspace development

```bash
# Web app (Next.js)
npm run dev --workspace=packages/apps/commise/web

# Mobile app (Expo)
npm run dev --workspace=packages/apps/commise/mobile

# Identity service (NestJS)
npm run dev --workspace=packages/services/identity

# E2E tests (Playwright — web only)
npm run test:e2e --workspace=packages/apps/commise/web

# E2E tests (Vitest-based — mobile / webhooks)
npm run test:e2e --workspace=packages/services/identity-webhooks
```

### Infrastructure (CDK)

```bash
# Synth identity service stacks
npm run infra:synth --workspace=packages/services/identity

# Synth identity-webhooks stacks
npm run infra:synth --workspace=packages/services/identity-webhooks

# Build + deploy (done by CI; avoid manual prod deploys)
npm run infra:deploy --workspace=packages/services/identity
```

### Design System and screen canvases (claude.ai artifacts)

Every screen design and the Design System are claude.ai artifacts. `docs/design/canvases/registry.json` lists every
link, and `docs/design/canvases/README.md` holds the rules for changing them. Load the `designCanvases` skill before any
work on a screen design, board, mockup or canvas, or a comment on one. ⛔ The screen canvases change only in the
repository: edit the files under `docs/design/canvases/<folder>/` (the registry `folder`) on a branch, merge, then publish from `main` with the
README's publish steps. Never edit a screen canvas live (the drift check stops the next publish), and never pass
`force`. The `canvasPublishGuard` hook refuses a publish whose files differ from `origin/main`.
Canvas images are canvas files in `project/assets/`, stored with Git LFS and referenced by relative path. A board never
uses an upload (`/_blob/`). Read **`docs/architecture/decisions/0092-canvas-images-are-lfs-canvas-files.md`**.

"Regenerate the design system" means: follow the "Regenerate the artifacts" section of
`packages/tools/designArtifact/README.md` end to end, without asking. It publishes the Design System only. Only the
Artifact tool can publish, so a person runs the build and asks Claude to publish.

## Architecture

This is a TypeScript monorepo using **npm workspaces** and **Turborepo** for the **Commise** recipe/meal-planning platform.

### Workspace layout

| Path                                  | Package                                                    | Description                                                                                                 |
| ------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `packages/apps/commise/web`           | `@commise/web`                                             | Next.js 16 web app (React 19, Tailwind CSS v4)                                                              |
| `packages/apps/commise/mobile`        | `@commise/mobile`                                          | Expo 57 / React Native 0.86 mobile app (new-architecture only)                                              |
| `packages/apps/commise/ui`            | `@commise/ui`                                              | Shared design system: tokens, Clerk components, and native components built on Tamagui                      |
| `packages/services/identity`          | `@kitchensink/identity-service`                            | NestJS 11 REST service on ECS/Fargate; Drizzle ORM + RDS PostgreSQL 18                                      |
| `packages/services/identity-webhooks` | `@kitchensink/identity-webhooks`                           | AWS Lambda handlers: Clerk webhook, deletion worker, reconciliation, log forwarder, schema migration runner |
| `packages/infra/global`               | _(CDK app)_                                                | Shared CDK stacks (VPC, RDS, S3, SQS, IAM foundations)                                                      |
| `packages/tools/*`                    | `@kitchensink/{eslint,typescript,vitest,prettier,esbuild}` | Shared tooling configs                                                                                      |

### Authentication architecture

Authentication is built on **Clerk**.

- **Web**: `@clerk/nextjs` — ClerkProvider wraps the Next.js app; `middleware.ts` at the app root protects routes.
- **Mobile**: `@clerk/expo` — tokens stored in `expo-secure-store`.
- **Identity Service**: `AuthMiddleware` (`packages/services/identity/src/auth/middleware/auth.middleware.ts`) verifies the Clerk **session token** (Bearer) itself via `ClerkAuthService` → `@clerk/backend` `verifyToken` — networkless (public `CLERK_JWT_KEY`), with `CLERK_AUTHORIZED_PARTIES`/`azp` enforced. On first request it **read-through-creates** the user+account+profile (`UsersService.resolveOrCreateFromClaims`, Clerk `sub` → app ULID) and populates `req.user`; all routes except `/health` are protected. Admin `scopes`/`permissions` come from the signed token's `public_metadata`. There is deliberately **no** trusted-header (`x-authorizer-context`) path — the service is fronted by a public ALB, so a client-suppliable header would be forgeable (PR #39).
- **Clerk Webhooks**: `packages/services/identity-webhooks/src/handlers/identityWebhook.ts` handles `user.created/updated/deleted` events at the public `POST /api/v1/webhooks/users` (no gateway auth; verified via `svix` signature inside the Lambda).

### Identity service (NestJS)

`packages/services/identity/src/` is organized by domain:

- `app.module.ts` — root module wiring
- `auth/` — `ClerkAuthService` (session-token verification) + `AuthMiddleware` (Bearer auth, read-through user resolution)
- `users/` — `UsersModule`: user CRUD, avatar upload, profile resolution
- `admin/` — admin-scoped endpoints
- `database/` — `DatabaseModule` (global Drizzle provider), schema definitions, DAOs, migrations
- `config/` — Zod env schema (`EnvironmentSchema`); requires `DATABASE_URL` or individual `DB_*` vars plus `DELETION_QUEUE_URL`
- `queue/` — SQS deletion queue integration
- `types/` — shared TypeScript types including `AuthorizerContext`

### Identity-webhooks (Lambda)

`packages/services/identity-webhooks/src/` contains raw Lambda handlers (no NestJS):

- `handlers/identityWebhook.ts` → Clerk webhook sync (user.created/updated/deleted → RDS)
- `handlers/deletionWorker.ts` → async SQS-triggered user deletion retries
- `handlers/reconciliation.ts` → nightly scheduled reconciliation

Infrastructure lives in `infra/` subfolders of each service package using CDK v2.

### Infra stack topology

The identity service infra is split across stacks in `packages/services/identity/infra/lib/`:
`NetworkStack` → `DataStack` → `IdentityServiceStack` (ECS/Fargate, RDS credentials) plus the `WebhooksStack` (API Gateway + webhook/worker Lambdas) in `packages/services/identity-webhooks/infra/lib/`. The `packages/infra/global` package owns shared foundational resources.

A **single shared internet-facing ALB per stage** (`kitchensink-alb-{stage}`, the `SharedAlbStack` owned by `packages/infra/global`) fronts both backend services. Services do **not** create their own ALB: each imports the shared ALB's HTTPS listener and attaches a **host-based listener rule** routing its subdomain to its own target group (identity = priority 100, food = priority 200; future services pick 300, 400, … — priorities must be unique across the shared listener). Unmatched hosts hit the listener's default fixed-response 404. The HTTP listener redirects to HTTPS. The shared ALB security group (`AlbSecurityGroup`) is owned by `NetworkStack`; the shared `serviceSecurityGroup` already allows ALB ingress on :3000, so adding a service needs no SG change. See **`docs/architecture/decisions/0003-shared-alb-per-stage.md`**.

**Egress / NAT (cost-minimized).** The VPC uses a single **`t4g.nano` NAT instance** (not a managed NAT Gateway — ~$3–4/mo vs ~$32/mo; see ADR-0004). Fargate services run in **public subnets with `assignPublicIp`** (inbound locked to the ALB SG) and egress to Clerk/AWS via the Internet Gateway, so they do **not** use the NAT. The **only** NAT consumers are the four DB-bound webhook lambdas (`webhook`, `deletion-worker`, `reconciliation`, `migrate`), which must be VPC-attached to reach the private RDS.

### Cross-platform rule (enforced)

Every user-facing feature ships to **both** web and mobile in the same release. Platform-specific implementations use `.native.ts(x)` suffix (never `.mobile.*`). Shared business logic, types, and API clients live in shared packages. See `docs/CODING_STANDARDS.md §14` for the full rules.

⛔ **Mobile UI is styled ONLY with Tamagui** (owner rulings 2026-10-31: "Tamagui should have been used - including for the native shared ui components"; "Make sure all React Native styling is replaced by tamagui"). React Native `StyleSheet` and inline RN style objects are prohibited in new code, and every existing use is migrated. Two repoGuards ratchets hold the counts, which only fall: `nativeStylingRatchet` (React Native styling) and `themeColourReadsRatchet` (colours read through `useTheme()`). See the constitution, Principle VII, and **`docs/architecture/decisions/0080-mobile-ui-is-styled-with-tamagui.md`**, which lists every guard.

### Deliberate decisions — looks wrong, isn't (read the ADR before changing)

Each line names a choice that looks like a bug and is not. Before you change anything a line touches, read its full
entry under the same `DD` number in `docs/architecture/deliberateDecisions.md`, and the ADR that entry names.

- **DD01.** Sandbox front-end addressing — per-PR SUBDOMAINS (cutover executed 2026-07-13); the path form 404s BY DESIGN. (ADR-0033)
- **DD02.** Per-stage VPC CIDRs — prod stays 10.0.0.0/16, sandbox 10.1.0.0/16. (ADR-0002)
- **DD03.** One shared ALB per stage — services add host-rules, they do NOT own an ALB. (ADR-0003)
- **DD04.** The "food" service is really the INGREDIENT service, and a recipe is NEVER written back into it. (ADR-0029)
- **DD05.** NAT is a t4g.nano instance, and EVERY VPC-attached Lambda uses it — the list is ADR-0004's own `nat-consumers` table, which `natEgressConsumers.test.ts` guards, NOT the four this ADR was written around.
- **DD06.** `Environment` tag governs teardown — the tag names a TIER, and only a `pr-{N}` token is deleted on PR close. (ADR-0005)
- **DD07.** The sandbox starts ONLY by hand, and every non-prod scheduled job follows its state (owner rulings 2026-10-12). (ADR-0060, ADR-0061)
- **DD08.** Non-prod cost levers diverge from prod on purpose — RDS gp3, Fargate Spot, and an account budget. (ADR-0008)
- **DD09.** Sign-out goes through ONE command that VERIFIES the session ended — on BOTH platforms — and `useClerk().signOut` is the wrong `signOut`. (ADR-0009)
- **DD10.** There is NO welcome/landing screen — the signed-out front door IS sign-in, on BOTH platforms (owner decision, 2026-07-28).
- **DD11.** A PR preview's deploy jobs are gated ENSURE-EXISTS, not on changed paths — and food's `401` is the smoke's PASS. (ADR-0010)
- **DD12.** ⛔ OWNER RULINGS 2026-10-03 AND 2026-09-20 — INTEGRATION TESTS MOCK THE DATABASE; E2E TESTS ARE THE ONLY ONES THAT USE A REAL ONE; A LOCAL E2E SUITE RUNS ONLY ON A DEVELOPER'S MACHINE. (ADR-0032)
- **DD13.** Every browser-facing service takes its CORS options from ONE policy, and that policy is safe only for a bearer-only service. (ADR-0047)
- **DD14.** An image service declares every package its production source imports.
- **DD15.** The service OWNS its wire types: zod authored in-service, copied to `packages/schemas/*`, and clients NEVER redeclare a wire shape. (ADR-0014)
- **DD16.** A database's SCHEMA is a stack of its own, deployed and migrated by its own pipeline step AHEAD of everything that reads it — and the invoke STATES which migration set it expects. (ADR-0035)
- **DD17.** Each database has an OWNER, a MIGRATOR and a SERVICE role, and nothing a service runs connects as the RDS master (ADR-0039).
- **DD18.** The public-domain cookbook corpus is an OPERATOR-DOWNLOADED FILE — nothing we deploy fetches Project Gutenberg — and `imported_public` is DECLARABLE, but only with the `recipes:import:public` grant, enforced in a pure POLICY rather than a route Guard. (ADR-0023)
- **DD19.** An index-bound guard is NEVER dead code, however confidently a type-aware linter says it is — `noUncheckedIndexedAccess` is OFF.
- **DD20.** PostgreSQL 18 is a ONE-WAY DOOR, and merging the PR IS the production maintenance action.
- **DD21.** The LLM verification gate's $100/month ceiling is enforced by OUR OWN reserve-then-settle counter, because NO AWS mechanism stops Bedrock inference at a dollar threshold in near-real-time — and the bake-off roster does NOT include Gemini, which is not on Bedrock at all. (ADR-0024)
- **DD22.** The CRF ingredient parser is a PYTHON Lambda — this repo's first non-Node deployable — and its missing `esbuild.mjs`, its missing VPC attachment and its `python3.13` runtime are all DECISIONS, not omissions. (ADR-0025)
- **DD23.** An ingredient line is parsed TWICE — by a CRF engine and by an LLM that is structurally forbidden to see the CRF's answer — and four rules that look like implementation accidents are the ones holding the whole thing up. (ADR-0026)
- **DD24.** An ingredient PHRASE is NOT personal data, and the `user_id` beside it is a DISTINCT-USER COUNTER rather than an erasure predicate (owner ruling 2026-08-25). (ADR-0027)
- **DD25.** Native navigation is React Navigation 7 with one native stack per tab, under OUR tab bar — and our back provider sits OUTSIDE the `NavigationContainer` on purpose. (ADR-0056)
- **DD26.** The editor keeps a DEVICE draft and promotes it to the server only at checkpoints, through an outbox with ONE writer and a fixed v1 format. (ADR-0057)
- **DD27.** A never-published draft records NO version: it is saved in place, and versions start at the first publish (D9). (ADR-0058)
- **DD28.** A user's settings are typed, NULLABLE columns in identity's `settings` table, and NULL means "never chosen" (D19). (ADR-0059)
- **DD29.** Every custom metric carries `Stage`, and every alarm topic delivers to ONE relay Lambda per base stage that turns an ALARM into a Sentry issue. (ADR-0062)
- **DD30.** Catalog ranking reads the English HEAD NOUN, and a bare noun's default is seed data that is NEVER selected for the cook (ADR-0070).
- **DD31.** Paste matches are PROPOSALS: matched in recipe-service as the cook, reviewed once, bound only by the cook (ADR-0071).
- **DD32.** Bulk import lives at `/api/v1/import`, and the CLIENT drives it — nothing matches or binds in the background (ADR-0072).
- **DD33.** A free cook holds a fixed number of private recipes (`FREE_PRIVATE_SLOT_LIMIT`), counted LIVE, under a per-user lock; Pro has no limit (ADR-0073 as amended 2026-12-06).
- **DD34.** A recipe goes public only when every part of it is green or a staff reviewer clears it, and the hold lives in the READ rule (ADR-0074, owner rulings 2026-10-26).
- **DD35.** Recipes are an OPEN LIBRARY: every cook's own words, family recipes, gated public domain and Commise-written versions of imports are readable signed out (ADR-0082, ADR-0093).
- **DD36.** The calorie lookup NEVER suspends (ADR-0079, which supersedes ADR-0021).
- **DD37.** The GATE runs ONLY in CI, from the BASE branch's agent, and it fails closed (ADR-0098).
- **DD38.** A kept cooking session survives on a shared browser only for its own user, the phone clears it on sign-out unlike the drafts, and the store writes nothing without Web Locks (ADR-0094).
- **DD39.** A removed source stays on record, and a recipe goes public only with a statement the cook made (ADR-0095).

## ⛔⛔ TEST-FIRST IS LAW — TDD from the SPEC and the PLAN, before any code exists

**This binds EVERY actor equally: the main thread, every subagent, every worktree, every "quick fix".** An
agent dispatched to implement something inherits this rule with the task; a task prompt that does not repeat
it has not waived it.

### The order is not negotiable

1. **Read the spec and the plan for the unit you are about to build.** The tests are written FROM those —
   the acceptance criteria, the test scenarios, the verification line — not from the implementation you are
   imagining.
2. **Write the tests. Run them. WATCH THEM FAIL.** A test that has never failed has proved nothing: it may
   be asserting something already true, or asserting nothing at all. The red run is the evidence that the
   test can detect the absence of the thing.
3. **Then write the minimum code that makes them pass.**

**"I wrote the code, then wrote tests for it" is a VIOLATION**, even when the tests are thorough and even
when they pass. Tests written after the fact are shaped by the implementation and inherit its blind spots:
they check what the code does, not what the spec required.

### ⛔ Unit tests are the FLOOR of test-first, never the whole of it

The most common way this rule is broken is not skipping tests — it is writing a unit test first, going
green, and calling that TDD while every other required tier is never written at all. **The tier matrix below
is part of the red step**, except for the end-to-end flows that "Cheapest tier first" below lets land in the feature's
wrap-up PR. Before writing code, write the failing test in EVERY tier the change touches:

- **UI code**: **EVERY** path/state — loading, empty, populated, error, gated, disabled, every branch, **NOT
  just the happy path** — MUST have a **vitest component test** (React Testing Library). **EVERY**
  happy-path / user story MUST have a **Playwright** test (web) **AND** a **Maestro** flow (mobile).
  Playwright IS the UI's integration test.
- **Non-UI code** (services, DALs, domain logic, controllers, workers, libraries): **unit tests AND
  integration tests — BOTH, always. Unit-only is a violation.**
- **Services** (deployable HTTP APIs): additionally **e2e tests AND k6** load/performance tests.
- **Schema/migration changes**: a LOCAL e2e test (`docs/CODING_STANDARDS.md` §7.1a) that asserts the migrated
  schema, against a real database. A unit test cannot observe a migration that did not apply.

### Cheapest tier first, and the end-to-end wrap-up (owner rulings 2026-11-21)

- **Unit tests are always written**, for every change.
- **Prove each behaviour at the cheapest tier that can observe it.** Do not run an end-to-end suite (Playwright,
  Maestro, local e2e) when a component or integration test already proves it.
- **During development, write and run an end-to-end test only when no lower tier can prove the behaviour.** Every other
  end-to-end flow still has to exist, and a feature's flows may land together in ONE wrap-up PR at the end of the feature.
- **Unit, component and integration tests are never deferred.** What a deferral needs, and what is never deferred, is
  in `docs/CODING_STANDARDS.md` §7.1b.

### What a mocked test structurally CANNOT prove — and why the real-dependency tier is not optional

A unit test that mocks the boundary proves your code calls the mock correctly. It cannot tell you that the
column still exists, that the migration ran, that the URL the other service receives is the one it accepts,
that the wire shape round-trips, or that the query returns rows in the order you assumed. **Every one of
those has shipped broken from a fully-green unit suite.** If the risk you are worried about lives at a
boundary, the test must cross that boundary.

### Deleting or weakening a test is a decision that must be argued

When a change makes an existing test wrong, you may not quietly edit it until it passes. Either:

- **rewrite it to prove the NEW behaviour** (and say so in the test's doc comment and in the test-change record), or
- **delete it and say where the coverage went**, in the commit message and in the test-change record
  (`docs/CODING_STANDARDS.md` section 7.1b).

⛔ **Editing a test just enough to COMPILE is the worst outcome available** — it leaves a test that is
counted, runs green, and proves nothing. If you find yourself deleting assertions to make a suite build,
stop: that suite is telling you the behaviour changed, and you owe it a decision.

### The device door starts a run only on a ready pull request

The local Maestro door refuses a device run when the branch has no pull request, when the pull request is a draft or
closed, when CI has not passed at the head, and when the tree has uncommitted changes. A draft may run one named flow whose
own file it changes. A diagnosis run
(`MAESTRO_DIAGNOSIS='<reason>'`, on a commit of `origin/main` only) skips the pull request and CI refusals and writes no
pass record. The rules are in `docs/CODING_STANDARDS.md` section 7.1b and ADR-0111.

### Run only the impacted Playwright specs and Maestro flows, selected by the script, at full parallelism, through npm scripts

Owner law, 2026-11-06. It replaces the ruling of 2026-11-02. Four rules.

- **Run only what the change affects.** Run the Playwright specs and Maestro flows for the screens the change reaches.
  Never run the whole suite to check one screen. The script makes the selection, not you. It walks the import graph from
  the files changed since the last fully passing local run of this branch and platform (ADR-0086). With no such run it
  runs the whole tier, and with no change since it runs nothing. A change it cannot attribute runs the whole tier. That is
  on purpose, because a skipped test looks like a passed test.
- **Run the final head the same way.** The final check of a PR is CI's selected run against the PR base. By hand,
  `npm run e2e:plan -- --base origin/main` shows the same selection. `FULL_SUITE=1` forces the whole suite. It is still the only way to prove a full run, and a shared change such as a
  primitive, a layout or a service needs one.
- **Run at the most parallelism the machine allows.** The doors plan the lanes from the CPUs, the memory and the test
  pool, and print which limit set the count. Web lanes use the shared `web` pool slots. Android lanes and iOS lanes use
  their own pool lanes (ADR-0088). `E2E_LANES=1` and `--lanes 1` give one lane.
- **Run only through npm or turbo scripts, locally and in CI.** The root doors are `npm run test:e2e:web`,
  `test:e2e:android`, `test:e2e:ios` and `test:e2e:mobile` (both platforms). `npm run e2e:plan` prints the selection and why.
  `npm run test:e2e` (turbo) runs every workspace's local suite. No workflow step starts `playwright test`, `maestro test`
  or `runMaestroFlows.sh` by hand (`selectE2eWiring.test.ts`). CI selects in its own `select-e2e` job (ADR-0087).
  The manual `deployedE2e.yml` still runs the whole suite (ADR-0032 section 4).

### A feature is NOT DONE until every required tier is written AND passing

"Add tests later", "the happy path is enough", "it's a small change", "the tests can't run here", and "unit
tests cover it" are all **VIOLATIONS**. Every required tier is **WRITTEN**, and it runs where
its tier runs: unit and integration in **CI**, LOCAL e2e on a developer's machine, DEPLOYED e2e against a deployed
target. Never skipped. The only deferral is the one above: a story's end-to-end flows may land in the feature's
wrap-up PR, which the story PR names. Report honestly which tiers ran and
which did not; a green unit suite reported as "verified" when the integration tier was never written is a
false status, and false status is worse than a known gap.

Full matrix + enforcement: **`docs/CODING_STANDARDS.md §7.1`**.

## Key conventions

- **Commit messages**: Conventional Commits — `<type>(<scope>): <description>`. Enforced by commitlint.
- **Pull requests**: open every PR as a draft (`gh pr create --draft`); mark it ready when it is ready for review.
- **Formatting**: 4-space indent, single quotes, semicolons, trailing commas, 120-char print width. Enforced by Prettier; run `npm run format` to fix.
- **Exports**: named exports only; default exports only where framework-required (Next.js pages, Expo entry).
- **⛔ Barrel files — only where a PACKAGE EXPORT needs one** (owner directive). A file whose whole body is `export … from` re-exports is permitted ONLY as the target of a `package.json` `exports` entry — the public surface of a workspace package (`@kitchensink/*`, `@commise/*`), including the `src` entry behind a `dist` target. Everywhere else, **import the module that declares the thing**; do not create an intra-package `index.ts` that only forwards, and remove one rather than extend it. A package export is a contract (`@kitchensink/recipe-service-client/hooks` is why `src/hooks.ts` is correctly a barrel over 55 files); an intra-package barrel is a contract with nobody, and it hides the dependency graph, manufactures cycles between modules that never reference each other, restates the surface so it can drift, and makes a 44-symbol re-export read as a small file. ⚠️ The rule has been applied repo-wide and exactly **four** files survive it, each on measured evidence — do NOT "finish the job" by deleting them: `recipe-service/src/database/schema/index.ts` (`client.ts` does `import * as schema` and hands that namespace to `drizzle(pool, { schema })`, and it is also the discovery surface `schemaModelConformance` iterates, so an explicit table list would leave a new table unchecked), and the three `packages/schemas/*/src/schemas.ts` (GENERATED by `contract:generate`, with CI failing on any diff from a regeneration — the change belongs in `contract-gen` and ADR-0014, not in the file). A zero-importer barrel is not a barrel question, it is dead code. Full rule + the table: `docs/CODING_STANDARDS.md §4`.
- **Imports**: `.js`/`.jsx` on aliased imports. Relative imports follow the package's `moduleResolution`: `.js` under `NodeNext` (backend/clients/shared — the base config default), extensionless under `bundler` (`@commise/web`). **Never end a relative import in `.ts`/`.tsx`** — that is `error TS5097` under NodeNext. `import type` for type-only imports. Import order: external packages → internal aliases (blank line between). No relative imports crossing workspace boundaries.
- **Environment variables**: bracket notation only — `process.env['KEY']`, never `process.env.KEY`.
- **Dates**: ISO 8601 strings in interfaces, never `Date` objects.
- **Custom errors**: extend `Error`, call `Object.setPrototypeOf`, provide a matching `is*` type guard.
- **Impure functions**: document with `@sideEffect` JSDoc tag.
- **Function purity**: functions must be pure unless performing I/O, mutations, or external calls.
- **Test files**: unit `*.test.ts` in `__tests__/`. Backend integration `*.integration.test.ts` in `tests/`, backend e2e `*.e2e.test.ts` in `tests/e2e/`; frontend integration `*.integration.test.ts(x)` in `tests/__integration__/`. **Bare `*.spec.ts` is reserved for Playwright** (`tests/e2e/`) — every vitest tier uses `.test.ts`, because a shared suffix makes Playwright try to run vitest files and crash the run. Each non-unit tier needs its own `vitest.*.config.ts`, its own `package.json` script, exclusion from the default `test` globs, **and** a CI step (CI calls them per-workspace by name). Full tables: `docs/CODING_STANDARDS.md §7 Test File Location`. Always import `describe/it/expect/vi` explicitly from `vitest`.
- **Playwright selectors**: `getByRole` and `getByLabel` only — `data-testid` and `page.waitForTimeout()` are banned.
- **Fixture factories**: `make*` functions in `__fixtures__/` accepting `Partial<T>`.
- **TypeScript**: strict mode, zero `any`, no `@ts-ignore`/`@ts-expect-error`.
- **Folder structure**: organize by feature domain (not type); `helpers/` dirs are banned — use `utils/` co-located with consumers or `common/` for cross-cutting concerns.

When you update the Spec Kit section below, keep one line per feature (its name, its folder and any "do not"
warning) and write the feature's detailed rules to `specs/<feature>/agentNotes.md`, never into this file.

<!-- SPECKIT START -->

## Active Spec Kit features

Each active feature keeps the rules that are easy to get wrong in `specs/<feature>/agentNotes.md`. Read that note
before you work on the feature.

- **003B Public Versions**: `specs/003B-public-rewrite/`. Planned, not built. It sits behind one per-market switch with
  no test door: do not build a second step-writing engine (`027-FR-045`, `agentNotes.md`).
- **027 Flow Steps**: `specs/027-rewritten-steps/`. Planned, not built. A replace never changes the rights label, and
  an imported recipe goes public only through 003B-FR-015's two doors (`agentNotes.md`).
- **003A Signed-out Reading**: `specs/003A-signed-out-reading/`. Planned, not built. It ships dark on purpose: do
  not turn it on until 016 and 020 ship (owner ruling 2026-11-09).
- **020 Content Source Check**: `specs/020-content-source-check/`. The public hold lives in the read rule, written
  once (ADR-0074).
- **019 Offline Mode**: `specs/019-offline-mode/`. ADR-0069's three conditions are its exit gate.
- **017 ReciMe Parity**: `specs/017-recime-parity/`. A delta spec that merges into eight owner specs.
- **015 Publishing Rewards**: `specs/015-publishing-rewards/`. Implementation is stopped at the owner's stop line:
  do not build it.

⚠️ Spec Kit 1.4.6 reads the feature from `SPECIFY_FEATURE` and gitignores `.specify/feature.json` (a per-checkout
pointer that other sessions overwrite). This repo's single-branch directive defeats the numeric branch prefix, so
name the feature on every Spec Kit command: `SPECIFY_FEATURE=<NNN>-<name> <command>`, for example
`SPECIFY_FEATURE=016-legal-compliance-framework bash .specify/scripts/bash/setup-plan.sh --json`. The
agent-context hooks (`after_specify`, `after_plan`) are disabled in `.specify/extensions.yml` because they rewrite
this Spec Kit section; do not re-enable them.

<!-- SPECKIT END -->
