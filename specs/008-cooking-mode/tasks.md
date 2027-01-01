# Feature 008 — Cooking Mode — Tasks

**Feature**: `008-cooking-mode`  
**Status**: Draft  
**Source**: [spec.md](spec.md) | [plan.md](plan.md) | [product-spec](product-spec/product-spec.md)

---

## US Reference

| ID     | Story                                                                                              | Priority        | FRs            |
| ------ | -------------------------------------------------------------------------------------------------- | --------------- | -------------- |
| US-001 | Enter Cooking Mode and see the current step in large readable text, with the coming steps below it | P2 Must Have    | FR-032         |
| US-002 | Navigate forward/backward through steps without losing position                                    | P2 Must Have    | FR-033         |
| US-003 | Start timers directly from timed steps                                                             | P2 Must Have    | FR-034         |
| US-004 | Receive clear alert when a timer completes                                                         | P2 Must Have    | FR-034         |
| US-005 | Keep device screen awake while Cooking Mode is active                                              | P2 Must Have    | FR-035         |
| US-006 | Use voice commands for next/back/timer                                                             | Should Have     | FR-033, FR-034 |
| US-007 | Recover an in-progress session after short interruption                                            | Should Have     | FR-033, FR-035 |
| US-008 | Check off ingredients in a side panel while cooking                                                | **P3 v1 scope** | **FR-032a**    |
| US-009 | Apply cook-time scaling guidance in mode                                                           | **P3 v1 scope** | **FR-034a**    |

> **Scope change (2026-08-05 revalidation gate).** US-008 and US-009 were promoted from _Could Have_ into v1 scope and now have
> backing requirements `FR-032a` / `FR-034a` (spec.md D-001). US-006 (voice control) remains _Should Have_ and US-007 remains as
> specified; cross-device sync remains **out of scope**.

---

## Dependency Graph

```
T-000 (scaffold both packages) ─→ everything except T-004 and T-005
  │
  ├─→ T-001 ─┬─→ T-002 ─┬─→ T-006 ─┬─→ T-011 ─→ T-019 (Playwright)
  │          │          │          └─→ T-012 ─→ T-020 (Maestro)
  │          │          ├─→ T-008
  │          │          ├─→ T-013 ─→ T-021 (integration)
  │          │          ├─→ T-014
  │          │          ├─→ T-015   (FR-032a) ─→ T-015a (screen wiring; also needs T-016)
  │          │          └─→ T-016   (FR-034a)
  │          │
  │          └─→ T-003 ─┬─→ T-009
  │                     └─→ T-010
  │
  ├─→ T-007 (depends on T-001)
  ├─→ T-017 (unit — Test-first, precedes T-002/T-003/T-004/T-005)
  └─→ T-018 (component — Test-first, precedes T-006…T-010, T-015, T-016)

T-004, T-005 (independent wake-lock platforms, one hook signature) ─→ T-004a ─→ T-011, T-012
```

`T-017`/`T-018` are drawn from `T-000` because, being `Test-first: true`, they are written **before** the implementation tasks
they cover; the arrows above show coverage order, not "wait until implemented".

---

## US-001 — Enter Cooking Mode and see the current step in large readable text, with the coming steps below it

- [ ] **T-000** [P1] [US-001] Scaffold the two new packages — `packages/shared/cooking/` (`@kitchensink/cooking-core`) and `packages/apps/commise/features/cooking/` (`@commise/features-cooking`)
    - **Depends on**: none
    - **Implements**: plan.md §1 Platform Targets, GR-009
    - **Acceptance**: Both `package.json`s follow GR-009 scoping; `features-cooking` depends on `@commise/features-core`, `@commise/ui`, `@commise/i18n`, `@kitchensink/recipe-core`, `@kitchensink/cooking-core`; `cooking-core` depends on **no** UI package and no platform SDK; tsconfig/vitest configs extend the shared `@kitchensink/*` tool configs; `npm run build` and `npm run typecheck` pass from a clean state.

- [ ] **T-001** [P1] [US-001] Define the platform-free session status and timer types — `packages/shared/cooking/src/types.ts`, `packages/shared/cooking/src/timer.ts`
    - **Depends on**: T-000
    - **Implements**: plan.md §2 data model, FR-032
    - **Acceptance**: Types compile under `strict: true`; all exported interfaces carry JSDoc (NFR-001, NFR-002). **Defines no recipe-shaped type** — `RecipeStep` is imported from `@kitchensink/recipe-core` (GR-007 AC-007-d; spec.md D-003). Defines no stored session: that is the record of T-013 (ADR-0094), whose own test shows that it survives a JSON round-trip.

- [ ] **T-002** [P1] [US-001] Implement the step rules and the step navigation — the rules in `packages/shared/cooking/src/place.ts` and `packages/shared/cooking/src/stepDigest.ts`, the hook in `packages/apps/commise/features/cooking/src/useCookingSession.ts`
    - **Depends on**: T-001
    - **Implements**: FR-032, FR-033
    - **Acceptance**: Next step and Back move by one step. Back on the first step stays there, and the screen leaves to the recipe. Next step on the last step completes the session. Next step marks the step that the cook leaves. The step and the marks are in the kept record (ADR-0094), and the hook holds no second copy of the rules. 100% unit-test coverage of the rules in `cooking-core`.

- [ ] **T-007** [P2] [US-001] Build `StepDisplay` component (large instruction text, optional image, step counter) — `packages/apps/commise/features/cooking/src/StepDisplay.tsx`
    - **Depends on**: T-001
    - **Implements**: plan.md §4, FR-032, SC-007
    - **Acceptance**: Instruction text ≥32sp; image lazy-loaded; step position visible; `getByRole` queryable accessible name (NFR-003); color paired with icon/text for states (NFR-004).

- [ ] **T-006** [P2] [US-001] Build `CookingModeScreen` orchestrator composing StepDisplay, Navigation, and Timers — `packages/apps/commise/features/cooking/src/CookingModeScreen.tsx`
    - **Depends on**: T-002, T-007, T-008, T-009
    - **Implements**: plan.md §4 component architecture, FR-032
    - **Acceptance**: Screen opens at the kept step, or at the first step of a new session, and is the ONLY orchestrational component — it owns `useCookingSession`, the wake lock and the timers, and SELECTS which step surface to render, so no leaf ever receives a behaviour-switching mode flag. The screen hold follows T-004a.
    - **Leaving and finishing are different (corrected 2027-01-01)**: leaving writes nothing, and the kept record (ADR-0094) stays, so the cook can come back. Leaving never ends a session. Finish ends it, and the other ends are in FR-032a, FR-039 and FR-040. Signing out on the device removes the record, and so does a change of cook (ADR-0094).
    - **A timer's end is told once (REQ-006)**: each run of a timer has a number (`run` in `keptRecord.ts`), and the end of a run is told once, also after a restore. A second start of the same timer changes nothing.

