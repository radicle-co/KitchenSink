// @vitest-environment node
/**
 * THE PATTERN REGISTER — the gate that makes CLAUDE.md's design-pattern rule checkable, and the durable
 * record of every ref site in the component tree.
 *
 * ## The finding this was written for
 *
 * `packages/tools/docgen-components` measured the real tree and reported **`@pattern` tags: 0 of 224
 * components**. Read alone that says nobody in this repository names the patterns they build with. Measured
 * further, it says something narrower and more useful:
 *
 *  - `@pattern` appears in EIGHT files repo-wide, and all eight are inside the generator's own package — its
 *    fixtures, its classifier, its model, its tests. The tag has never been used in product code because
 *    nothing ever asked for it: CLAUDE.md says a unit's JSDoc "names the pattern", not that it carries a tag.
 *  - The convention the repository actually adopted is PROSE — `DESIGN PATTERN:` in **190 files**, plus
 *    `Pattern:` in another 23. About twenty component leaves carry a substantive one already
 *    (`Null Object for the loading phase`, `Decorator over RN's Modal`, `Adapter over
 *    @radix-ui/react-dropdown-menu`, `Template Method / Layout component`, `discriminated union +
 *    exhaustive switch (Visitor, satisfied by the language)`).
 *
 * So the rule was being followed in substance and in a form nothing could check — anywhere. `0 of 224`
 * measured adherence to a spelling the standard never specified, not adherence to the standard.
 *
 * ## Why the rule was AMENDED and not merely enforced
 *
 * Read literally — every component's JSDoc names its pattern — CLAUDE.md rule 2 collides head-on with
 * `docs/CODING_STANDARDS.md` §8's owner ruling of 2026-08-12: comments are "information-bearing, not
 * positional", a name that fully states its meaning "takes NO block", and near-duplicate comments are
 * forbidden. A pure presentational leaf whose docblock already says it is presentational, carrying
 * `@pattern Presentational Component`, is precisely that near-duplicate. Two standards in this repository
 * could not both be satisfied as written, and stamping 224 components would have satisfied the weaker one
 * while making the stronger one permanently worthless.
 *
 * The amendment narrows the rule to where a pattern name carries information, names the machine-readable
 * form, and forbids the stamp in the rule's own text. `CLAUDE.md` rule 2 and `docs/CODING_STANDARDS.md`
 * §11.2 carry the wording; {@link owesPatternEntry} carries the scope predicate; the assertion below that no
 * entry may merely restate the layer is the clause that keeps the register worth reading.
 *
 * ## What this gate asserts, and what each assertion is FOR
 *
 *  1. Every in-scope component names a pattern (41 of 224 today, plus the five ref-using modules of (10) —
 *     the enforced set ROSE when the ref rule stopped stopping at the component boundary). Enforced at 100% —
 *     there is no backlog and no exemption list, because the scope was narrowed until there did not need to
 *     be one. A gate with a 180-entry exemption ledger would have made `why` a formality.
 *  2. No named pattern is a bare restatement of the layer. Without this, (1) is satisfiable by stamping and
 *     the register decays into noise that still reports green — the cargo-cult outcome, delivered by the
 *     gate meant to prevent it.
 *  3. Every component recorded in {@link DECLARED_ORCHESTRATION} still declares orchestration. The scope
 *     predicate's fourth clause is the only one read out of PROSE, so without this pin an author could
 *     delete a word from a docblock, leave the obligation set, and take the gate green by making the
 *     documentation worse.
 *  4. Component ids are path-bearing. This tree holds three components named `CheckIcon`, two of them in
 *     one group, so a `group/name` key would transfer one component's record to another.
 *  5. The ref sites in the tree are EXACTLY the ones triaged in {@link REF_SITES}, both directions. A new
 *     ref cannot land untriaged; a removed ref cannot leave a stale exemption behind. This is the
 *     `natEgressConsumers.test.ts` / `llmSpendGuards.test.ts` set-equality idiom.
 *  6. The number of sites carrying an UNSANCTIONED ref may only go down — counted over BOTH halves of the
 *     register, so a ref that moves from a component into a hook stays on the books.
 *  7. The ref-using modules that are NOT components are exactly {@link REF_MODULES}, each with its own
 *     verdict. (5) is scoped to COMPONENTS, so a ref moved into a hook leaves it altogether — a burn-down
 *     that is really a relocation.
 *  8. No ref-bearing file in the app tree escapes BOTH (5) and (7). Neither half can notice the other going
 *     blind; their union is checkable against a parse of the tree, and that parse is the only reading here
 *     that does not come from the catalogue.
 *  9. The number of components stating no layer at all does not move without a line in the diff — in BOTH
 *     directions. A NEW component that says nothing never enters the predicate's fourth clause at all, so
 *     (3) cannot see it; this can. ⚠️ It is a CENSUS and 0 is not the goal — see {@link LAYER_UNSTATED_CENSUS}.
 * 10. Every ref-using MODULE names a pattern in its OWN docblock, at 100%. §11.2 clause 2 obliges a
 *     ref-using COMPONENT to make its pattern claim "where it can be reviewed"; a hook is not a component,
 *     so the obligation used to stop at the file boundary and the claim survived only as a `why` string in
 *     this file, which no reader of the hook ever sees.
 * 11. The local module-docblock reader agrees with the generator's, over all 292 catalogued leaves. Two
 *     readers of one hand-rolled dialect can drift, and a reader that got the `@module @scope/name` opener
 *     wrong would report "no pattern named" about a module that names one.
 * 12. No component states its layer ONLY inside a `@pattern` tag. That is the one part of (9)'s population a
 *     guard can name as a defect rather than a census row: the component has said which layer it is, in a
 *     place `classify.ts` does not read, so it sits outside clause 4 while its own documentation contradicts
 *     that.
 *
 * ⛔ WHAT A WORTHLESS VERSION OF THIS GATE WOULD STILL PASS ON — and therefore what the fakes and the
 * working-tree assertions below are aimed at. A "the tag count did not decrease" guard is green while every
 * tag says `Presentational Component`; while a new `useRef` lands in a component nobody triaged; while an
 * author deletes "orchestration" from a docblock to shed the obligation; while one `CheckIcon`'s record
 * covers another's; and while the catalogue failed to load and every assertion is vacuous. Each of those
 * five is asserted against explicitly, and each was run as a real mutation before this landed.
 *
 * ⚠️ WHAT IT CANNOT PROVE. That a claim is TRUE. `@pattern Adapter` on a component that stopped adapting
 * anything is a lie with a machine-readable veneer, and only review catches that.
 */
import { describe, expect, it } from 'vitest';

import {
    declaresOrchestration,
    isCatalogueUnreadableError,
    isLayerRestatement,
    layerNamedOnlyInAPatternTag,
    layerUnstated,
    modulePatternsIn,
    moduleRegisterFindings,
    normalizePattern,
    owesPatternEntry,
    stampIsChecked,
    readComponentCatalogue,
    readModuleSources,
    refUsingComponents,
    refUsingFiles,
    refUsingModulesOutsideComponents,
    registerFindings,
    type RegisteredComponent,
} from './patternRegister.js';

/**
 * How a component's ref use was judged against CLAUDE.md's "near-forbidden … permitted only to wrap a
 * genuinely external, non-declarative system with no alternative".
 */
type RefVerdict =
    /** Every ref in the unit wraps an external non-declarative system. The sanctioned exception. */
    | 'sanctioned'
    /**
     * Every ref is lifecycle bookkeeping ABOUT an external resource or side-channel — an Object-URL ledger,
     * an analytics session that must be settled exactly once, a generation token compared inside a callback
     * the caller fires at an arbitrary later time. None of them is read to decide what to render, and none
     * of them is literally the external system. Argued, not assumed.
     */
    | 'sanctioned-adjacent'
    /** At least one ref holds React state, derived data, or a render-affecting latch. Debt, ratcheted down. */
    | 'unsanctioned';

/** One triaged ref site. */
interface RefSite {
    readonly verdict: RefVerdict;
    /** Substantive reason — what the ref holds, and for `unsanctioned`, the correct shape. */
    readonly why: string;
}

