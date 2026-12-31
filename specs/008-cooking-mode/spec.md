# Feature Specification: Cooking Mode

**Feature Branch**: `008-cooking-mode`
**Created**: 2026-04-14
**Status**: Draft
**Input**: Split from `001-commise-recipe-app` — step-by-step hands-free cooking interface with timers and screen wake lock.

## Dependencies

| Spec                                                        | Relationship                                                                                                                                                         |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [001-commise-recipe-app](../001-commise-recipe-app/spec.md) | **Required** — cooking mode renders Recipe instructions from 001                                                                                                     |
| [001-FR-003b](../001-commise-recipe-app/spec.md)            | **Required** — cooking mode cannot start on a draft, or on a recipe in review ([020](../020-content-source-check/spec.md) FR-014a). Opening a draft opens the editor |
| [002-user-auth](../002-user-auth/spec.md)                   | **Required** — all features require authentication                                                                                                                   |
| [010-subscriptions](../010-subscriptions/spec.md)           | **Referenced, added 2026-10-28.** The rating prompt (FR-036) never shares a session with a paywall or another prompt there                                           |

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Cooking Mode (Priority: P2)

A user selects a recipe and enters "Cooking Mode," which presents a step-by-step, hands-free-friendly interface optimized for use while actively cooking. The current step leads the screen in calm, readable text sized for a cook at arm's length, and the coming steps stand below it, or beside it on a phone held sideways, in small text (FR-032). The user advances through steps with simple gestures, taps, or voice commands. Timers are integrated for steps that require waiting.

**Why this priority**: Cooking mode is a high-engagement feature that makes the app genuinely useful in the kitchen, differentiating it from static recipe viewers.

**Independent Test**: Can be tested by entering cooking mode for a recipe with 8+ steps and timers, advancing through all steps, and verifying timers work correctly.

**Acceptance Scenarios**:

1. **Given** a user selects a recipe, **When** they enter Cooking Mode for a new session, **Then** the first instruction step is displayed in the type sizes FR-032 sets, readable at arm's length.
2. **Given** a user is in Cooking Mode, **When** they advance to the next step, **Then** the display transitions smoothly to show the next instruction.
3. **Given** a step includes a time duration (e.g., "bake for 25 minutes"), **When** the user starts the timer, **Then** a countdown is displayed and an alert sounds when complete.
4. **Given** a user is in Cooking Mode, **When** they want to go back to review a previous step, **Then** they can navigate backward without losing their place.
5. **Given** a user is cooking, **When** the device screen would normally turn off, **Then** Cooking Mode keeps the screen active.
6. **Given** a cook is on any step, **When** they open the ingredient list and check off an ingredient, **Then** it reads as checked, it is still checked after moving to another step and back, and it is checked on the recipe page (FR-032a).
7. **Given** a recipe for 4 with "3 tbsp butter" and a "1 h 30" roast, **When** the cook sets the servings to 8, **Then** the ingredient list shows "6 tbsp butter", the roast timer offer is still 1 h 30, the step tells the cook that its amounts are for 4 servings and points to the ingredient list, and the stored recipe still says 4 servings (FR-034a).

---

### Edge Cases

- What happens during Cooking Mode if the device loses internet connectivity?

    Once the recipe has loaded, nothing in Cooking Mode needs the network: steps, ticks, servings and timers keep working. The app shows only the "You're offline" title above the cooking top bar, with no count and no message when the connection returns. Leaving Cooking Mode is never blocked while offline (owner ruling, 2026-11-15); on web, until offline mode (feature 019) ships, leaving offline may show the browser's own offline page, and the cooking session stays on the device.

## Requirements _(mandatory)_

### Functional Requirements

**Cooking Mode**