- [ ] **T-011** [P3] [US-001] Add Cooking Mode web route/entry point wired to recipe selection — `packages/apps/commise/web/src/app/[locale]/recipes/[id]/cook/page.tsx`
    - **Depends on**: T-006, T-004a
    - **Implements**: plan.md §1 Web target
    - **Acceptance**: Route `/{locale}/recipes/{id}/cook` loads `CookingModeScreen`; steps come from the **existing** `GET /api/v1/recipes/{id}` detail payload (`steps: RecipeStepView[]`) via `@kitchensink/recipe-service-client` — **no new endpoint** is added and none is called (plan.md §3); auth gate enforced.
    - **Path corrected 2026-08-09**: the task previously named `web/src/routes/cooking.tsx` and a `/cooking/:recipeId` URL. `@commise/web` is a Next **App Router** app with no `src/routes/` directory at all, and every recipe surface is nested under `src/app/[locale]/recipes/[id]/…` (`edit`, `versions`). Cooking Mode is a recipe surface and belongs there too — a top-level `/cooking` route would also have lost the `[locale]` segment the whole app is keyed on.

- [ ] **T-012** [P3] [US-001] Add Cooking Mode mobile screen entry wired to recipe selection — `packages/apps/commise/mobile/src/screens/CookingModeScreen.tsx`
    - **Depends on**: T-006, T-004a
    - **Implements**: plan.md §1 Mobile target
    - **Acceptance**: Screen pushed from recipe detail; passes recipeId; auth gate enforced; Expo-compatible.

---

## US-002 — Navigate forward/backward through steps without losing position

- [ ] **T-008** [P2] [US-002] Move between the steps (Back and Next step, swipe, arrow keys; the list of steps is T-037) — `packages/apps/commise/features/cooking/src` (`page/CookingDockActions`, `useStepSwipe.ts`, `useArrowKeys.ts`)
    - **Depends on**: T-002
    - **Implements**: FR-033, plan.md §4 Navigation UX
    - **Acceptance**: Back and Next step are touch targets of at least 48×48dp. Swipe, and on the web the arrow keys, also move between the steps, but they never leave or finish: on step 1 only Back leaves, and on the last step only the forward button finishes. The page says which step shows and how many there are. `getByRole` labels for prev/next (NFR-003).

---

## US-003 — Start timers directly from timed steps

- [ ] **T-003** [P1] [US-003] Implement countdown timer engine with concurrent timer support — `packages/shared/cooking/src/timer.ts`
    - **Depends on**: T-001
    - **Implements**: FR-034, plan.md §4 Timer Component
    - **Acceptance**: Multiple timers run concurrently; pause/resume per timer; remainingMs decrements accurately; no `any` types (NFR-001); unit tests cover concurrent + pause scenarios.

- [ ] **T-009** [P2] [US-003] Build `TimerBadge` and `ActiveTimers` panel components — `packages/apps/commise/features/cooking/src/TimerBadge.tsx`
    - **Depends on**: T-003
    - **Implements**: FR-034
    - **Acceptance**: Timed steps show start action; countdown visible while active; concurrent timers listed; accessible labels (NFR-003); non-color state cues (NFR-004).

---

## US-004 — Receive clear alert when a timer completes

- [ ] **T-010** [P2] [US-004] Build `TimerAlert` component (audible chime, pulsing visual banner, ARIA live region) — `packages/apps/commise/features/cooking/src/TimerAlert.tsx`
    - **Depends on**: T-003
    - **Implements**: FR-034, plan.md §4 TimerAlert
    - **Acceptance**: Timer completion triggers sound + visual pulse; ARIA live region announces to screen readers; accessible dismiss action (NFR-003, NFR-004).

---

## US-005 — Keep device screen awake while Cooking Mode is active

> **Where the code is (corrected 2027-01-01).** T-000's acceptance requires `@kitchensink/cooking-core` to depend on **no platform
> SDK**, so no wake-lock code is there. The two platform adapters are in the design system, `packages/apps/commise/ui/src/keepAwake`,
> because the recipe page uses them too. Both stand behind one hook, `useKeepAwake(on)`, so cooking mode is the same on both platforms.

- [ ] **T-004a** [P2] [US-005] The hook that holds the screen on while the cook cooks — `packages/apps/commise/features/cooking/src/useCookingKeepAwake.ts`
    - **Depends on**: T-004, T-005
    - **Implements**: FR-035, plan.md §5
    - **Acceptance**: Holds the screen on while the session is open, and lets go on Done and when the cook leaves. A timer that runs or rings keeps the hold after Done. It tells the screen whether this device can keep the screen on, so the screen makes no promise that it cannot keep. Imports no browser or Expo API.

- [ ] **T-004** [P2] [US-005] Implement the **web** wake-lock adapter (`navigator.wakeLock`) — `packages/apps/commise/ui/src/keepAwake/wakeLock.ts`, `packages/apps/commise/ui/src/keepAwake/useKeepAwake.ts`
    - **Depends on**: none
    - **Implements**: FR-035, plan.md §5 Screen Wake Lock
    - **Acceptance**: A hold returns its own release, which removes the `visibilitychange` listener **and** releases the lock, also a lock that the browser grants after the release. A release called twice does nothing the second time. **No listener is registered at module scope** — a top-level `document.addEventListener` throws `ReferenceError: document is not defined` on SSR import and takes down the route, so a test in the node environment imports the module and renders a component with `useKeepAwake(true)` to a string, without an error. Asks again only while the hold lives, and never twice at once; graceful no-op when the API is absent or the request is rejected; marked `@sideEffect`.