/**
 * EVERY component in the tree that reaches for a ref API, triaged one site at a time (2026-09-02).
 *
 * The catalogue attributes a file-scoped hook to every component declared in that file, which is why
 * `HomeNudgeContext` appears beside `SubscriptionNudge` — they share `SubscriptionNudge.tsx`. Entries are
 * per COMPONENT because that is the unit the catalogue names; the reasons below are per ref.
 *
 * ⛔ An entry is a JUDGEMENT, not a silencer. `unsanctioned` records a real violation with its correct
 * shape and is counted by {@link UNSANCTIONED_CEILING}; it does not excuse it. Do not change a verdict to
 * `sanctioned` to make the ceiling assertion pass — lower the ceiling by fixing the ref.
 */
const REF_SITES: Readonly<Record<string, RefSite>> = {
    'designSystem/actionMenu/ActionMenu': {
        verdict: 'sanctioned',
        why: 'One node handle, the trigger, for `.focus()` on a host focus request and before a held item runs, so a dialog that item opens records the trigger as its return target. `.focus()` has no declarative form, and Radix owns every other focus move.',
    },
    'designSystem/sheet/BottomSheetPanel': {
        verdict: 'sanctioned',
        why: "One node handle, the panel's scroller, for `scrollTo`: a sheet that was set aside under a question (the discard dialog) puts the cook's scroll position back when it returns. Scrolling to an offset has no declarative form. The handle is used once, from the mount effect, and never written during render.",
    },
    'designSystem/scrollHost/ScrollHost': {
        verdict: 'sanctioned-adjacent',
        why: "Two latches. `lastScroller` is an identity latch, written ONLY in the `bind.ref` callback and never during render: it tells a different scroller replacing the old one (the list remounted under a new key) from the same one re-attaching, and only the first resets the offset and the scroll state. `last` is a previous-value latch (the last y and the scroll spy's last section), read and advanced ONLY inside the scroll handler — never during render — so a discarded render cannot consume or advance it; it is what tells the scroll direction (an `IntersectionObserver` cannot, and there is no declarative scroll-direction API) and what lets the handler raise a section change as an event, once per change. The scroller's own imperative handle is NOT a ref: it arrives through a callback ref into STATE (`bind.ref`), the shape the web app shell's tab bar uses. The module is the screen's one `ScrollHost` (blueprint A7), and its docblock names the pattern.",
    },
    'designSystem/button/Button': {
        verdict: 'sanctioned',
        why: 'One node handle, the button, for a host focus request: `.focus()` on web and the screen-reader cursor (`moveScreenReaderFocus`) on native, neither of which has a declarative form. The same level-triggered request Combobox and Popover take.',
    },
    'designSystem/choiceRow/ChoiceRow': {
        verdict: 'sanctioned',
        why: "One node handle, the row, for a host focus request (focus lands on a line's first option when search cannot run offline): `.focus()` on web and the screen-reader cursor (`moveScreenReaderFocus`) on native, neither of which has a declarative form. The same level-triggered request Button takes.",
    },
    'designSystem/combobox/Combobox': {
        verdict: 'sanctioned',
        why: "One node handle, the field, for `.focus()` and the caret (`setSelectionRange` on web, `setSelection` on native) when a host requests focus. Neither has a declarative form, and the web leaf holds the input node in state through a callback ref (as floating-ui holds its reference node) rather than holding a ref object. On native the same node also leaves the leaf through `FieldRevealContext` (`@commise/ui/field-reveal`), typed as `Pick<HostInstance, 'measureLayout'>`, so the host can measure it for the reveal. The same node is the screen-reader cursor's target when the screen names the field (`moveScreenReaderFocus`).",
    },
    'designSystem/createFab/CreateFab': {
        verdict: 'sanctioned',
        why: 'One node handle, the button, for a host focus request: a sheet it opened gives focus back to it when it closes. `.focus()` on web and `View.focus()` on native have no declarative form. The same level-triggered request, acknowledged once taken, that Input, Button and Combobox take.',
    },
    'designSystem/iconButton/IconButton': {
        verdict: 'sanctioned',
        why: "One node handle, the button, for a host focus request (the timer row keeps focus on the same control when Pause becomes Resume or Stop): `.focus()` on web and the screen-reader cursor (`moveScreenReaderFocus`) on native, neither of which has a declarative form. The same level-triggered request, acknowledged once taken, that Button takes. On native the node is also the host's own `ref`, composed with `useComposedRefs`.",
    },
    'designSystem/input/Input': {
        verdict: 'sanctioned',
        why: "One node handle, the field, for a host focus request (a field the host has just shown, such as an ingredient group's name): `.focus()` on web and `TextInput.focus()` on native, neither of which has a declarative form. The same level-triggered request, acknowledged once taken, that Button and Combobox take. On native the same node is also the one the field reveal host measures to hold the field in view, and the one the screen-reader cursor moves to when the screen names the field.",
    },
    'designSystem/input/TextArea': {
        verdict: 'sanctioned',
        why: 'One node handle, the field, for a host focus request (the step the editor has just added): `.focus()` on web and `TextInput.focus()` on native, neither of which has a declarative form. The same level-triggered request, acknowledged once taken, that Input, Button and Combobox take. On native the same node is also the one the field reveal host measures to hold the field in view, and the one the screen-reader cursor moves to when the screen names the field.',
    },
    'featuresCooking/CookingLineRow': {
        verdict: 'sanctioned',
        why: "One node handle, the row's press control, for a host focus request: after a line is ticked the next unticked line takes the screen-reader cursor (designer D13). `moveScreenReaderFocus` has no declarative form; the request is the house level (`useFocusRequest`) the screen's focus recovery lowers on acknowledgement, the same one Button takes. Web needs no handle, because its recovery finds the row by id.",
    },
    'featuresRecipes/form/IngredientRow': {
        verdict: 'sanctioned',
        why: "One node handle, the read row's open control (\"Edit {amount} {food}\"), for a host focus request: after a Remove the next row's open control takes focus, and after Done or a cancelled food search the row's own does (build spec §7.5.1, §7.5.2). `.focus()` on web and `moveScreenReaderFocus` on native have no declarative form; the request is a level the row view clears on acknowledgement. On native the same row also holds its node for `measureLayout`, which the field reveal host uses to put the row's top at the top of the visible area when a deep link names it (`useFieldStartReveal`).",
    },
    'featuresRecipes/form/IngredientLineEditor': {
        verdict: 'sanctioned',
        why: "One node handle, the review notice that heads the row editor, for a host focus request: an arrival at a line under review lands on the notice, so a screen reader reads what is wrong first and no text field takes the keyboard. `.focus({ preventScroll: true })` has no declarative form, the page's own jump has already placed the row, and the request is the house level (`useFocusRequest`) the row view clears on acknowledgement.",
    },
    'designSystem/keyboardAvoider/KeyboardLift': {
        verdict: 'sanctioned',
        why: "One node handle, the lift's box, for `measureInWindow`: where the box's bottom edge is in the window, to be set against the keyboard's top on the screen. A measurement of a host node's place has no declarative form (`onLayout` reports a place relative to the parent, which is exactly the arithmetic that fell short on a device). The result goes to state and is read only to pad, never written during render.",
    },
    'designSystem/popover/Popover': {
        verdict: 'sanctioned',
        why: 'One node handle, the trigger, for `.focus()` when a host requests focus (a level-triggered request, acknowledged once taken). `.focus()` has no declarative form, and Radix owns every other focus move.',
    },
    'web/components/recipes/RecipePhotoUploaderContainer': {
        verdict: 'sanctioned-adjacent',
        why: 'Two file-input handles (one to reset `.value` — the only way to re-fire `change` for the same file — and one to open the picker programmatically) plus a fileId→Object-URL ledger revoked per item and on unmount. `createObjectURL`/`revokeObjectURL` is a two-call browser API whose lifetime React does not model, and the ledger never drives a render.',
    },
};