- **FR-032** _(changed 2026-12-31, owner approval of the cooking redesign, 2026-12-29)_: System MUST provide a Cooking Mode in which the current step leads the screen, in calm, readable formatting for a cook at arm's length: the line the cook is on at most the 28-point title size, and everything else on the app's normal type scale. The coming steps MUST stand below the current step, or beside it on a phone held sideways, in small text, so that the cook sees what comes next. The last step says that it is the last. A cook who needs larger text gets it from the device's text-size setting, up to twice the normal size, and at every size no control is covered and no text is cut. A step that does not fit scrolls.
- **FR-032a** _(re-added 2026-11-13)_: Within Cooking Mode the cook MUST be able to open and dismiss the ingredient list without leaving the current step, and check off each ingredient. A check is the same check the cook sees on the recipe page: one record per recipe, for that cook on that device, not shared across devices. It MUST survive step navigation, and leaving and resuming the cooking session. It ends when that cooking session ends (finish, ending the session, or the end set by FR-040), when the cook clears it, or when the cook signs out on that device. A check MUST NOT change the stored recipe.
- **FR-033**: System MUST allow users to navigate forward and backward through recipe steps in Cooking Mode.
    - _Added 2026-12-31:_ while a step shows, the cook MUST always see which step they are on and how many there are, and MUST be able to open a list of all steps and go to any of them. The list shows which steps are finished and which steps own a running timer. Every step opens at its first line.
- **FR-033a** _(added 2026-11-13)_: A step whose text is empty or only whitespace (as `String.prototype.trim` defines whitespace) is not a step for the cook. Cooking Mode skips it, and the place, the progress and the finish count only steps with text. A recipe with no step that has text cannot be cooked: it offers no Start cooking, and opening its cook link shows a notice that the recipe has no steps, with Edit recipe for its owner.
- **FR-034**: System MUST provide integrated countdown timers for recipe steps that include time durations.
    - _Added 2026-12-31, for the cooking redesign:_
        - The cook MUST be able to run several timers at once, up to ten. A step that has a time offers its timer unless that step's own timer exists.
        - All timers stand in one **timer section** at the bottom of Cooking Mode. Closed, it shows the timer that rings next and how many there are. It opens in place and shows each timer with its name, its step, and its controls. It never covers the step's text or controls. It gives the step at least one whole line. Where that does not fit at large text, the step leaves the screen until the section closes.
        - The cook MUST be able to take back a cancelled timer in that timer's own row, until the section closes. It comes back with its first end time.
        - A timer that ends while Cooking Mode is on screen MUST NOT hide the step. The timer section changes to its ringing state, says in words which timer is done, and sounds until the cook acts. The first tap on it stops the sound and opens the section. The timer stays shown as done until the cook stops it or adds time.
        - When the recipe can be read, a done timer shows the words of the step it belongs to, so the cook can judge the food. It also shows a way to that step, or to that recipe's page when the recipe cannot be read.
        - Finishing the recipe while its timers are not stopped MUST ask whether to stop or keep them.