- [ ] **T-005** [P2] [US-005] Implement the **native** wake-lock adapter (`expo-keep-awake`) — `packages/apps/commise/ui/src/keepAwake/useKeepAwake.native.ts`
    - **Depends on**: none
    - **Implements**: FR-035, plan.md §5 Screen Wake Lock
    - **Acceptance**: Uses `activateKeepAwakeAsync(tag)` / `deactivateKeepAwake(tag)` — the API `expo-keep-awake@57` actually exports; `KeepAwake.activate()` does **not** exist and must not be used. File uses the `.native.ts` suffix so Metro resolves it (never `-rn`/`-native`); the hook has the **same** signature as on the web (T-004), so the calling hook is platform-agnostic. Activate/deactivate must use the SAME tag — a mismatch leaves the lock held forever (REQ-CN-002). Verified on iOS + Android.

---

## US-007 — Recover an in-progress session after short interruption

- [ ] **T-013** [P3] [US-007] The kept cooking session of ADR-0094, with the 4-hour and 24-hour rules — `packages/apps/commise/features/recipes/src/session/kept`
    - **Depends on**: T-002. The open part also waits for KEPT-SCREEN (named under "Cooking page redesign")
    - **Implements**: FR-038 to FR-040, FR-033, FR-035
    - **One store**: this is the only store of a cooking session. No second one is built in `cooking-core` or elsewhere.
    - **Built, with unit tests beside it in `__tests__/`**: the record (`keptRecord.ts`), the store (`keptSessionStore.ts`) and the 4-hour and 24-hour rules (`sessionClock.ts`).
    - **Open until KEPT-SCREEN merges**: the cooking screen takes its step from this record. The question itself is T-038.
    - **Acceptance**: Every change is saved when the cook makes it. Opening again restores the step and the active timers. A session idle for less than 4 hours opens at its step with no question. From 4 hours, the question of T-038 comes first (FR-039). After 24 hours the session ends by itself (FR-040).

---

## US-006 — Use voice commands for next/back/timer

> **Port/adapter split — BOTH platforms (owner ruling, 2026-08-09).** The Web Speech API may not be imported into the
> platform-free `cooking-core`, so T-014 is a **pure grammar + port** there, with **two adapters** in the feature package.
>
> An earlier revision of this note recorded voice as an accepted **web-only** divergence, on the grounds that Expo ships no
> built-in speech recognition. **That ruling is reversed:** the owner requires voice on web _and_ mobile, restoring compliance
> with the cross-platform rule. `expo-speech-recognition` supplies the native capability and, usefully, exports a
> Web-Speech-**compatible** recognition class — so the restart/latch/dispose policy stays ONE representation that both adapters
> bind, rather than two implementations free to drift.
>
> **Known risk, recorded not hidden:** that library's `latest` is `56.0.1` with no `sdk-57` dist-tag, while this repo runs
> Expo 57 / RN 0.86 — one SDK generation behind. Stub-based tests prove the adapter's _contract_, not that the native module
> works on a real device; on-device verification is an open residual risk (T-020 / device sweep).
>
> **Open requirement gap (now MORE pressing, since mobile prompts at the OS level):** nothing in the spec covers microphone
> **consent** — RESOLVED 2026-08-09 by construction. Starting recognition automatically on entry would be a privacy-hostile
> default, so `CookingModeScreen` renders an explicit **opt-in toggle** on both platforms and the press itself is the consent
> signal: recognition never starts on mount. `denied` and `unsupported` are settled states that keep the control mounted,
> `aria-disabled` and explained with a localized remedy, so a cook is never left pressing something inert. On native the adapter
> additionally requests OS permission and **fails safe** — a denial yields a working no-op, never a throw or a retry loop.
> US-006 should still record the opt-in as a stated requirement rather than leaving it an implementation choice.

- [ ] **T-014** [P3] [US-006] Implement the pure voice command grammar + port — `packages/shared/cooking/src/voiceControl.ts`
    - **Depends on**: T-002
    - **Implements**: plan.md §5 Voice Control, FR-033, FR-034
    - **Acceptance**: A **closed, whole-utterance** grammar — the normalized transcript must EQUAL a declared phrase. Containment matching is forbidden: "next door" or "pause the music" must resolve to `null`, because a misfired command loses the cook's place mid-recipe. Unrecognised input returns `null` rather than guessing. The synonym table rejects a duplicate phrase (ambiguity silently resolved by table order) and a phrase that normalizes to empty (which would make **silence** a command). English MVP; the matcher factory takes a synonym table so a localized grammar has a seam.

- [ ] **T-014a** [P3] [US-006] Implement the **web** voice adapter over the Web Speech API — `packages/apps/commise/features/cooking/src/voiceControl.ts`
    - **Depends on**: T-014
    - **Implements**: plan.md §5 Voice Control
    - **Acceptance**: Satisfies `VoiceControlPort`; SSR-safe (no `window`/`document` at module scope) and a no-op when the API is absent. Chrome ends recognition after silence, so `end` restarts it — bounded by a consecutive-restart cap and a fatal-error latch (`not-allowed`, `service-not-allowed`, `audio-capture`, `aborted`) so a dead recogniser cannot hot-loop the microphone. The disposer stops recognition and detaches every listener, and guards an event the browser had already queued. **Not auto-started** — see the consent gap above.

- [ ] **T-014b** [P3] [US-006] Implement the **native** voice adapter over `expo-speech-recognition` — `packages/apps/commise/features/cooking/src/voiceControl.native.ts`
    - **Depends on**: T-014
    - **Implements**: plan.md §5 Voice Control, cross-platform rule (CLAUDE.md §14)
    - **Acceptance**: Satisfies the SAME `VoiceControlPort` as T-014a and binds the SAME shared restart/latch/dispose policy — `expo-speech-recognition` exports a Web-Speech-**compatible** recognition class, so that policy must have one representation, not two. Requests OS permission via `ExpoSpeechRecognitionModule.requestPermissionsAsync()` before starting, and **fails safe on denial**: no start, no throw, no retry loop, and a working no-op disposer. The Expo config plugin is registered in `@commise/mobile`'s app config with explicit microphone and speech-recognition permission copy — without it neither OS can even prompt. Tested against a recording stub (the `expoKeepAwakeStub` pattern), with a test asserting both adapters honour the same policy so the platforms cannot drift.
    - **Residual risk — investigated 2026-08-09, and it CANNOT be closed by updating Expo.** Verified against the registry: `expo`'s `latest` is `57.0.11` and there is no stable SDK 58 (only a canary), while `expo-speech-recognition`'s `latest` is `56.0.1` with dist-tags stopping at `sdk-55`. **The app is already on the newest Expo SDK; the library is the one behind**, so moving Expo forward widens the gap rather than closing it. The only version-matching alternative would be downgrading the whole mobile app 57 → 56 — a large regression to accommodate one _Should Have_ feature, and not recommended.
      What makes it _plausible_ rather than merely hoped-for: the module declares `peerDependencies: { expo: '*' }`, has **no runtime dependencies**, and ships a standard `expo-module.config.json` with no pinned `expo-modules-core` — so autolinking is not version-gated. Expo modules are usually forward-tolerant across one generation.
      What is still **unproven**: that it autolinks, builds, and captures audio on a real device under SDK 57. The stub tests prove the adapter's _contract_ only. Closing this needs a device or EAS build (T-020 / device sweep), or an upstream `sdk-57` release. **The SDK patch bump attempted here (`57.0.8 → 57.0.11`) was REVERTED** — it broke the Android build. `~57.0.11` changed npm's hoisting, moving `@expo/cli` to the repo root, where its bundled `chalk@4` resolves the hoisted **ESM** `ansi-styles@6`; Node 24 (now the GitHub Actions default) `require()`s ESM instead of throwing, so chalk loads with no styles and `expo prebuild` crashes at import — the release APK build fails in ~3 minutes and the Maestro flow never runs. A version pin and two `overrides` forms were tried first; only the revert worked. Moving the SDK belongs in its own PR.