/**
 * How many triaged ref sites still carry an unsanctioned ref — across BOTH halves of the register,
 * {@link REF_SITES} and {@link REF_MODULES}.
 *
 * ⚠️ RATCHET. This may only ever go DOWN, and the assertion is EXACT rather than an upper bound: a ceiling
 * with slack is not a ratchet, and one integer is cheap enough to keep honest. Fixing a ref means editing
 * this number in the same commit, which is the point — the burn-down is visible in the diff.
 *
 * ⛔ IT COUNTS THE MODULE HALF TOO, as of 2026-09-03. While it counted only components, moving a ref into a
 * hook took it out of the ceiling — the relocation-as-burn-down {@link REF_MODULES} was created to make
 * visible, and which the ceiling itself was still blind to. The number stayed at 0 through that change only
 * because the one module found unsanctioned (`useRecipeEditor`'s render-body `submitDraftRef` write) was
 * FIXED in the same commit; had it not been, this would have gone UP, and the register's own note said so.
 *
 * ✅ BURNED DOWN 10 → 0 (2026-09-02). All nine unsanctioned refs behind the ten entries are gone:
 *
 *  - The six verbatim `wasOpenRef` copies became ONE hook, `useReturnFocusOnClose`
 *    (`@commise/ui/dialog-focus`), whose edge latch is `useState` adjusted during render. Twelve refs left
 *    the components. The DOM handle that stayed inside the hook became state on 2026-09-13, when
 *    `react-hooks/refs` flagged its render-time write, so the hook holds no ref.
 *  - The two `shown` nudge latches became a three-state `NudgePhase`, on both platforms.
 *  - SpeedDial's `openOnLast` folded into its open state as a `DialState` discriminated union.
 *
 * ⚠️ This register previously recorded that NO test could observe the discarded-render hazard and that the
 * fix would rest on reasoning alone. That was WRONG, and the correction is worth more than the claim:
 * `useReturnFocusOnClose.test.tsx`'s Suspense case does observe it — a render is discarded, focus moves, the
 * replay commits — and it was watched failing on the ref latch and passing on the state latch. What remains
 * unproven by test is the OTHER two fixes: `NudgePhase` and `DialState` have no reachable behavioural
 * difference and are pinned only by characterization suites that were green before AND after. Do not
 * describe those two as test-proven.
 */
const UNSANCTIONED_CEILING = 0;

/**
 * Ref-using modules under `packages/apps/commise/**` that are NOT components, and are therefore invisible to
 * {@link REF_SITES} — triaged one module at a time (2026-09-03).
 *
 * ⛔ THIS IS A BLIND SPOT, CLOSED BY TRIAGE RATHER THAN BY EXISTENCE. The catalogue discovers COMPONENTS; a
 * hook module declares none, so no amount of set-equality over {@link REF_SITES} can see a ref that lives in
 * one. FOUR such modules already existed when this list was written, and the `wasOpenRef` extraction ADDED a
 * fifth by moving a ref out of six components into a hook — exactly the move that would have laundered a
 * violation past the ratchet had nobody written it down. The four pre-existing ones were then recorded
 * UNADJUDICATED, which made the list an inventory rather than a judgement; each carries a verdict on the
 * same three-way scale {@link REF_SITES} uses, and {@link UNSANCTIONED_CEILING} counts BOTH halves.
 *
 * ⛔ AND A VERDICT HERE IS NOT THE WHOLE ADJUDICATION (2026-09-03). Those four verdicts still left the four
 * modules OUTSIDE the enforced `@pattern` set, because §11.2 clause 2 reads "component" — so the ref rule's
 * own justification lived only in the `why` strings below, in a guard file, which no reader of the hook ever
 * opens. Each of the four has now been judged against CLAUDE.md's three outcomes (wrap an external system
 * and name the pattern / delete the ref / fix the detector), and all four came out the FIRST way: they name
 * their pattern in their own docblock, and {@link moduleRegisterFindings} enforces that at 100%. The
 * enforced set ROSE by five as a result, which is the honest bookkeeping — the obligation follows the ref,
 * not the file's component-ness.
 *
 * ⚠️ ONE ref survived that pass on a NARROWER ground and is recorded rather than removed:
 * `useRecipePhotoUpload`'s `mountedRef`. It is not a ref-rule violation (it holds nothing render-affecting)
 * and it is dead machinery, so its removal is a KISS question whose behavioural difference NO test can
 * observe — the module's own unmount test freezes `result.current` at the last pre-unmount render and passes
 * either way. Deleting it here would have been an unproven behavioural change smuggled into a documentation
 * gate. It stays owed work, named, not silenced.
 *
 * ⚠️ Entries are per MODULE because that is the unit the working-tree scan names; the reasons below are per
 * ref. A module's verdict is the WORST of its refs — one unsanctioned ref makes the module unsanctioned,
 * exactly as one does for a component.
 */