- **FR-034a** _(re-added 2026-11-13; worded for the owner's ruling of 2026-11-13 that steps show no amounts)_: Within Cooking Mode the cook MUST be able to change the servings, with the same choices as the recipe page's Servings control, and the ingredient list MUST show each amount exactly as the recipe page's ingredient list shows it for the same servings. A line with no amount ("salt to taste") stays as written. A recipe with no servings value cannot be scaled, and offers no servings control. Scaling MUST NOT change any timer or time in a step, and MUST NOT change the stored recipe. A step shows the recipe's own wording and numbers, and no amount from the ingredient list. While the servings differ from the recipe's own, Cooking Mode MUST tell the cook that the steps give amounts for the recipe's servings, with a control that opens the ingredient list.
    - _Note (2026-11-13):_ the owner accepted inline amounts in steps on 2026-10-23 (P1) and on 2026-11-13 ruled that this delivery ships without them, because matching ingredient names in step text showed wrong amounts (a test of that matching). Adding them later needs a stored step-to-ingredient link; nothing built here blocks it.
    - _Note (2026-12-31, owner ruling):_ when a step shows its ingredients from such a link, only links that the recipe's author made or confirmed count, and everyone who can cook the recipe sees them. This is not built yet.
- **FR-035**: System MUST keep the device screen active while Cooking Mode is engaged.

**Store rating prompt** _(added 2026-10-28, from the retention brainstorm the owner adopted that day)_

- **FR-036**: After a cook **finishes** a recipe in Cooking Mode, the mobile app MAY ask for a store rating through
  the platform's own review API, under these rules.
    - **Finishes** means the cook reached the last step and chose the finish control. Leaving early, or closing the
      app, is not a finish.
    - The ask uses only the native API: StoreKit's review request on iOS and the Play In-App Review API on Android.
      Apple's App Review Guideline 5.6.1 says "Use the provided API to prompt users to review your app" and that
      Apple will "disallow custom review prompts". iOS shows the prompt "a maximum of three times within a 365-day
      period" ([Apple](https://developer.apple.com/documentation/storekit/requestreviewaction)). Google's quota is
      time-bound and unpublished ([Android](https://developer.android.com/guide/playcore/in-app-review)).
    - **No sentiment gate.** There is no "Do you like Commise?" question, and no path that sends only happy cooks to the
      store. Google says apps "shouldn't ask the user any questions before or while presenting the rating button or
      card". The FTC's fake reviews rule bans incentives tied to a review's sentiment
      ([FTC](https://www.ftc.gov/news-events/news/press-releases/2024/08/federal-trade-commission-announces-final-rule-banning-fake-reviews-testimonials)).
    - **No button triggers it**, since Google says "you should not have a call-to-action option (such as a button) to
      trigger the API". A plain "Rate Commise" link in settings may open the store page instead.
    - **No reward** of any kind for a rating (`023-FR-034`).
    - **Our own limits, inside the platform's:** only after the cook's second finished recipe, never in the account's
      first 7 days, at most once in 120 days, and never in the same session as a paywall, an offer or the push
      permission ask (010, `014-FR-050`). The OS may still show nothing, and the app MUST NOT tell the cook it asked.
    - **Web: dropped**, with the reason: the web has no store and no native review API. This is a stated disposition
      under CODING_STANDARDS §14.
    - _Why_: Apple's summary rating "is displayed on your product page and in search results", and Apple advises asking
      after the user has "completed an action, level, or task"
      ([Apple](https://developer.apple.com/app-store/ratings-and-reviews/), via the 2026-10-28 brainstorm).
      **Plan target**: a store rating of 4.5 or more on both stores by month 3. If the rating falls after a change to
      the moment, the moment moves.
    - The moment and the settings link go through `staff-ux-engineer` DESIGN and SPECIFY at plan time.

**Cooking sessions, Resume and timer alerts** _(added 2026-10-29, owner ruling, rows T1 to T4 and S1 in
`docs/design/uiRefreshWorkshop5/ownerFeedback.md`)_

A cooking session is the open state of one cook: the recipe, the current step and any running timers.

- **FR-037**: A cook MAY have one open cooking session per recipe, and several at once (a roast and a side). Home
  shows a card for each open session.
- **FR-038**: While a cooking session is open, the recipe page says "Continue cooking" in place of "Start cooking". The
  button returns to the current step and its running timer.
- **FR-039**: Resume asks "Carry on from earlier?" first when the session has been idle for 4 hours or more. A session
  idle for less reopens straight at the current step.
    - _Added 2026-12-31:_ under 4 hours no message greets the cook, because the step itself shows where they are. The
      question after 4 hours says where the cook left, when, and which timer ended, and has two answers: carry on at that
      step, or end the session.
    - A timer that ended while the app was closed shows as done, with how long ago, and makes no sound on return.
    - When an edit changed or moved the step the cook is on, a step they finished or a line they ticked, a note says that
      the recipe was edited. It shows on the step where the cook comes back, until they go to another step. An edit
      elsewhere in the recipe shows no note, because the session does not store it.
- **FR-040**: A session nobody touches ends by itself after 24 hours.
- **FR-041**: A timer that ends while the app is closed MUST alert the cook with a phone notification, always. The
  cook can turn timer alerts off in settings. The note of 2026-12-31 below says what holds for now for "always" and for
  the switch.
    - _Amended 2026-10-29 (owner ruling, row T17):_ the alert is a **local alert scheduled on the phone**.
      _(Widened 2026-11-13: the local alert is a notification, or a system alarm such as iOS AlarmKit.)_
      The phone schedules it when
      the timer starts. There is no server push, and it does not go through the notification service
      ([014](../014-notification-service/spec.md)). This is the one allowed exception to mobile push being out of
      scope there. The earlier wording, that 008 publishes the timer event and 014 delivers it, no longer applies.
    - _Added 2026-12-31 (owner ruling):_ for now the alert is an ordinary phone notification. It can make no sound on a
      muted phone, and on Android it can come late. The app says both. This is less than "always". The switch is the
      phone's own, and Profile opens it. A system alarm can come later.
- **FR-042** _(added 2026-10-29, owner ruling, row T22)_: With several sessions open, the timer section
  (FR-034) also shows the running timers of the other recipes. Each one is labelled with that recipe's name, and a tap on
  that name opens that recipe _(changed 2026-12-31: the first tap on the closed section opens the section)_.
    - When another recipe's timer rings, the timer section names the recipe, so the cook knows which dish it is for.
    - _Added 2026-12-31:_ when the other recipe cannot be read (offline, or it is gone), its timer shows its own name and
      "Another recipe", and no words of the step.
    - _Added 2026-12-31 (owner ruling):_ when timers show outside Cooking Mode, the timer section there is lower than in
      Cooking Mode, closed and open, running and done. From a timer there, the cook MUST be able to go back into Cooking
      Mode, at that timer's recipe and step. When that recipe cannot be read, it opens the recipe's page, which says so.

### Non-Functional Requirements _(constitution-derived)_

- **NFR-001**: All TypeScript MUST compile with `strict: true`; no `any` used outside explicitly marked test doubles. (Constitution Principle I)
- **NFR-002**: All exported functions and interfaces MUST carry JSDoc documentation. (Principle II)
- **NFR-003**: Any UI component MUST expose an accessible name queryable via `getByRole`/`getByLabel` in Playwright tests. (Principles IV & VII)
- **NFR-004**: Color MUST NOT be the sole conveyor of state; icon or text label pairing required. (Principle VII)

### Key Entities

None specific — Cooking Mode consumes the Recipe entity defined in [001-commise-recipe-app](../001-commise-recipe-app/spec.md).

## API Contract & Input Validation (GR-015 / GR-016)

**Normative sources**: [`docs/CODING_STANDARDS.md` §15 / §15.4 / §15.5](../../docs/CODING_STANDARDS.md) ·
[`GR-015`](../governance-rules.md#gr-015-api-contract-ownership) ·
[`GR-016`](../governance-rules.md#gr-016-input-validation-at-every-boundary) ·
[`GR-017`](../governance-rules.md#gr-017-contract--validation-conformance-for-every-new-service-client-and-app).
Full bindings: [`plan.md` §3.0](./plan.md#30-contract-ownership-and-drift-gr-015) and
[`plan.md` §3.0a](./plan.md#30a-input-validation-gr-016). **This section applies existing portfolio rules and
mints NO new FR** (GR-003).

⚠️ **008 OWNS NO SERVICE**, so this section is the **client half almost in full.** 008 owns
`packages/shared/cooking` (the shared core logic its plan §1 names) plus the
cooking-mode UI components on both platforms, and it **CONSUMES** 001's recipe service via
`@kitchensink/recipe-service-client` → `@kitchensink/schema-recipe`. There is no 008 schema package and there must
not be one: a schema package is per **SERVICE**.

- **No recipe wire shape is declared anywhere in 008** — including **type-only** declarations, and including
  `packages/shared/cooking`, `@commise/web` and `@commise/mobile` (GR-015 §15-b.4 binds shared and app packages
  identically to `packages/clients/*`). Both the **type and the runtime zod** come from `@kitchensink/schema-recipe`,
  whose `openapi.yaml` is **DERIVED output** for `oasdiff`/docs and is **never a codegen input**.
- ⛔ **`packages/shared/cooking` is the HIGHEST-RISK re-declaration site in this feature.** A hand-written "cooking
  step" interface there would be a second representation of 001's step contract, imported by **both** platforms, and
  it would drift silently while `typecheck` reported agreement between two things that were never compared. The
  cooking-mode step model is a **DERIVATION** via `Pick` / `Omit` / `Partial` (cooking mode needs the step text,
  duration and ordering — not the whole recipe). Reference:
  `packages/apps/commise/features/recipes/src/filters/model.ts`.
- **Responses are validated ON RECEIPT** with that zod (GR-016 §16-c.3) — a released mobile binary talking to a
  newer recipe service is exactly where a shape assumption fails silently. ⛔ Server-side **response** validation is
  **DEFERRED by owner decision** (GR-016 §16-g) and **MUST NOT be "completed"**; the two are different obligations.
- **⛔ The storage floor reaches 008 through `timerSeconds`** — an `int4`-backed field (ceiling **2,147,483,647**)
  that was measured with **no upper bound**, one of the recipe service's five live defects of this class. Wherever a
  timer value crosses the wire it is bounded at least as tightly as the column, and **in practice far tighter,
  because a cooking timer has a sane maximum no storage constraint will ever tell us** — a floor is not a target.
  **Asserted, never derived**: no zod from the storage schema, no storage type in a wire schema.
- **If 008 ever adds a server surface** (a persisted cooking session, step sync), the service half applies in full
  at once: zod authored in the owning service beside its controller, **one** mechanism (`createZodDto` +
  **`nestjs-zod`'s** `ZodValidationPipe` — under Nest's **own** pipe a `createZodDto` DTO validates **nothing while
  looking correctly wired**), **`z.strictObject()` on every mutating body** (GR-017 §17-c), the schema package,
  and the `CONTRACT_HASH` boot assertion. **Client work is its own deliverable with its own tasks**
  (GR-017 §17-e.12); "the shared package will add the type" is a contract fork, not a task.
- **Non-HTTP ingress**: 008 has **none today**. Local session state — timer state, wake-lock state, step position
  held on-device — is genuinely client-side and is not a wire boundary.
- 🟠 **OPEN (carried forward, NOT resolved here) — is `CookingSessionEvent` a wire contract, and if so whose?**
  Two things are undetermined: **(a)** which service would own a cooking-session/WebSocket surface, and **(b)**
  whether GR-015's HTTP-shaped rule extends to a **WebSocket event envelope** at all — GR-016 §16-b enumerates
  **queue, event and webhook** ingress and is **silent on a WebSocket envelope**, and that gap is genuine, not an
  oversight in this spec. **Questions for the owner.** Until answered, `CookingSessionEvent` stays illustrative and
  **MUST NOT** be copied into a shared package as an authored type. What is already settled either way: whatever
  receives such an envelope parses it **before** dispatching on its `type`.
- ⚠️ **Third-party APIs (GR-015 §15-d) — forward-looking.** 008 consumes none today. If a voice or
  speech-recognition provider is added for hands-free navigation, that client is the **OPPOSITE** case: it
  **validates the raw upstream shape at the boundary with its own zod**, **MAY declare its own types**, and gets
  **NO** OpenAPI document. `packages/clients/usda` is the reference and must never be "converged".

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-007**: Cooking Mode steps are readable at arm's length on standard mobile devices, within the type sizes FR-032 sets. _(Amended 2026-11-13: the earlier "readable from 3 feet" target needed sizes the owner ruled out on 2026-10-25.)_

## Assumptions

- Users have internet connectivity for core features; Cooking Mode should function with limited connectivity once the recipe is loaded.