---

## US-008 — Check off ingredients in a side panel while cooking

- [ ] **T-015** [P3] [US-008] Build `IngredientChecklist` panel component — `packages/apps/commise/features/cooking/src/IngredientChecklist.tsx`
    - **Depends on**: T-002, T-000
    - **Implements**: **FR-032a**
    - **Acceptance**: Pure `props → JSX` (checked ids in, `onToggle` out — no fetching, no mutation). Panel opens and dismisses without leaving the current step; checked state survives step navigation and session resume (FR-032a) and **never** writes to the stored recipe — a test asserts no recipe mutation call is issued. Ingredients read from `@kitchensink/recipe-core`; check state accessible via `getByRole('checkbox')` with non-color cues (NFR-003, NFR-004).

- [ ] **T-015a** [P3] [US-008, US-009] Wire the ingredient parts into the cooking screen, web and native — the screen that mounts `CookingTopBar`
    - **Depends on**: T-015, T-016
    - **Implements**: **FR-032a**, **FR-034a**
    - **Scope**: the screen passes `ingredients` to the top bar, and mounts the scale note (`CookingScaleNote`) and the two-column layout (`CookingTwoColumnLayout`). Each part is already built on web and native; this task mounts them.
    - **Tests, written first and watched red**:
        - Vitest, web and native, one case per state: the recipe has ingredients and the layout is the narrow one (the top bar shows the Ingredients button); the layout has the ingredient column (no Ingredients button, because the column shows the list); the recipe has no ingredients (no Ingredients button and no column).
        - Vitest, native: the top bar's Ingredients button has an accessibility label, and the test reads the button by that label.
        - Vitest, web: the cooking screen sets up the width container that the top bar's narrow rule reads. The test fails when the container is removed.
        - Playwright, web: open Cooking Mode on a recipe with ingredients, select the Ingredients button, see the ingredient sheet, close it, and the same step is still shown.
        - Maestro, native: the same story as the Playwright flow.
    - **Acceptance**: spec.md US-008 scenario 6 and FR-032a hold on the mounted screen (open and dismiss without leaving the step). FR-034a's note shows while the servings differ from the recipe's own, and its control opens the ingredient list.

---

## US-009 — Apply cook-time scaling guidance in mode

- [ ] **T-016** [P3] [US-009] Build `ScaleSelector` component — scales **quantities only**, never times — `packages/apps/commise/features/cooking/src/ScaleSelector.tsx`
    - **Depends on**: T-002, T-000
    - **Implements**: **FR-034a**
    - **Acceptance**: Pure `props → JSX` (`scaleFactor` in, `onScaleChange` out). Selecting a factor recalculates displayed ingredient quantities and **leaves every timer duration untouched** — a test sets 2× and asserts each `CookingTimer.durationMs` is unchanged. When `scaleFactor !== 1` an advisory states cook times are not scaled and may need adjustment (FR-034a). Never mutates the stored recipe.
    - **Note**: the prior "timer recalculation" wording is superseded by spec.md **D-002** — cook time does not scale linearly with yield, so auto-scaling timers would emit wrong and potentially unsafe instructions.

---

## Cross-Cutting

> **Test tiers (added 2026-08-05).** The prior task list carried unit tests only. Per the repository's testing policy, UI code
> requires a vitest component test for **every** state (loading, empty, populated, error, disabled, each branch — not just the
> happy path), **plus** Playwright for web user stories **and** a Maestro flow for mobile. T-018…T-021 close that gap; they are
> written **before** the code they cover (TDD red → green), and T-017…T-021 are all `Test-first: true`.

- [ ] **T-017** [P1] [US-001, US-002, US-003, US-004] `Test-first: true` — unit tests for session, timer engine, wake lock, persistence — `packages/shared/cooking/src/__tests__/`, for the session and its persistence `packages/apps/commise/features/recipes/src/session/kept/__tests__/`, and for the wake lock `packages/apps/commise/ui/src/keepAwake/__tests__/`
    - **Depends on**: T-000
    - **Implements**: NFR-001, plan.md testability
    - **Acceptance**: Covers the changes of the kept session and the first/last step boundaries; concurrent timer lifecycle with pause/resume; wake-lock acquire/dispose incl. the SSR import-safety case; the JSON round-trip of the kept record (T-013); scale factor leaves timer durations untouched (FR-034a); checked-ingredient state survives restore (FR-032a). Written to **fail if the logic is broken** (mutation lens), not merely to execute it.

- [ ] **T-018** [P2] [US-001…US-005, US-008, US-009] `Test-first: true` — vitest component tests for every Cooking Mode UI state — `packages/apps/commise/features/cooking/src/__tests__/`
    - **Depends on**: T-000
    - **Implements**: testing policy (UI), NFR-003, NFR-004
    - **Acceptance**: Each of `StepDisplay`, `StepNavigation`, `TimerBadge`/`ActiveTimers`, `TimerAlert`, `IngredientChecklist`, `ScaleSelector`, `CookingModeScreen` has tests for loading, empty (recipe with zero steps), populated, error, and disabled/boundary states — including the first/last-step disabled affordances and the timer-complete alert. Queries use `getByRole`/`getByLabel`. Native variants covered by `*.native.test.tsx` siblings.