const REF_MODULES: Readonly<Record<string, RefSite>> = {
    'packages/apps/commise/ui/src/screenReaderFocus/useScreenReaderFocusOnMount.native.ts': {
        verdict: 'sanctioned',
        why: "ONE `useRef` over a mounted native host node whose sole use is `AccessibilityInfo.sendAccessibilityEvent(node, 'focus')` — the imperative screen-reader API React Native requires, with no declarative form. It moves the READING cursor only (no keyboard), runs once per mount, and the node never leaves the module except through the ref the caller attaches.",
    },
    'packages/apps/commise/ui/src/backIntercept/useBackIntercept.native.ts': {
        verdict: 'sanctioned',
        why: "ONE `useRef`, `latest`, a latest-callback latch over the interceptor a component hands to the ancestor back-press registry. It holds nothing render-affecting and nothing derived: the registration identity must be STABLE (a link's position in the chain is its MOUNT order, and re-registering per render would put a host ahead of the very surfaces it hosts in React Native's LIFO list — the defect this seam fixes) while the function it calls must be the CURRENT render's. A handler captured at mount closes over mount-time state, which for the recipe wizard is `isDirty === false` FOREVER — hardware back would discard the cook's unsaved draft behind a suite that only ever pressed back on a clean form. It is assigned in an EFFECT, never the render body (the hazard `useRecipeEditor`'s `submitDraftRef` was rewritten for), and read only from the registry's dispatch. ⚠️ `useEffectEvent` is deliberately NOT the answer here and the refusal is narrow: React documents an Effect Event as non-transferable out of the component that declares it, and this wrapper is handed to a registry owned by an ANCESTOR — it happens to work, but a data-loss guard must not rest on unspecified behaviour. The provider one file over IS the legal `useEffectEvent` case (declared and consumed in one component) and therefore carries no ref at all. The latch is pinned by a mutation-proven test: `backIntercept.native.test.tsx`'s latest-closure case fails with `[0]` against a mount-captured registration.",
    },
    'packages/apps/commise/ui/src/dialogFocus/useFocusOnSignal.ts': {
        verdict: 'sanctioned',
        why: "`node` holds a DOM element whose sole use is the imperative `.focus()` (through `focusIfLost`), which has no declarative form, and it never leaves the module except through the ref the caller attaches. `seen` is a previous-value latch compared and advanced INSIDE the effect, the shape a previous-value latch takes: a discarded render can neither consume the signal's change nor advance the latch, and a remount with a non-zero signal moves nothing. A `focusSignal` epoch prop was once rejected because correctness depended on observing one render exactly once; comparing the value inside a committed effect is what removes that dependency.",
    },
    'packages/apps/commise/ui/src/fieldReveal/useRevealedField.native.ts': {
        verdict: 'sanctioned',
        why: "ONE `useRef`, the text input's node, handed back for the caller to spread onto the input. The field reveal host measures that native node (`measureLayout`), which has no declarative form, and it never leaves the module except through the ref the caller attaches. The focus state beside it is plain state: the request follows it (sent on focus, released on blur or unmount) in `useFocusReveal`.",
    },
    'packages/apps/commise/ui/src/screenReaderFocus/useScreenReaderFocusOnSignal.native.ts': {
        verdict: 'sanctioned',
        why: "The native twin: `node` is a host node whose sole use is `AccessibilityInfo.sendAccessibilityEvent(node, 'focus')` (through `moveScreenReaderFocus`), the imperative screen-reader API with no declarative form, moving the reading cursor only. `seen` is the same in-effect previous-value latch as the web hook.",
    },
    'packages/apps/commise/ui/src/searchField/useFocusInputOnSignal.native.ts': {
        verdict: 'sanctioned',
        why: "`seen` is the same in-effect previous-value latch as the screen-reader twin, and the ref it acts on is the CALLER's (`SearchField`'s, attached to a native `TextInput`), whose sole use here is the imperative `TextInput.focus()` — the external, non-declarative native API with no declarative form (`autoFocus` fires at mount only). It moves keyboard focus only for a press the person started (the Recipes search proxy), never on mount or on an unrelated render.",
    },
    'packages/apps/commise/features/recipes/src/detail/useIngredientsCardScrollWatch.native.ts': {
        verdict: 'sanctioned-adjacent',
        why: 'ONE `useRef` holding the last card bottom and the last page offset, so the answer "the card is above the top" is recomputed when EITHER event arrives: a card that changes height while the page is still (rotation, text size, refresh) is re-read at once instead of showing the bar over it. It is a previous-value latch written ONLY inside the two event handlers, never during render, so a discarded render can neither consume nor advance it; the answer itself is plain state. Both events are external, non-declarative sources (layout and scroll), and holding either in state would re-render the whole page at scroll frequency.',
    },
    'packages/apps/commise/features/recipes/src/hooks/useIngredientEntry.ts': {
        verdict: 'sanctioned-adjacent',
        why: 'ONE `useRef`, `sessionRef`, the open analytics session (a Memento). It holds no render-affecting state: it is written and read only in effects and in the handlers that settle a session (a pick, a change of active field, a row removed), so a session survives the re-renders typing causes and settles exactly once.',
    },
    'packages/apps/commise/features/recipes/src/hooks/useRecipePhotoUpload.ts': {
        verdict: 'sanctioned-adjacent',
        why: '`abortControllerRef` holds a real `AbortController` — a genuinely external, non-declarative object that is also the single-flight mutex (non-null IS "an upload is in flight") and the abort-on-unmount handle. `mountedRef` is a plain lifecycle latch guarding two post-await `setState` calls, and ⚠️ it is REDUNDANT: React 18 made a `setState` after unmount a silent no-op and removed the warning it used to guard. It holds no state, no derived data and nothing render-affecting, so it is not a rule violation — but it is machinery with nothing left to do, and deleting it is owed work that no test can prove either way (both halves stay green), which is why it is recorded here instead of quietly removed.',
    },
    'packages/apps/commise/features/recipes/src/editor/usePasteMatching.ts': {
        verdict: 'sanctioned-adjacent',
        why: "ONE `useRef`, `claimed`, a synchronous idempotency set of the joins and review binds already started, by id. A claim must be visible to the very next call, before any render: an effect the framework runs again against the same render's values (Fast Refresh, a remount with the same deps) would meet a claim still in a dispatch queue and join the line twice, which is a duplicated ingredient. It replaces `useState(() => new Set())`, a ref under another name mutated from effect events, and it is cleared per job by an effect declared before the claiming effects. Nothing renders from it. Moving it into the host reducer was considered and refused: reducer state is the next render's, not the next call's. ⚠️ No test can drive a same-commit replay, so it rests on that reasoning; the StrictMode cases in `usePasteMatching.test.tsx` are characterization and pass without it.",
    },
    'packages/apps/commise/query/src/syncProvider.tsx': {
        verdict: 'sanctioned-adjacent',
        why: "Three refs, all about a timing React does not model. `store` holds the platform storage adapter — an external, non-declarative system (AsyncStorage on device) and the definition of the sanctioned case. `draining` and `needsDrain` are a single-flight mutex over an async drain that spans the network: a drain is not a render, so React has no state that can express 'one is already running' without tearing. ⚠️ `draining` was WRONG until this commit: a refused drain simply returned, so a reconnect landing inside an in-flight drain was SILENTLY DISCARDED and the queue sat until an unrelated connectivity transition — a queued write that never left, which is the exact silence the layer exists to remove. It now re-arms through `needsDrain`, consumed by a `do/while` INSIDE the `try` so that the empty-log break and any throw are covered too — the first fix consumed it after the `try/finally` and therefore skipped every path but the happy one, leaving the dropped-request defect alive inside its own fix. `flushRef` is a stable handle for the mount drain, which cannot depend on `flush` without depending on itself. ⚠️ Both are pinned by mutation-proven tests in `syncProvider.test.tsx`, and the re-arm one had to be REWRITTEN to earn that: the first version asserted `calls.length >= 1` (already true from the preceding wait) over a fixture whose single record was gone after the first drain, so deleting the re-arm left the suite green. It now scripts the store to hand out a second record and asserts two distinct sends.",
    },
};

/**
 * How many catalogued components state no layer at all.
 *
 * ⛔ THIS IS A CENSUS, NOT A BACKLOG, AND 0 IS NOT THE GOAL (ruled 2026-09-03). It was written as a ratchet
 * "which may only go down", which reads as 130 owed edits. Measured, the population says otherwise: 33 are
 * Next.js route segments and 16 are icon glyphs — the two shapes `docs/CODING_STANDARDS.md` §11.2 names in
 * its own text as "simply not in scope" — and another 15 declare no props at all. Appending "presentational"
 * to `CheckIcon` or to `loading.tsx` is the near-duplicate §8's owner ruling forbids, and it is the same
 * cargo-cult the `@pattern` amendment was written against. A target that must never be reached is not a
 * target, and describing one as a debt invites the bulk edit that empties the register.
 *
 * ⛔ AND NO RULE CAN PARTITION IT — that is a property of the design, not a gap in this file.
 * `docgen-components/classify.ts` derives `kind` from the docblock's PROSE and refuses, in its own module
 * docblock, to infer a layer from code shape ("a wrong guess in generated documentation is worse than an
 * admitted gap"). So the only evidence for "this one should have spoken" is the very sentence that is
 * missing. Do not add a heuristic here to manufacture one; the honest instrument for a population you cannot
 * adjudicate is a count.
 *
 * ⚠️ It is still asserted EXACTLY, in both directions, and that is what the count is FOR: a new component
 * that names neither layer raises it and fails, so the silence cannot grow unnoticed, and a genuine
 * classification lowers it and costs a line in the diff. What changed is the claim it makes about itself.
 *
 * ✅ 144 → 130 (2026-09-03) → 129 (this commit, {@link layerNamedOnlyInAPatternTag}'s one finding). The 14
 * were CHOSEN, not taken off the top: state the layer ONLY where a reader cannot recover it from the
 * component's shape — one that renders nothing or only `children`, or one whose name argues for the WRONG
 * half.
 *
 * ⚠️ One known candidate is still deliberately NOT taken, because it needs a ruling rather than a word:
 * `RecipeHomeWidget` (its web leaf suspends on a host-supplied promise while its native leaf takes an `isLoading`
 * prop — classifying on shape would split one widget's two leaves across layers over a loading-mechanism
 * spelling).
 *
 * ⚠️ It went 129 → 127 when the Home nudge CONTEXT moved into a module of its own: `HomeNudgeContext` had
 * been counted as a component on both platforms, stating no layer on either, and a context provider is not
 * a component to classify. So this is TWO components leaving the census, not two gaining a layer word —
 * which is why the number went down without anybody documenting anything. It was masked for a while: the
 * committed `docs/generated/components` census was stale by exactly those two entries, and turbo caches
 * this package's `test` task against its OWN inputs, so a change anywhere else in the repo does not
 * invalidate it. Run this suite directly after a structural change; a green `npm run test` does not prove
 * a repo-wide guard ran.
 *
 * ⚠️ It went 124 → 125 when `RefreshIcon` joined `wizard/icons.tsx` for the parse flow's retry action. An
 * icon glyph is one of the two shapes §11.2 puts OUT of scope for a layer statement — it is a `<path>` with
 * no state, no branching and no data — so the increment is the census recording a new glyph, not a
 * component that forgot to say what it is. Its seven siblings state no layer either. ⛔ Do not "fix" this
 * by writing a layer word into an icon: that is the census-as-backlog reading CLAUDE.md rules against.
 *
 * ⚠️ It went 125 → 128 when plan 002 V1 added three glyphs to `form/icons.tsx` (`InfoIcon` and `AlertIcon`, the
 * ingredient row's state glyphs, and `RetryIcon`, its Try again). The same out-of-scope shape as `RefreshIcon` above.
 *
 * ⚠️ It went 128 → 130 with curated U14 and U25: `MinusIcon` joined `wizard/icons.tsx` for `Remove details`, and the
 * `legal/sources/page.tsx` route segment (`DataSourcesRoute`) arrived. Both are shapes §11.2 puts out of scope.
 *
 * ⚠️ It went 129 → 126 with plan 002 S5.3 and B8: both `IngredientPicker` leaves and both `IngredientRowsSkeleton`
 * leaves were deleted with the picker, and the `SearchIcon` glyph arrived, which §11.2 also puts out of scope.
 *
 * ⚠️ It went 126 → 125 with UI-overhaul slice 0 (E2): the `recipes/[id]/not-found.tsx` route segment was deleted, since
 * a segment boundary never caught an unmatched URL and nothing beneath it threw `notFound()`.
 *
 * ⚠️ It went 125 → 107 with UI-overhaul slice 2. Twenty-two inline glyph components left with the sheets the Icon
 * Registry replaced (`form/icons`, `wizard/icons`, `actions/icons`, `auth/icons` and both chrome sheets), a shape §11.2
 * puts out of scope. Thirteen components arrived or were rewritten; nine state their layer, and four do not because
 * they hold local layout or announcement state and are not pure renders: `Stepper`, `TextArea`, `RecipeCover`,
 * `SearchField`.
 *
 * ⚠️ It went 107 → 104 at UI-overhaul slice 3, measured on the working tree slices 3, 4 and 6 shared. Slice 3 deleted
 * the top bars, the drawer and `RecipesScreen`, and every component it added states its layer in its docblock.
 *
 * ⚠️ It went 104 → 98 at UI-overhaul slice 5, measured on the shared working tree. The slice deleted the filter bar, the
 * collection form, actions, clone-info and detail blocks, the picker styles, three web pages and two mobile screens, and
 * every component it added states its layer in its docblock.
 *
 * ⚠️ It went 98 → 96 at UI-overhaul slice 9, measured on the shared working tree. Slice 9 deleted `AccountEditForm`,
 * the settings link and the `/account` and `/settings` containers, and every component it added states its layer in its
 * docblock. `AccountEditForm` also leaves `DECLARED_ORCHESTRATION` below: it was deleted, not reclassified — the
 * display-name sheet replaced its form.
 *
 * ⚠️ It went 96 → 93 with the D15 colour-role move, not 96 → 95 as first recorded: three unclassified components were
 * deleted, not reclassified — `Field.native.tsx` (no importer), and `MoreActionsMenu` and `RecipeSourceTab` with the
 * dead source tabs. No component gained a layer statement.
 *
 * ⚠️ It stayed at 93 through the overhaul's review round, measured on the committed tree (CI at ea7f67b86). `GlassCard`
 * was deleted (D12 keeps glass off cards) and `[locale]/layout.tsx`'s `LocaleLayout` entered the catalogue when the
 * extractor stopped requiring JSX in a single-default-export file (a route segment). A 94 projected from the shared
 * working tree mid-round was never the committed count.
 *
 * ⚠️ It went 93 → 98 with five NEW components that state no layer: four route-segment `Loading` files
 * (`RecipeEditLoading`, `RecipeVersionsLoading`, `RecipeDetailRouteLoading`, `RecipeVersionsRouteLoading`, shapes
 * §11.2 puts out of scope) and `DataSourcesStates`. No component lost a layer statement: the one that did in this
 * round (`AvatarField`, rewritten as the profile avatar) had its "Presentational otherwise" restored rather than
 * counted, and `CuisineSelect` left the catalogue stating its layer.
 *
 * ⚠️ It went 98 → 97 with the shared `StateNotice` (UI consolidation S3). `RootErrorFallback`, which stated no layer,
 * was deleted; `RouteErrorState` (which did) was deleted too, and every component the slice added states its layer in
 * its own docblock. `RouteErrorState` also leaves `DECLARED_ORCHESTRATION` below: it was deleted, not reclassified —
 * `BoundaryErrorNotice` replaced it, and `RouteErrorBoundary` is the orchestration that remains.
 *
 * ⚠️ It went 97 → 96 with the account consolidation (UI consolidation S2). `ImpersonationWarning`, which stated no
 * layer, was deleted as dead code (nothing rendered it), and every component the slice added (`SignOutRow`,
 * `ProfileAccountGroup`) states its layer in its own docblock.
 *
 * ⚠️ It went 93 → 92 with the pinned back bar. `RecipeVersionsScreen`, which stated no layer, now says it is the
 * orchestration of its three framed branches; the two components the change added (`PushedPageFrame`,
 * `CollectionMoreMenu`) state theirs in their own docblocks.
 *
 * ⚠️ It went 92 → 91 with the Home header. `AvatarDisc.native.tsx` was rebuilt on Tamagui and now states that it is
 * presentational.
 *
 * ⚠️ It went 91 → 93 with the catalogue regeneration, not with a new component. `docs/generated/components` had fallen
 * behind the tree, so `MetaLine` and `MetaLeadContext` (the card meta line, `card/metaLine.tsx`) were in no census; neither
 * states a layer, and regenerating brought them in. Counted, not stamped: the figure is a census, not a backlog.
 *
 * ⚠️ It went 93 → 96 (2026-11-15) with three cook route segments (`error.tsx`, `loading.tsx`, `page.tsx`), shapes §11.2
 * puts out of scope. They state no layer on purpose: a layer word or a layer-restating tag added to hold the count would
 * be the stamping this note forbids.
 */
const LAYER_UNSTATED_CENSUS = 96;

/**
 * Every component obliged under {@link owesPatternEntry}'s clause 4 — the ONE clause read out of prose.
 *
 * ⛔ THIS PIN IS THE INTEGRITY CONTROL ON THE SCOPE PREDICATE, not a coverage list. `kind` comes from
 * regexing the docblock for layer words, so without this an author could delete the word "orchestration"
 * from a component's documentation, watch it drop out of the obligation set, and take the gate green — by
 * making the docs worse, silently. Recording the members makes that failure loud and NAMED.
 *
 * ⚠️ It is asserted one-way (`recorded ⊆ still-declaring`) on purpose. Growth needs no edit here — a new
 * orchestration component is already caught by the pattern gate — so the only thing this file has to be
 * kept in step with is a DELIBERATE removal, which is a decision and should cost a line in a diff. A
 * genuine deletion or reclassification means deleting the id in the same commit and saying why in the
 * message.
 */
const DECLARED_ORCHESTRATION: readonly string[] = [
    'designSystem/backIntercept/BackInterceptProvider',
    'featuresRecipes/detail/AmbiguityReview',
    'featuresRecipes/detail/PhotoCarousel',
    'featuresRecipes/detail/RecipeDetailBody',
    'featuresRecipes/detail/RecipeDetailView',
    'featuresRecipes/collections/CollectionDetailBody',
    'featuresRecipes/collections/CollectionPickerBody',
    'featuresRecipes/collections/CollectionPickerToggleRow',
    'featuresRecipes/detail/RecipeHero',
    'featuresRecipes/form/RecipeIngredientsFields',
    'featuresRecipes/nutrition/RecipeNutritionSlot',
    'featuresRecipes/rating/RecipeRatingDisplay',
    'featuresRecipes/versions/RecipeVersionsView',
    'web/components/app/AppShell',
    'web/components/app/RedactedAnalytics',
    'web/components/app/RouteErrorBoundary',
    'web/components/auth/AccountCloseForm',
    'web/components/auth/AccountEraseForm',
    'web/components/auth/LogoutButton',
    'web/components/recipes/CollectionDetailContainer',
    'web/components/recipes/RecipePhotoUploaderContainer',
    'web/components/recipes/RecipeProviders',
    'mobile/components/account/AccountDangerZone',
    'mobile/components/account/SignOutButton',
    'mobile/i18n/LocaleProvider',
    'mobile/providers/AppProviders',
    'mobile/providers/RecipeServiceGate',
    'mobile/screens/CollectionDetailScreen',
];