- [ ] **T-019** [P3] [US-001…US-005] `Test-first: true` — Playwright e2e for the web cooking journey — `packages/apps/commise/web/tests/e2e/cookingMode.spec.ts`
    - **Depends on**: T-011
    - **Implements**: testing policy (web happy path)
    - **Acceptance**: Enters Cooking Mode from recipe detail, advances through all steps, navigates back without losing position, starts a timer and observes completion, and exits. `getByRole`/`getByLabel` only — `data-testid` and `page.waitForTimeout()` are banned. Bare `.spec.ts` under `tests/e2e/` is reserved for Playwright.

- [ ] **T-020** [P3] [US-001…US-005] `Test-first: true` — Maestro flow for the mobile cooking journey — `packages/apps/commise/mobile/.maestro/cooking/cooking-mode-flow.yaml`
    - **Depends on**: T-012
    - **Implements**: testing policy (mobile happy path), cross-platform rule
    - **Acceptance**: Opens a recipe, enters Cooking Mode, advances and reverses steps, starts a timer, then **exits, re-enters and asserts resume at the same step, and finally finishes and asserts a fresh start** — that last part is the only on-device proof that `exit` and `finish` were not collapsed. Runs in CI under the `heavy-e2e` PR label.
    - **"Confirms the screen stays awake" was NOT achievable as originally written (corrected 2026-08-09).** Maestro reads the app's view hierarchy and has no window onto the OS keep-awake flag; an emulator's display timeout also far exceeds any flow, so a **broken** wake lock would still pass a waiting assertion — the test would have been theatre. The flow asserts the closest honest proxy (uninterrupted dwell during which the countdown advances) and the acquire/release contract is pinned by unit tests instead. Genuine confirmation belongs to the manual device sweep tracked as a residual risk.
    - **The seed has no steps.** `recipe-service`'s SQL seed creates recipes with zero ingredients and zero steps, so a seeded recipe cannot be cooked. The flow builds its own two-step recipe through the create wizard (step 1 carrying a timer). Inherent to the seed, not a workaround.

- [ ] **T-021** [P3] [US-007] `Test-first: true` — integration tests for the kept session and the 24-hour end — `packages/apps/commise/features/recipes/tests/__integration__`, `packages/apps/commise/features/cooking/tests/__integration__`
    - **Depends on**: T-013, KEPT-SCREEN, KEPT-MARKS
    - **Implements**: testing policy (non-UI: unit **and** integration), FR-033
    - **Acceptance**: Persists a live session, restores it across a simulated process restart, asserts step index, checked ingredients, scale factor, and active timers all survive; asserts that a session idle for more than 24h has ended (FR-040), so the recipe opens a new session at its first step.
    - **Built**: `keptSessionStore.integration.test.ts` in the recipes package covers two tabs, an edited recipe and sign-out on the real store. KEPT-SCREEN brings the cases for the step and the 24-hour end, KEPT-MARKS those for the ingredient ticks and the servings.

---

## Cross-Cutting — Contract consumption (GR-015 §15-b, GR-017 §17-b, §17-e.12)

> **008 owns no service**, so every service-side obligation is **deliberately out of scope here**: there is no
> zod to author, no `contract:generate` script, no schema package to create, no `CONTRACT_HASH` boot assertion,
> no turbo `inputs`, no `ZodValidationPipe`, no `z.strictObject()` request body, no storage-floor parity test and
> no non-HTTP ingress. All of those belong to **`@kitchensink/recipe-service`** and are tasked in 001.
> 008's obligation is the **client half** — and it had **no task at all**, which is GR-017 §17-e.12's failure
> mode: an obligation with no task is an obligation that does not ship.

- [ ] **T-022** [P1] [US-001] Fetch recipes through the typed client and **parse every response on receipt** with `@kitchensink/schema-recipe` — `packages/shared/cooking/src/recipe-source.ts`
    - **Depends on**: T-001
    - **Implements**: FR-032, GR-015 §15-b.1, GR-016 §16-c.3, GR-017 §17-b.2/§17-b.3, §17-f (the **required** half)
    - **Acceptance**: Cooking Mode reads recipes via **`@kitchensink/recipe-service-client`**, never with a bare `fetch` and never against a hand-written type. The response body is parsed with `@kitchensink/schema-recipe`'s runtime zod **at the moment it arrives**; a parse failure surfaces a typed error naming the field and Cooking Mode **refuses to enter** rather than rendering a half-understood recipe. The existing `packages/clients/recipe-service/src/contractSkew.ts` guard covers this consumer — **do not add a second skew guard**.
    - **⚠️ Why this is load-bearing for 008 specifically**: a cook is holding a hot pan. A missing `instruction` rendered as `undefined`, or a `timerSeconds` silently read as `NaN`, is a safety-adjacent failure, not a cosmetic one. Parsing on receipt is what turns it into a refusal instead.
    - **⛔ Do NOT add server-side response validation.** GR-016 §16-g defers a **producing service** parsing what it **emits** — an owner decision, not an unfinished task. This task is the **consumer** parsing what it **received** (GR-017 §17-f); only this half is required.
    - **Tests**: unit (a response with a missing `instruction`, a renamed `timerSeconds`, a wrong-typed `stepNumber` and an absent `steps` array each raise the typed parse error and block entry) **AND** integration (`tests/__integration__/*.integration.test.ts` against a booted recipe service, plus a hand-skewed fixture that must fail).

- [ ] **T-023** [P1] [US-003] Bound `timerSeconds` at 008's **product** ceiling before it reaches the timer engine — `packages/shared/cooking/src/timer.ts`
    - **Depends on**: T-003, T-022
    - **Implements**: FR-034, GR-016 §16-d (the floor is a **floor, not a target**)
    - **⚠️ Read this precisely — the storage floor is ALREADY satisfied upstream.** `timerSeconds` is `positiveInt4()` (`packages/shared/recipe-core/src/recipeRequestBounds.ts:257`), asserted to accept the `int4` ceiling and reject ceiling+1 by `packages/shared/recipe-core/src/__tests__/recipeRequestBounds.test.ts`. So this is **not** the "no upper bound" defect — that one is fixed. Do **not** file it as such, and do **not** loosen or duplicate the service-side bound.
    - **Acceptance**: The gap is that `int4`'s ceiling is **2,147,483,647 seconds ≈ 68 years**, which is a valid _column_ value and an absurd _cooking timer_. 008 therefore applies its **own, tighter product bound** on consumption — a documented maximum (a cooking timer measured in hours, not decades) — and a value above it is surfaced as an explicit "timer too long to run" state rather than started, clamped silently, or overflowed into a `setTimeout` delay the platform cannot represent. GR-016 §16-d's rule that "the column allows it is not an argument for accepting it" is the governing clause; 008 owns this number because it is a product decision with no storage floor to derive from.
    - **⛔ The bound belongs to 008's consumption, not to `recipes.schema.ts`.** Tightening the wire schema would reject recipes the service legitimately stores and is a contract change 008 does not own — raise it against 001 if the product wants it portfolio-wide.
    - **Tests**: unit (a timer at the product ceiling starts; ceiling+1 yields the "too long" state and never calls the platform timer; the `int4` ceiling value does **not** overflow or wrap; `0`/absent means "no timer" and starts nothing — `undefined`, not `0`, is how "no timer" is expressed) **AND** integration (a recipe carrying an over-long `timerSeconds` loads into Cooking Mode with the step readable and only the timer affordance disabled).