/** The real, committed catalogue. Read once — it is the same bytes for every assertion below. */
const components = readComponentCatalogue();

/** A component fake, so a predicate can be fired at a shape the tree does not currently contain. */
function makeComponent(overrides: Partial<RegisteredComponent> = {}): RegisteredComponent {
    return {
        id: 'group/dir/Fake',
        packageName: '@commise/fake',
        layer: 'feature',
        kind: 'presentational',
        patterns: [],
        refApis: [],
        booleanSubtreeProps: [],
        sourcePaths: ['packages/apps/commise/fake/src/Fake.tsx'],
        ...overrides,
    };
}

describe('the scope predicate — which components owe a named pattern', () => {
    // Rewritten 2026-12-06 (owner ruling, PATTERN-C1, qse TEST-CHANGE): this row used to prove that clause 1 binds every
    // design-system component. Clause 1 is removed, so a design-system leaf with no ref, no subtree-switching boolean and
    // no orchestration claim owes nothing. The three remaining clauses still bind a design-system component (next rows).
    it('does not bind a design-system component merely for being in the design system (clause 1 is removed)', () => {
        expect(owesPatternEntry(makeComponent({ layer: 'design-system', kind: 'presentational' }))).toBe(false);
        expect(owesPatternEntry(makeComponent({ layer: 'design-system', kind: 'unclassified' }))).toBe(false);
    });

    it.each([
        ['a ref (clause 2)', { refApis: ['useRef'] }],
        ['a subtree-switching boolean (clause 3)', { booleanSubtreeProps: ['isLoading'] }],
        ['an orchestration claim (clause 4)', { kind: 'orchestration' as const }],
    ])('still binds a design-system component that has %s', (_label, overrides) => {
        expect(owesPatternEntry(makeComponent({ layer: 'design-system', kind: 'presentational', ...overrides }))).toBe(
            true,
        );
    });

    it('binds a component that reaches for a ref, because the ref rule already demands that justification', () => {
        expect(owesPatternEntry(makeComponent({ kind: 'presentational', refApis: ['useRef'] }))).toBe(true);
        expect(owesPatternEntry(makeComponent({ kind: 'unclassified', refApis: ['useImperativeHandle'] }))).toBe(true);
    });

    it('binds a component whose boolean prop selects between two rendered subtrees', () => {
        expect(owesPatternEntry(makeComponent({ booleanSubtreeProps: ['isLoading'] }))).toBe(true);
    });

    it('binds a component that states it orchestrates, because what it orchestrates WITH is a choice', () => {
        expect(owesPatternEntry(makeComponent({ kind: 'orchestration' }))).toBe(true);
    });

    it('exempts a pure presentational leaf, whose only pattern is the layer its docblock already states', () => {
        expect(owesPatternEntry(makeComponent({ kind: 'presentational' }))).toBe(false);
    });

    it('exempts a component that states nothing and has none of the three code-derived shapes', () => {
        expect(owesPatternEntry(makeComponent({ kind: 'unclassified' }))).toBe(false);
    });

    // ⛔ THE MUTANT THAT PROVES THE HAZARD IS REAL. Clause 4 reads prose, so an author could try to leave the
    // obligation set by deleting the layer word. Here that works — which is exactly why DECLARED_ORCHESTRATION
    // exists and is asserted against the working tree below. Losing THAT assertion re-opens this hole.
    it('DOES lose a clause-4 component when its docblock stops saying orchestration — hence the pin', () => {
        const declared = makeComponent({ id: 'g/d/Shell', kind: 'orchestration' });
        const worsened = { ...declared, kind: 'unclassified' as const };

        expect(owesPatternEntry(declared)).toBe(true);
        expect(owesPatternEntry(worsened)).toBe(false);
        expect(declaresOrchestration([worsened])).toEqual([]);
    });

    // The mirror: the three code-derived clauses CANNOT be escaped that way.
    it.each([
        ['ref-using', makeComponent({ refApis: ['useRef'] })],
        ['boolean-subtree', makeComponent({ booleanSubtreeProps: ['isLoading'] })],
    ])('keeps a %s component in scope however its docblock is rewritten', (_label, component) => {
        for (const kind of ['presentational', 'orchestration', 'unclassified'] as const) {
            expect(owesPatternEntry({ ...component, kind })).toBe(true);
        }
    });
});

describe('the anti-stamp scope — which components have their tag checked', () => {
    it.each([
        ['a design-system leaf', true, makeComponent({ layer: 'design-system', kind: 'presentational' })],
        ['a ref-using feature component', true, makeComponent({ refApis: ['useRef'] })],
        ['a plain feature leaf', false, makeComponent({ kind: 'presentational' })],
    ])('stampIsChecked of %s is %s', (_label, expected, component) => {
        expect(stampIsChecked(component)).toBe(expected);
    });
});

describe('the anti-stamp rule — a pattern that only restates the layer is not a register entry', () => {
    it.each([
        'Presentational Component',
        'presentational',
        '**Presentational Component**',
        'Orchestration',
        'Container Component',
        'React component',
        'Component.',
    ])('rejects %j', (stamp) => {
        expect(isLayerRestatement(stamp)).toBe(true);
    });

    it.each([
        'Null Object for the loading phase',
        'Adapter over @radix-ui/react-dropdown-menu',
        "Decorator over RN's Modal",
        'Suspense boundary + error boundary as a state selector',
        'Humble Object — the pure render half of the orchestration/render split',
        'Command, already satisfied by the TanStack mutation it wraps',
    ])('accepts %j', (pattern) => {
        expect(isLayerRestatement(pattern)).toBe(false);
    });

    // The denylist compares NORMALIZED heads, so it must survive the three spellings this repo already uses.
    // A denylist defeated by a pair of asterisks stops the careless author and waves the careless-plus-bold
    // one through.
    it('normalizes emphasis, punctuation, case and the trailing clause down to the pattern name', () => {
        expect(normalizePattern('**Adapter** over the DOM focus API')).toBe('adapter over the dom focus api');
        expect(normalizePattern('Null Object — for the pending phase')).toBe('null object');
        expect(normalizePattern('Presentational Component.')).toBe('presentational component');
    });
});

describe('the register findings — the pure verdict, fired at fakes the tree does not contain', () => {
    it('reports an in-scope component that names no pattern at all', () => {
        const findings = registerFindings([makeComponent({ id: 'g/d/Orch', kind: 'orchestration' })]);

        expect(findings).toEqual([
            {
                id: 'g/d/Orch',
                sourcePath: 'packages/apps/commise/fake/src/Fake.tsx',
                reason: 'no-pattern-named',
                evidence: [],
            },
        ]);
    });

    // ADR-0080: a design-system component defined as a Tamagui `styled(…)` export has no JSX, and the catalogue lists it
    // through the generator's styled signal (`docgen-components` `extract.ts`, proven by its `StyledSurface` fixture).
    // Rewritten 2026-12-06 (PATTERN-C1, qse TEST-CHANGE): clause 1 is removed, so an untagged styled() export owes nothing
    // unless clauses 2 to 4 reach it, and a tagged one is still accepted.
    it('does not report an untagged styled() design-system export, and accepts a tagged one', () => {
        const styled = makeComponent({
            id: 'designSystem/surface/StyledSurface',
            packageName: '@commise/ui',
            layer: 'design-system',
            kind: 'unclassified',
            sourcePaths: ['packages/apps/commise/ui/src/surface/StyledSurface.native.tsx'],
        });

        expect(registerFindings([styled])).toEqual([]);
        expect(registerFindings([{ ...styled, patterns: ['Adapter over a Tamagui View'] }])).toEqual([]);
    });

    // THE MUTATION THIS GATE EXISTS FOR. A version of it that only counted tags would report this tree clean,
    // and "every component says Presentational Component" is exactly the cargo-cult compliance the amendment
    // forbids by name.
    it('reports an in-scope component whose only pattern restates its layer', () => {
        const findings = registerFindings([
            makeComponent({ id: 'g/d/Stamped', kind: 'orchestration', patterns: ['Presentational Component'] }),
        ]);

        expect(findings.map((finding) => [finding.id, finding.reason])).toEqual([
            ['g/d/Stamped', 'pattern-only-restates-layer'],
        ]);
    });

    it('accepts an in-scope component that names one real pattern alongside a restatement', () => {
        expect(
            registerFindings([
                makeComponent({
                    kind: 'orchestration',
                    patterns: ['Presentational Component', 'Adapter over the Clerk session'],
                }),
            ]),
        ).toEqual([]);
    });

    it('says nothing about an out-of-scope component, however it is documented', () => {
        expect(registerFindings([makeComponent({ kind: 'presentational' })])).toEqual([]);
    });

    // PATTERN-C1 rev 2 (qse TEST-CHANGE): the anti-stamp check keeps the set it had before clause 1 was removed.
    it('reports a design-system component that owes no entry but carries a bare layer restatement', () => {
        const findings = registerFindings([
            makeComponent({
                id: 'designSystem/Stamped',
                layer: 'design-system',
                kind: 'presentational',
                patterns: ['Presentational Component'],
            }),
        ]);

        expect(findings.map((finding) => [finding.id, finding.reason])).toEqual([
            ['designSystem/Stamped', 'pattern-only-restates-layer'],
        ]);
    });

    it('does not widen the anti-stamp check to a non-design-system component that owes no entry', () => {
        expect(
            registerFindings([makeComponent({ kind: 'presentational', patterns: ['Presentational Component'] })]),
        ).toEqual([]);
    });
});

// The two ratchets below are integer comparisons against the working tree, so nothing about them would fail
// if their SELECTOR silently returned nothing. These fire the selectors at fakes for that reason.
describe('the ratchet selectors', () => {
    it('counts as unstated exactly the components whose docblock names no layer', () => {
        expect(
            layerUnstated([
                makeComponent({ id: 'g/d/Silent', kind: 'unclassified' }),
                makeComponent({ id: 'g/d/Says', kind: 'presentational' }),
                makeComponent({ id: 'g/d/Orch', kind: 'orchestration' }),
            ]),
        ).toEqual(['g/d/Silent']);
    });

    it('counts as ref-using exactly the components some leaf of which reaches for a ref API', () => {
        expect(
            refUsingComponents([
                makeComponent({ id: 'g/d/Ref', refApis: ['useRef'] }),
                makeComponent({ id: 'g/d/Handle', refApis: ['useImperativeHandle'] }),
                makeComponent({ id: 'g/d/Clean' }),
            ]),
        ).toEqual(['g/d/Ref', 'g/d/Handle']);
    });
});

describe('the committed catalogue', () => {
    // Without this every assertion below is vacuously true on a catalogue that failed to load, which is the
    // silent-success class this whole branch has been removing.
    it('carries the component surface, so no assertion over it can pass by reading nothing', () => {
        expect(components.length).toBeGreaterThan(200);
        expect(components.filter(owesPatternEntry).length).toBeGreaterThan(20);
    });

    it('refuses to be read from a tree that has none, rather than reporting a clean verdict', () => {
        let thrown: unknown;

        try {
            readComponentCatalogue('/nonexistent-root-for-this-assertion');
        } catch (error) {
            thrown = error;
        }

        expect(isCatalogueUnreadableError(thrown)).toBe(true);
    });
});

describe('CLAUDE.md rule 2, as amended — every in-scope component names the pattern it implements', () => {
    // The integrity control on clause 4. Losing this assertion makes the obligation set escapable by editing
    // a docblock, which is the one silent failure this whole design is arranged around.
    it('still obliges every component recorded as declaring orchestration', () => {
        const declaring = new Set(declaresOrchestration(components));

        expect(
            DECLARED_ORCHESTRATION.filter((id) => !declaring.has(id)),
            'These components no longer say "orchestration" in their docblock, so they have silently left ' +
                'the obligation set. Either restore the word, or — if the component was genuinely deleted or ' +
                'reclassified — remove the id from DECLARED_ORCHESTRATION in the same commit and say why.',
        ).toEqual([]);
    });

    // The key is the full catalogue id, PATH-BEARING, and this tree is why: component NAMES repeat. A name-only key
    // would transfer one component's record to another — the silent-silencing failure the code-quality toolchain's
    // boundaries ratchet documents for its own key choice. ⚠️ REWRITTEN in UI-overhaul slice 2: the case this used to
    // pin, three `CheckIcon` glyphs (two inside one group), went with the inline glyph sheets the Icon Registry
    // replaced; `HomeGreeting` (web and mobile) is the repeat the tree holds now.
    it('keys components by a path-bearing id, because component names repeat (HomeGreeting is two components)', () => {
        const greetings = components.filter((component) => component.id.endsWith('/HomeGreeting'));

        expect(greetings.length).toBeGreaterThanOrEqual(2);
        expect(new Set(components.map((component) => component.id)).size).toBe(components.length);
    });

    it('leaves no in-scope component without a usable pattern entry', () => {
        const findings = registerFindings(components);

        expect(
            findings.map((finding) => `${finding.reason}: ${finding.id} (${finding.sourcePath})`),
            'Add a `@pattern <name>` line as the LAST line of the module docblock. It must name what the ' +
                'unit IS — Adapter, Facade, Null Object, statechart, Suspense selector — never restate its ' +
                'layer. See CLAUDE.md rule 2 and docs/CODING_STANDARDS.md §8.1.',
        ).toEqual([]);
    });
});

describe('the ref register — CLAUDE.md rule 3, made checkable', () => {
    // Set equality in BOTH directions. One direction lets an untriaged ref land; the other lets a triage
    // outlive the ref it excused. `natEgressConsumers.test.ts` learned the same lesson about a list that
    // could not detect its own incompleteness.
    it('triages exactly the ref sites the tree contains — no more, no fewer', () => {
        expect([...refUsingComponents(components)].sort()).toEqual(Object.keys(REF_SITES).sort());
    });

    it('gives every triaged site a substantive reason, never a blank exemption', () => {
        const thin = [...Object.entries(REF_SITES), ...Object.entries(REF_MODULES)].filter(
            ([, site]) => site.why.trim().split(/\s+/u).length < 12,
        );

        expect(thin.map(([id]) => id)).toEqual([]);
    });

    // ⛔ Counts BOTH halves. Counting only components made a ref's move into a hook look like a burn-down;
    // see UNSANCTIONED_CEILING's own note.
    it('holds the unsanctioned refs at the recorded count, which may only go down', () => {
        const unsanctioned = [...Object.entries(REF_SITES), ...Object.entries(REF_MODULES)]
            .filter(([, site]) => site.verdict === 'unsanctioned')
            .map(([id]) => id);

        expect(
            unsanctioned.length,
            `${unsanctioned.length} site(s) carry an unsanctioned ref: ${unsanctioned.join(', ')}. If you ` +
                'fixed one, lower UNSANCTIONED_CEILING in the same commit. If this went UP, a ref that holds ' +
                'React state was added — refs are near-forbidden (CLAUDE.md rule 3).',
        ).toBe(UNSANCTIONED_CEILING);
    });

    // The other half of the tree. Without this, a ref moved out of a component and into a hook LEAVES the
    // register entirely and the ratchet reports a burn-down that was really a relocation — which is exactly
    // what the `wasOpenRef` extraction did to six components.
    it('records exactly the ref-using modules that are NOT components — no more, no fewer', () => {
        expect(
            [...refUsingModulesOutsideComponents(components)],
            'A module outside the component catalogue reaches for a ref API. Triage it against CLAUDE.md ' +
                'rule 3 and add it to REF_MODULES with a VERDICT and a reason, or remove the stale entry. A ' +
                'hook is not exempt from the ref rule just because the catalogue cannot see it.',
        ).toEqual(Object.keys(REF_MODULES).sort());
    });

    // Neither half of the register can detect that the OTHER half went blind — a component catalogue that
    // silently stopped reporting `usesRefApi`, or a module scan whose identifier list drifted from the
    // generator's, would each leave a hole the other's set-equality still passes over. Their union is
    // checkable against the tree, so this asserts the two together see EVERY ref-bearing file.
    it('leaves no ref-bearing file in the app tree outside BOTH halves of the register', () => {
        const componentSources = components
            .filter((component) => component.refApis.length > 0)
            .flatMap((component) => component.sourcePaths);
        const covered = new Set([...componentSources, ...Object.keys(REF_MODULES)]);
        const uncovered = refUsingFiles().filter((file) => !covered.has(file));

        expect(uncovered).toEqual([]);
    });
});