- [ ] **T-024** [P2] [US-001] Keep web and mobile entry points in lockstep on the derived types — `packages/apps/commise/web`, `packages/apps/commise/mobile`
    - **Depends on**: T-011, T-012, T-022
    - **Implements**: GR-015 §15-b.4, GR-017 §17-b.1, CODING_STANDARDS §14.1 (lockstep parity), §14.3
    - **Acceptance**: Neither app nor `@commise/ui` declares a recipe wire shape; both entry points consume the T-001 derived types and the T-022 parsed result, so the step/timer contract is described **once** for both platforms. Platform-specific files use the `.native.ts(x)` suffix (never `.mobile.*`). T-011 and T-012 ship in the **same release**. All user-facing copy — including the T-023 "timer too long" and T-022 "recipe could not be read" states — goes through the localization path, never a hard-coded literal.
    - **⚠️ Two stale paths corrected in this file**: T-011 named `packages/apps/commise/web/src/routes/cooking.tsx`, but `@commise/web` is a **Next.js App Router** app with **no `src/routes/`** directory — the route is `packages/apps/commise/web/src/app/[locale]/cooking/[recipeId]/page.tsx`. T-012's `packages/apps/commise/mobile/src/screens/CookingModeScreen.tsx` is correct (that directory exists).
    - **Tests**: **vitest component tests for EVERY path/state on BOTH platforms** — entering, first/last step, populated, parse-failure refusal (T-022), timer idle/running/paused/completed/too-long (T-023), wake-lock unsupported, the question after 4 hours with both answers (T-038), voice-unsupported, ingredient panel open/closed — not a representative sample **AND** **Playwright** (`packages/apps/commise/web/tests/e2e/cookingMode.spec.ts`, `getByRole`/`getByLabel` only, no `data-testid`, no `waitForTimeout`) per happy-path story **AND** a **Maestro** flow (`packages/apps/commise/mobile/.maestro/cooking/*.yaml`) per story, matching the Playwright specs one-for-one.

---

## Cooking page redesign (added 2026-12-31)

The approach is in [plan.md](plan.md) §11. New parts merge first, with their tests and without a caller. A later task then puts them on the
screen and deletes what they replace. The column "Wired by" names that task and the file that will import the part. If a task is dropped, its
unused parts are removed with it.

**Deferral, 2026-12-31.** The exports in this table have no caller on purpose until the task in the column "Wired by" merges, at the latest on
2027-01-10. A part that still has no caller after that date is removed.

Each task brings its unit, component and integration tests in its own pull request, on web and native. Only browser specs and phone flows that
prove a whole journey may wait for T-041, which is their named wrap-up task.

Some tasks also wait for the work that puts the kept session (T-013, ADR-0094) to use. Each part has its own pull request, and "Depends on"
names it like this:

- **KEPT-SCREEN** (pull request #810): the cooking screen, with its ticked lines, reads and writes the kept session.
- **KEPT-MARKS** (pull request #825): the ingredient ticks, the step mark and the servings of the recipe page do the same.
- **KEPT-TABS** (pull request #828): two open tabs share one kept session, and only one of them plays the sound.

Short names: `cooking` = `packages/apps/commise/features/cooking/src`, `ui` = `packages/apps/commise/ui/src`, `core` =
`packages/shared/cooking/src`. A component name means the web file and the `.native.tsx` file.

| Part (module)                                                                         | Exports                                                                                                                                                                                                                                                                                                                            | Built by | Wired by                                                                                                                     |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `ui/tokens/typography.ts`, `ui/tokens/colors.ts`, `ui/tokens/gapFor.ts`               | type roles `stepText`, `stepLabel`, `timerFigure`, `timerName`; colours `paperCalm`, `inkSoft`, `actionSoft`, `onActionSoft`, `chipFill`, `lineRule`, `ringing`, `readingGround`, `backFill`, `onRinging`, `onRingingFill`, `ringingButton`, `progressFill`, `progressTrack`; `gapFor`, `gapCss`                                   | T-026    | T-032 (`cooking/page/*`), T-034 (`cooking/timerSection/*`), T-036 (`ringing`, `onRinging`, `onRingingFill`, `ringingButton`) |
| `ui/lineFit/labelFit.ts`                                                              | `labelWidth`, `firstThatFits`                                                                                                                                                                                                                                                                                                      | T-026    | T-032 (`cooking/page/CookingHeading`, `cooking/page/CookingDockActions`), T-034 (`cooking/timerSection/barFit.ts`)           |
| `ui/lineFit/fitLine.ts`                                                               | the line roles `stepText`, `body` and `meta`                                                                                                                                                                                                                                                                                       | T-026    | T-032 (`cooking/page/NowStepLine`, `cooking/page/ComingSteps`, `cooking/page/PreviousStep`)                                  |
| `cooking/room/*`                                                                      | `CookingRoom`, `useCookingRoom`, `usePressWord`                                                                                                                                                                                                                                                                                    | T-026    | T-032 (`cooking/CookingSessionScreen`), T-034 (`cooking/timerSection/useTimerSection.ts`)                                    |
| `ui/fadingScroller/*`                                                                 | `FadingScroller`, `ScrollerArea`, `ScrollerText` (native only)                                                                                                                                                                                                                                                                     | T-027    | T-032 (`cooking/CookingSessionScreen`, `cooking/page/NowStepLine`), T-034 (`cooking/timerSection/TimerTray`)                 |
| `core/timer.ts`                                                                       | the `silence` command, the `HeldTimer` list in `undo`                                                                                                                                                                                                                                                                              | T-028    | `silence`: T-036 (`cooking/timerSection/useTimerSection.ts`). The list: T-034                                                |
| `core/timer.ts`                                                                       | `timeLeftFraction`                                                                                                                                                                                                                                                                                                                 | T-029    | T-034 (`cooking/timerSection/sectionView.ts`), or by the Home cards of the cooking session, if they merge first              |
| `cooking/timerSection/*.ts`                                                           | `sectionView`, `trayRows`, `doneRow`, `finishQuestionOf`, `startOffer`, `barFit`, `openLayout`, `footHeightOf`, `timeText`, `timerSectionMessages`                                                                                                                                                                                 | T-029    | T-034 (`cooking/timerSection/useTimerSection.ts`, `cooking/CookingSessionScreen`)                                            |
| `cooking/page/*`                                                                      | `pageView`, `CookingPage`, `CookingHeading`, `CookingReading`, `CookingAside`, `NowStep`, `ComingSteps`, `PreviousStep`, `StepRule`, `ServingsNote`, `CookingDock`, `CookingDockActions`, `CookingEnd`, `pageMessages`, `NowStepLine`, `headingFit`, `pageLayout`                                                                  | T-030    | T-032 (`cooking/CookingSessionScreen`)                                                                                       |
| `cooking/timerSection/*.tsx`, `useTimerSection.ts`, `useTrayPull.ts`, `hintRecord.ts` | `timerSectionElement`, `startOfferElement`, `useTimerSection`, `useTrayPull`, `TimerBar`, `TimerLine`, `DoneBar`, `TimerTray`, `TrayRowFrame`, `RunningTrayRow`, `PausedTrayRow`, `CancelledTrayRow`, `DoneTrayRow`, `StartButton`, `StartedLine`, `FinishChoice`, `FirstTimerHint`, `COOKING_HINT_KEY`, `createCookingHintRecord` | T-033    | T-034 (`cooking/CookingSessionScreen`). `TimerLine`: or by the Home cards of the cooking session, if they merge first        |
| `cooking/timerSection/ringing/*`                                                      | `DoneStepWords`, `useRinging`                                                                                                                                                                                                                                                                                                      | T-035    | T-036 (`cooking/timerSection/timerSectionElement.tsx`, `cooking/timerSection/useTimerSection.ts`)                            |

- [ ] **T-025** [P1] [US-004] The message on leaving says that the timer rings only in cooking mode — `cooking/messages.ts`, `cooking/timer/exitMessage.ts`
    - **Depends on**: none
    - **Implements**: FR-034
- [ ] **T-026** [P1] [US-001] Type roles, colours, `gapFor`, label widths and `CookingRoom` — `ui/tokens`, `ui/lineFit`, `cooking/room`
    - **Depends on**: none
    - **Implements**: FR-032
- [ ] **T-027** [P1] [US-001] `FadingScroller`: a fade while more content is there, and no line that shows less than half — `ui/fadingScroller`
    - **Depends on**: none
    - **Implements**: FR-032
- [ ] **T-028** [P1] [US-003] Timer engine: a list of Undos, one for each cancelled timer, and `silence`. The limit of one timer stays, so the live screen does not change — `core/timer.ts`, `cooking/timer/timerStore.ts`, `packages/apps/commise/features/recipes/src/session/kept`
    - **Depends on**: none
    - **Implements**: FR-034
- [ ] **T-029** [P1] [US-003] Timer words and rules as pure functions — `cooking/timerSection`, `core/timer.ts`, `cooking/alarm`
    - **Depends on**: T-026, T-028
    - **Implements**: FR-034
- [ ] **T-030** [P1] [US-001] The parts of the page — `cooking/page`
    - **Depends on**: T-026, T-027
    - **Implements**: FR-032, FR-033
- [ ] **T-031** [P1] [US-001] Layout test helpers with real fonts, the large browser font helper, and a timed first step in the cooking seed recipe — `ui/testing`, `packages/tools/e2e-seed`
    - **Depends on**: none
    - **Implements**: all of the above, as tests
- [ ] **T-032** [P1] [US-001] The page goes live and replaces the old step screen — `cooking/CookingSessionScreen`
    - **Depends on**: T-025, T-030, T-031, KEPT-SCREEN
    - **Implements**: FR-032, FR-033
- [ ] **T-033** [P1] [US-003] The parts of the timer section, the open section and Start — `cooking/timerSection`
    - **Depends on**: T-026, T-027, T-029
    - **Implements**: FR-034
- [ ] **T-034** [P1] [US-003] The timer section goes live and replaces the timer rows and the timer offer. `TIMER_LIMIT` rises from 1 to 10 — `cooking/CookingSessionScreen`, `core/timer.ts`
    - **Depends on**: T-032, T-033
    - **Implements**: FR-034
- [ ] **T-035** [P1] [US-004] The parts of a ringing timer — `cooking/timerSection/ringing`
    - **Depends on**: T-029
    - **Implements**: FR-034
- [ ] **T-036** [P1] [US-004] A timer rings in the section, and the full-screen alarm goes away. The link to the step in a done row uses a jump to a step (`goToStep`), which this task or T-037 adds, whichever merges first — `cooking/alarm`, `cooking/CookingSessionScreen`, `cooking/useCookingSession.ts`
    - **Depends on**: T-034, T-035, KEPT-SCREEN
    - **Implements**: FR-034
- [ ] **T-037** [P1] [US-002] All steps and Ingredients open in place — `cooking/lists`, `cooking/ingredients`
    - **Depends on**: T-029, T-032, KEPT-SCREEN, KEPT-MARKS
    - **Implements**: FR-033, FR-032a, FR-034a
- [ ] **T-038** [P1] [US-007] The question after 4 hours and the note about an edited recipe — `cooking/comingBack`
    - **Depends on**: T-036, KEPT-TABS
    - **Implements**: FR-039
- [ ] **T-039** [P1] [US-003] The name, the words and the link of a timer from another recipe — `cooking/timerSection`
    - **Depends on**: T-036, KEPT-SCREEN
    - **Implements**: FR-042
- [ ] **T-040** [P2] [US-001] Movement, only where the device allows it — `ui/motion`, `cooking/page`, `cooking/timerSection`
    - **Depends on**: T-036
    - **Implements**: FR-032
- [ ] **T-043** [P1] [US-001] The cooking page is written once: each platform nests the header, the body and the dock one time, and the step's lines, the servings note, the offer to start a timer and the end stand in one module for both platforms — `cooking/CookingSessionScreen`, `cooking/page`
    - **Depends on**: T-037, T-038, T-039, T-040
    - **Implements**: FR-032, FR-033, FR-034. Nothing changes for the cook.
    - **When**: before the last full run of the browser specs and phone flows of this feature. The feature is not done before this task merges.
    - **Deferral, 2027-01-01**: until this task merges, at the latest on 2027-01-10, `CookingSessionScreen.tsx` and `CookingSessionScreen.native.tsx` write these parts twice, because T-034 and T-036 to T-040 still change them.
- [ ] **T-041** [P1] [US-001] The closing browser specs and phone flows of the redesign — `packages/apps/commise/web/tests/e2e`, `packages/apps/commise/mobile/.maestro/cooking`
    - **Depends on**: T-037, T-038, T-039, T-040
    - **Implements**: all of the above, as tests

## The closing flows outside the redesign (added 2027-01-01)

T-041 covers the redesign of the cooking page only. The browser specs and phone flows that the other work of this feature defers are in
T-042. A pull request that defers one names T-042 in its text.

- [ ] **T-042** [P1] [US-001, US-003, US-004, US-007, US-008] The closing browser specs and phone flows of the work outside the redesign — `packages/apps/commise/web/tests/e2e`, `packages/apps/commise/mobile/.maestro`
    - **Depends on**: the work in the first column
    - **Implements**: the testing policy (web and mobile happy path) for that work, `docs/CODING_STANDARDS.md` §7.1b
    - **When**: at the latest in the closing pull request of this feature. The feature is not done before that pull request merges and the
      flows pass.
    - **Acceptance**: each row below exists and passes. "Both phones" means Android and iPhone.

        | Work                                                                                                                                | Browser spec                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Phone flow                                                                                                                                                                                                                                                                                                                                                                                        |
        | ----------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
        | Messages at the bottom of a phone screen: #823, and the two pull requests after it that take in the other pages and the focus moves | None, #759 has them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Both phones, in the first of those two pull requests (the lists), and run before it merges. (a) In the recipe editor a message shows and the keyboard is open: a field low on the page stands above the message. (b) A long list is scrolled to its end while a message shows: the last control is pressed and answers. Each with a picture, because "visible" alone does not prove "not covered" |
        | The timer section at the bottom of the phone's pages outside cooking mode                                                           | Its own pull requests bring them                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Both phones, one flow, already in the pull request that brings the section to every other page: the section stands on the real keyboard in the editor, and a sheet with a field stands on the section                                                                                                                                                                                             |
        | "Before you start", the page before the first step                                                                                  | `beforeYouStart.spec.ts`, two tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `cooking/beforeYouStart.yaml`, both phones                                                                                                                                                                                                                                                                                                                                                        |
        | An open cooking session of a recipe that was deleted, or that has no steps any more                                                 | One test: Home, "Continue", the page says so, the cook ends the session                                                                                                                                                                                                                                                                                                                                                                                                                                                                | None. The resume flow (#859) shows the way from Home into cooking mode, and a component test on the phone version shows what the page says                                                                                                                                                                                                                                                        |
        | What cooking mode says about timer alerts, and the Android row "Alarms & reminders" in Profile                                      | None, phones only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Both phones: the cook refuses alerts and starts a timer, and the page says that no alert comes. Android also: the row opens the phone's own page                                                                                                                                                                                                                                                  |
        | Cooking without a network                                                                                                           | One test: start, lose the network, go on to Done                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | None. A component test on each platform shows it: the network goes away between two steps. That test does not exist yet. It is written with or before the browser test, and this task does not defer it                                                                                                                                                                                           |
        | Leaving cooking mode while a timer runs                                                                                             | One test: Exit with a running timer, and the recipe page shows the message                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Android only, one step in `cooking/cookingSystemBack`: Back with a running timer, and the recipe page shows the message. The same run takes one picture of the message at the largest text. The words are the ones in force on that day, because the pull request that brings the timers to every page changes them                                                                               |
        | Ticked ingredients after sign-out                                                                                                   | `sessionHandoff.spec.ts`: a cook ticks a line and signs out, and no key that starts with `cook.v2.` is left in `localStorage`                                                                                                                                                                                                                                                                                                                                                                                                          | None                                                                                                                                                                                                                                                                                                                                                                                              |
        | The height of buttons                                                                                                               | One test, on a page outside cooking mode: a button is no taller, and its label is no larger, in a window 390 wide than in one 1280 wide                                                                                                                                                                                                                                                                                                                                                                                                | None                                                                                                                                                                                                                                                                                                                                                                                              |
        | Two open tabs on one recipe                                                                                                         | None. In a real browser the second tab is up to date before the cook can tick, so a browser spec passes even with the fault. An integration test proves it, and one part of that is missing: in `keptSessionStore.integration.test.ts`, the row in which tab 1 writes step 6 also asks for the copy that tab 2 holds after its tick. That copy has step 6 and the tick, without a new read. This task does not defer it: it comes at the latest with the next pull request after #828 that changes `features/recipes/src/session/kept` | None, a phone has one window                                                                                                                                                                                                                                                                                                                                                                      |

    - A flow listed here is not a reason to skip a unit, component or integration test.
    - A phone run that a plan asks for before its merge (#859, #869, "Add a timer", the lists with their bottom message) is not deferred by this task.

---

## Constraints Checklist

- [x] All tasks are `- [ ]`
- [x] All paths under `packages/`
- [x] No phantom T-NNN referenced without definition
- [x] Every task traces to a US and to spec.md FRs
- [x] Dependency graph contains only tasks written above
- [x] Acceptance criteria reference spec.md acceptance scenarios and NFRs
- [x] **Feature UI lives in `packages/apps/commise/features/cooking`, not in the `@commise/ui` design system** (re-checked 2026-08-05)
- [x] **No task defines a recipe-shaped type locally** — `RecipeStep` is imported from `@kitchensink/recipe-core` (GR-007)
- [x] **No task adds an API endpoint** — Cooking Mode reads the existing recipe detail payload
- [x] **Platform variants use `.native.ts(x)`** — no `-rn` / `-native` / `.mobile.*` filenames
- [x] **Every required test tier is present**: unit (T-017), component (T-018), Playwright web (T-019), Maestro mobile (T-020), integration (T-021)