describe('the module docblock reader — fired at fakes, because it is a SECOND reader of one dialect', () => {
    it('reads every `@pattern` a module docblock names, and nothing from the body below it', () => {
        expect(
            modulePatternsIn(
                [
                    '/**',
                    ' * @module hooks/useThing — a hook.',
                    ' *',
                    ' * @pattern Adapter over the DOM focus API',
                    ' * @pattern Null Object for the absent handle',
                    ' */',
                    "import { useRef } from 'react';",
                    '',
                    '/** @pattern Not The Module Doc */',
                    'export function useThing(): void {}',
                ].join('\n'),
            ),
        ).toEqual(['Adapter over the DOM focus API', 'Null Object for the absent handle']);
    });

    it('keeps a tag that wraps onto continuation lines whole, since the house style wraps at 120 columns', () => {
        expect(
            modulePatternsIn(
                [
                    '/**',
                    ' * @module hooks/useThing — a hook.',
                    ' *',
                    ' * @pattern Headless hook (Facade over the DOM focus API) — the caller states only whether the',
                    ' *     surface is open.',
                    ' */',
                    "import { useRef } from 'react';",
                ].join('\n'),
            ),
        ).toEqual([
            'Headless hook (Facade over the DOM focus API) — the caller states only whether the\n    surface is open.',
        ]);
    });

    // ⛔ THE DIALECT. `@module @commise/ui/dialog-focus — …` is this repository's house opener, and every
    // standard JSDoc parser reads the SECOND `@` as a new tag — measured by `docgen-components/docblock.ts`
    // to have silently emptied 213 module docblocks. A reader that got this wrong would report "no pattern
    // named" about a module that names one, which is the false-red that gets a gate deleted.
    it('does not mistake the `@`-prefixed package name in the `@module` header for a tag', () => {
        expect(
            modulePatternsIn(
                [
                    '/**',
                    ' * @module @commise/ui/dialog-focus — focus return.',
                    ' * @pattern Facade',
                    ' */',
                    "import { useRef } from 'react';",
                ].join('\n'),
            ),
        ).toEqual(['Facade']);
    });

    it('finds the docblock above a `use client` directive as readily as one above the first import', () => {
        expect(
            modulePatternsIn(['/**', ' * @module x', ' * @pattern Provider', ' */', "'use client';", ''].join('\n')),
        ).toEqual(['Provider']);
    });

    it('answers nothing for a module that names none, rather than throwing', () => {
        expect(modulePatternsIn("import { useRef } from 'react';\n")).toEqual([]);
    });
});

describe('the ref register — the MODULE half owes a named pattern too', () => {
    it('reports a ref-using module that names no pattern, and one that only restates the layer', () => {
        expect(
            moduleRegisterFindings({
                'a/silent.ts': "import { useRef } from 'react';",
                'b/stamped.ts': '/**\n * @module b\n * @pattern Hook\n */\nimport x from y;',
                'c/named.ts': '/**\n * @module c\n * @pattern Adapter over AbortController\n */\nimport x from y;',
            }),
        ).toEqual([
            { id: 'a/silent.ts', sourcePath: 'a/silent.ts', reason: 'no-pattern-named', evidence: [] },
            {
                id: 'b/stamped.ts',
                sourcePath: 'b/stamped.ts',
                reason: 'pattern-only-restates-layer',
                evidence: ['Hook'],
            },
        ]);
    });

    // ⛔ THE ASSERTION THIS WHOLE HALF EXISTS FOR. `docs/CODING_STANDARDS.md` §11.2 clause 2 obliges a
    // component that reaches for a ref to name its pattern, on the reasoning that the ref permission IS a
    // pattern claim "made here where it can be reviewed". A hook is not a component, so the obligation used
    // to stop at the file boundary: move a ref out of a component and into a hook and its justification went
    // from a tag the gate reads to a `why` string in this file, which no reader of the hook ever sees.
    it('leaves no ref-using module without a usable pattern entry', () => {
        const findings = moduleRegisterFindings(readModuleSources(Object.keys(REF_MODULES)));

        expect(
            findings.map((finding) => `${finding.reason}: ${finding.sourcePath}`),
            'A module that reaches for a ref API owes a `@pattern` line in its OWN module docblock, exactly ' +
                'as a ref-using component does (docs/CODING_STANDARDS.md §11.2 clause 2). The REF_MODULES ' +
                "verdict below is the register's triage; the tag is the claim, written where the next reader " +
                'of the hook will find it.',
        ).toEqual([]);
    });

    // Neither reader can notice the other drifting. `docgen-components/docblock.ts` is the authority on this
    // repository's docblock dialect and `modulePatternsIn` is a narrow second implementation of it, so this
    // pins the second against the first over all 292 catalogued leaves: anything the local reader finds in a
    // module docblock must appear in the catalogue's own pattern set for that component.
    it('agrees with the generator about every `@pattern` in every catalogued component source', () => {
        const disagreements = components.flatMap((component) =>
            Object.entries(readModuleSources(component.sourcePaths)).flatMap(([sourcePath, source]) =>
                modulePatternsIn(source)
                    .filter((pattern) => !component.patterns.includes(pattern))
                    .map((pattern) => `${sourcePath}: ${pattern}`),
            ),
        );

        expect(disagreements).toEqual([]);
    });
});

describe('the layer census — a count, argued as a count rather than reported as a debt', () => {
    it('holds the unstated-layer census at the recorded number, in BOTH directions', () => {
        const unstated = layerUnstated(components);

        expect(
            unstated.length,
            'A component states its layer by saying "presentational" or "orchestration" in its docblock. If ' +
                'this went UP, a new component said neither. If it went DOWN, lower LAYER_UNSTATED_CENSUS ' +
                'in the same commit — and read that constant before treating 0 as the goal.',
        ).toBe(LAYER_UNSTATED_CENSUS);
    });

    it('counts as named-only-in-the-tag exactly a component whose tag says a layer its prose does not', () => {
        expect(
            layerNamedOnlyInAPatternTag([
                makeComponent({ id: 'g/d/Hidden', kind: 'unclassified', patterns: ['Orchestration container'] }),
                makeComponent({ id: 'g/d/Render', kind: 'unclassified', patterns: ['presentational half'] }),
                makeComponent({ id: 'g/d/Fine', kind: 'orchestration', patterns: ['Orchestration container'] }),
                makeComponent({ id: 'g/d/Quiet', kind: 'unclassified', patterns: ['Adapter over Radix'] }),
            ]),
        ).toEqual(['g/d/Hidden', 'g/d/Render']);
    });

    // ⛔ THE PART OF THE CENSUS THAT IS A DEFECT, AND THE ONLY PART A GUARD CAN NAME. `classify.ts` derives
    // `kind` from the module docblock's PROSE and deliberately never from code shape, so no predicate can
    // pick out which silent component ought to have spoken — except this one, where the component ALREADY
    // said which layer it is, in a tag the classifier does not read. That component is outside clause 4 of
    // `owesPatternEntry` and outside `DECLARED_ORCHESTRATION` while its own documentation calls itself an
    // orchestration container. Enforced at 100%, with no ceiling: it is a contradiction, not a backlog.
    it('leaves no component whose layer is stated only where the classifier cannot read it', () => {
        expect(
            layerNamedOnlyInAPatternTag(components),
            'This component names its layer inside its `@pattern` tag while its prose names none, so the ' +
                "catalogue reports it `unclassified` and it silently sits outside the scope predicate's " +
                'fourth clause. Say the layer in the docblock PROSE (the tag is for the pattern), and add ' +
                'the id to DECLARED_ORCHESTRATION if it turns out to orchestrate.',
        ).toEqual([]);
    });
});
