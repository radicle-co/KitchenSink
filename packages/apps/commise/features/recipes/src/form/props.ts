/**
 * @module @commise/features-recipes — shared props + pure state helpers for the recipe create/edit form
 * (T067). The web and native field-group leaves share this one contract and this one set of immutable transitions,
 * so the two platform renders can never drift on the shape of the props or on HOW a field/row edit is applied. No React, no platform APIs — just types + pure helpers.
 *
 * The form is CONTROLLED and render: it holds no state, fetches nothing, and resolves no
 * ingredient (the container owns the food-service typeahead). Every edit produces the next
 * {@link RecipeFormValues} and is handed back up via `onChange`.
 */
import { fillTemplate } from '@commise/i18n';
import {
    classifyUnit,
    CUISINE_ALIASES,
    CUISINES,
    foldCuisine,
    isSizeWord,
    RECIPE_MEAL_TYPES,
    RecipeDifficulty,
    UNIT_VOCABULARY,
    type Cuisine,
    type FoodResolutionStatus,
    type RecipeMealType,
    RecipeVisibility,
} from '@kitchensink/recipe-core';
import { formatEditableNumber } from '@kitchensink/recipe-core/locales/locale-number';

import type { PublicRefusalMessages } from '../actions/messages.js';
import { effectiveVisibility, refusedDraftPrivate, type PrivateRefusal } from '../actions/privateGate.js';
import { publicRefusalLineOf, type PublicRefusal } from '../actions/publicRefusal.js';
import {
    isOverLimit,
    recipeMakePublicConsequence,
    recipePrivateChoice,
    type RecipePrivateFacts,
} from '../actions/recipePrivateGate.js';
import type { EditorMessages } from '../editor/messages.js';
import type { IngredientRowEditor } from '../hooks/useIngredientRowEditor.js';
import type { MatchLineListProps } from '../ingredientMatching/matchLineListProps.js';
import type { DraftAction, ResolvedRecipeFormIngredient } from './draftAction.js';
import {
    groupLabelOf,
    moveIngredient,
    moveIngredientToGroup,
    placeIngredient,
    removeIngredientGroup,
    renameIngredientGroup,
} from './ingredientGroups.js';
import { withLineBinding } from './lineBinding.js';
import { restoreLineFields } from './lineFieldsMemento.js';
import type { Hold } from '../editor/hold.js';
import type { IngredientLineKey } from './lineKey.js';
import { settleIngredientLines, type LookupRetry } from './ingredientStatus.js';
import type { PasteChoicePaneProps } from './pasteChoicePaneProps.js';
import type { PasteMatchNotice, PasteMatchSummaryView } from './pasteMatchView.js';
import type { IngredientNutrition } from './nutritionLookup.js';
import { resolutionStatusWordKey } from './statusWord.js';
import { isResolvedIngredientId } from './validate.js';
import type { RecipeFormErrors } from './validate.js';
import type { RecipeFormIngredient, RecipeFormStep, RecipeFormValues } from './values.js';
import type { RecipeFormMessages } from './messages.js';

/** Whether the editor is creating a new recipe or editing an existing one (drives headings + submit copy). */
export type RecipeFormMode = 'create' | 'edit';

/**
 * Props shared by every extracted field-group leaf (`RecipeBasicsFields`, `RecipeIngredientsFields`,
 * `RecipeInstructionsFields`, `RecipeVisibilityField`, in both their `.tsx` and `.native.tsx` forms).
 * A section is a pure `values -> JSX` slice with no form-level chrome, so it composes inside an editor `EditorSection`.
 */
export interface RecipeFormSectionProps {
    /** The full editable form state — sections read only the slice they render. */
    readonly values: RecipeFormValues;
    /** Field-level validation messages to surface; absent/empty when the form is valid. */
    readonly errors?: RecipeFormErrors;
    /** Called with the next values on every field/row edit (add, remove, or change). */
    readonly onChange: (next: RecipeFormValues) => void;
}

/**
 * Props for a one-page editor section leaf (`RecipeBasicsFields`, `RecipeInstructionsFields`): the section's slice,
 * plus the editor's `fieldBlur` checkpoint.
 */
export interface RecipeEditorSectionProps extends RecipeFormSectionProps {
    /** Called when one of the section's text or number fields loses focus: the editor's `fieldBlur` checkpoint. */
    readonly onFieldBlur?: () => void;
}

/**
 * Props for the "Who can see it" field (`docs/design/uiOverhaul/buildSpec.md` §7.7 item 2): the draft's slice, and the
 * facts the paid-feature rule decides from (owner ruling 2026-10-13; plan 2026-10-14-009 D14).
 */
export interface RecipeVisibilityFieldProps extends Omit<RecipeFormSectionProps, 'errors'> {
    /**
     * What Private is decided from (`recipePrivateGate`): the recipe's rule, the cook's slot standing and their
     * paid-feature state.
     */
    readonly facts: RecipePrivateFacts;
    /**
     * The visibility the cook may keep without an entitlement (`heldVisibility`): what the server held when the editor
     * opened, for as long as the draft keeps it. The field applies `heldVisibility` again itself (it is idempotent), so
     * a host that passes the opening visibility cannot bring back the free return to Private.
     */
    readonly heldVisibility: RecipeVisibility;
    /**
     * Why the server refuses a change to private for this cook, if it is KNOWN to (`privateRefusalOf` over the
     * profile's own answer). REQUIRED: a kept draft's Private is shown as Public, and why, only under a known refusal.
     */
    readonly privateRefusal: PrivateRefusal | undefined;
    /** The full refusal's "Get Premium": open the upsell. The value never changes for it. */
    readonly onPremiumRequired?: () => void;
    /**
     * Choosing Public when it costs the cook something (`recipeMakePublicConsequence`): open the make-public confirm. The
     * value never changes for it. REQUIRED, so no host can let a cook leave a held Private unasked.
     */
    readonly onConfirmPublic: () => void;
    /**
     * "Make a private recipe public" and "Delete a private recipe" from the full refusal: take the cook to their recipes,
     * where either frees a slot. REQUIRED, so no host can ship the refusal's ways forward as dead rows.
     */
    readonly onFreeASlot: () => void;
    /**
     * Why Public is refused for this draft (`publicRefusalOf` over the draft's facts, the same function the recipe page reads),
     * or `none`. REQUIRED, so no host can forget it. The Public card says it in the reason's own line and is refused.
     */
    readonly publicRefusal: PublicRefusal;
    /** The passive line under the Public card, when this screen draws it: what was sent is what was shown. */
    readonly confirmLine?: string;
    /**
     * A counter the host advances when the cook has done something that makes this group the next thing to read: taking a saved
     * source off, which leaves the held note here. Focus moves to the group (web), or the screen-reader cursor to its first card
     * (native), only when the counter CHANGES; text focus is never taken, so no keyboard comes up.
     */
    readonly focusSignal?: number;
}

/** One card of the "Who can see it" field. */
export interface VisibilityOption {
    readonly value: RecipeVisibility;
    readonly title: string;
    readonly hint: string;
    /** Under the card: what choosing Public costs, or why a kept Private will not be kept. */
    readonly note: string | undefined;
    /**
     * Whether the card is shown but refused (Public on a book or paid-site recipe): `aria-disabled`, never natively
     * disabled, so it stays focusable, and `note` is the reason it is described by.
     */
    readonly refused: boolean;
}

/** How a card is drawn. */
export type VisibilityCardState = 'refused' | 'chosen' | 'resting';

/**
 * How a card is drawn, for both platform leaves: refused wins over chosen, because an unavailable card cannot be the one
 * in force. Pure.
 *
 * @param option - The card.
 * @param chosen - Whether the field shows it as the choice.
 * @returns The card's one state.
 */
export const visibilityCardStateOf = (
    option: Pick<VisibilityOption, 'refused'>,
    chosen: boolean,
): VisibilityCardState => {
    if (option.refused) {
        return 'refused';
    }

    return chosen ? 'chosen' : 'resting';
};

/** One way forward from a full set of private slots. */
export interface SlotWay {
    readonly id: 'makePublic' | 'delete' | 'premium';
    readonly label: string;
    readonly detail: string;
}

/** The refusal of Private for want of a slot: its title and the ways forward (ADR-0073; owner ruling 2026-10-26). */
export interface SlotsFullView {
    readonly title: string;
    readonly ways: readonly SlotWay[];
    /**
     * Said when the cook holds MORE private recipes than slots: what they hold, that it stays private, and what to do.
     * `premiumLink` is its "About Premium" label, present only where paid features are shown; it stands in for the Premium
     * way, which would say the same twice.
     */
    readonly overLimit: { readonly text: string; readonly premiumLink: string | undefined } | undefined;
}

/** What the "Who can see it" field draws: the visibility it shows as chosen, its two cards, and the full refusal. */
export interface VisibilityFieldModel {
    readonly shown: RecipeVisibility;
    /**
     * The passive line under the Public card (`publicConfirm.v1`), present only when Public is offered AND the screen showed it.
     * ⛔ The ONE fact that decides whether the wire carries the confirmation: the editor sends the wording exactly when this is
     * drawn, so what was sent is what was shown.
     */
    readonly confirmLine: string | undefined;
    readonly options: readonly [VisibilityOption, VisibilityOption];
    /** Present only when Private is refused for want of a slot, and the recipe is not already private. */
    readonly slotsFull: SlotsFullView | undefined;
}

/**
 * What the "Who can see it" field draws, for both platform leaves. Pure.
 *
 * - A draft's Private the server will refuse (`refusedDraftPrivate`) is shown as Public, with a note saying why.
 * - Otherwise the Public card says what choosing it costs whenever that opens the make-public confirm
 *   (`recipeMakePublicConsequence`): WCAG 3.2.2 asks that the cook be told before the radio is used. Public is never
 *   final, so what it says is "this frees one of your private slots".
 * - The Private card carries the slot line (ADR-0073): how many are left, what choosing it uses, "checking", or the
 *   refusal with its ways forward. Premium shows no count. The numbers are the server's; nothing here states a limit.
 *
 * @param input - The draft's visibility, what the cook may keep, the recipe's private facts, the known refusal, and the
 *   field's copy.
 * @returns The chosen visibility, the two cards and the full refusal.
 */
export function visibilityFieldOf(input: {
    readonly draft: RecipeVisibility;
    readonly saved: RecipeVisibility;
    readonly facts: RecipePrivateFacts;
    readonly refusal: PrivateRefusal | undefined;
    readonly messages: EditorMessages['visibility'];
    /**
     * Why Public is refused for this draft (`publicRefusalOf` over `draftPublicFactsOf`): the card is refused and says the reason's
     * line, Private is shown, and no confirm line is drawn. Absent reads as `none`. It stays refused after the cook removes a
     * source the server holds.
     */
    readonly publicRefusal: PublicRefusal;
    /** The reason lines (`recipeActionMessages.publicRefusal`), one per reason, said on the refused Public card. */
    readonly refusalLines: PublicRefusalMessages;
    /** The passive line, when this screen shows it: absent where a sheet will ask instead. */
    readonly confirmLine?: string;
}): VisibilityFieldModel {
    const { saved, facts, refusal, messages: v } = input;
    const { standing } = facts;
    // ⛔ DERIVED, NOT WRITTEN (ADR-0089): a recipe that may never be public is Private whatever the cook chose, and the
    // draft's own choice is left alone so taking the source off brings it back. ONE reason decides it (board P6).
    const { publicRefusal } = input;
    const privateOnly = publicRefusal !== 'none';
    const draft = privateOnly ? RecipeVisibility.PRIVATE : input.draft;
    const refused = refusedDraftPrivate(refusal, saved, draft);
    const holdsItsSlot = saved === RecipeVisibility.PRIVATE;
    const slotsFullNote =
        standing.kind === 'full' ? fillTemplate(v.slotsFull, { total: standing.limit }) : v.slotsLoading;
    const costNote = {
        none: undefined,
        frees: v.publicFrees,
    }[recipeMakePublicConsequence(facts, saved)];
    // The only refusal a recipe meets is the slots one (ADR-0077 section 6).
    const refusedNote = refused === 'slots' ? slotsFullNote : undefined;

    return {
        confirmLine: privateOnly ? undefined : input.confirmLine,
        shown: privateOnly ? RecipeVisibility.PRIVATE : effectiveVisibility(refusal, saved, draft),
        options: [
            {
                value: RecipeVisibility.PUBLIC,
                title: v.public,
                hint: v.publicHint,
                // The reason's own line, the same one the recipe page says (board P6).
                note: privateOnly ? publicRefusalLineOf(publicRefusal, input.refusalLines) : (refusedNote ?? costNote),
                refused: privateOnly,
            },
            {
                value: RecipeVisibility.PRIVATE,
                title: v.private,
                hint: v.privateHint,
                note: privateNoteOf(facts, saved, draft, v),
                refused: false,
            },
        ],
        slotsFull:
            standing.kind === 'full' && !holdsItsSlot
                ? {
                      title: v.waysTitle,
                      ways: [
                          { id: 'makePublic', label: v.wayMakePublic, detail: v.wayMakePublicDetail },
                          { id: 'delete', label: v.wayDelete, detail: v.wayDeleteDetail },
                          // Premium is offered only where paid features are shown (DSA Art. 25: no sale where none is shown).
                          // Over the limit, the overLimit sentence's own link stands in for it.
                          ...(facts.state === 'upsell' && !isOverLimit(standing)
                              ? [{ id: 'premium' as const, label: v.wayPremium, detail: v.wayPremiumDetail }]
                              : []),
                      ],
                      overLimit: isOverLimit(standing)
                          ? {
                                text: fillTemplate(v.overLimit, { count: standing.used, total: standing.limit }),
                                premiumLink: facts.state === 'upsell' ? v.aboutPremium : undefined,
                            }
                          : undefined,
                  }
                : undefined,
    };
}

/**
 * The line under the Private card. Pure.
 *
 * @returns How many slots are left, what Private uses once chosen, "checking", or (every slot used, a recipe not already
 *   private) the refusal; Premium and a failed read say nothing.
 */
function privateNoteOf(
    facts: RecipePrivateFacts,
    saved: RecipeVisibility,
    draft: RecipeVisibility,
    v: EditorMessages['visibility'],
): string | undefined {
    const { standing } = facts;

    switch (standing.kind) {
        case 'loading':
            return v.slotsLoading;
        case 'draft':
            return v.slotsDraft;
        case 'unknown':
        case 'unlimited':
            return undefined;

        case 'open': {
            const choosing = draft === RecipeVisibility.PRIVATE && saved !== RecipeVisibility.PRIVATE;

            return fillTemplate(choosing ? v.slotsUses : v.slotsLeft, {
                left: choosing ? standing.left - 1 : standing.left,
                total: standing.limit,
            });
        }

        case 'full':
            return saved === RecipeVisibility.PRIVATE
                ? fillTemplate(v.slotsLeft, { left: 0, total: standing.limit })
                : fillTemplate(v.slotsFull, { total: standing.limit });
    }
}

/**
 * The visibility a choice in the "Who can see it" field leads to, or `undefined` when it changes nothing - the choice
 * already made, or a Private the rule refuses (the field already shows why). Public that costs the cook something
 * (`recipeMakePublicConsequence`) asks to confirm instead. Pure.
 *
 * @param current - The visibility the field shows as chosen.
 * @param chosen - The choice the cook made.
 * @param saved - The visibility the cook may keep without an entitlement (`heldVisibility`).
 * @param facts - The recipe's rule, slot standing and paid-feature state.
 * @param publicRefusal - Why Public is refused (`publicRefusalOf`), or `none`.
 * @returns `{ visibility }` to apply, `'confirmPublic'`, or `undefined`.
 */
export const visibilityChoice = (
    current: RecipeVisibility,
    chosen: RecipeVisibility,
    saved: RecipeVisibility,
    facts: RecipePrivateFacts,
    publicRefusal: PublicRefusal,
): { readonly visibility: RecipeVisibility } | 'confirmPublic' | undefined => {
    if (chosen === current) {
        return undefined;
    }

    // A recipe the server refuses Public for is never offered it: the same reason the card says (board P6).
    if (chosen === RecipeVisibility.PUBLIC && publicRefusal !== 'none') {
        return undefined;
    }

    if (chosen === RecipeVisibility.PUBLIC && recipeMakePublicConsequence(facts, saved) !== 'none') {
        return 'confirmPublic';
    }

    switch (recipePrivateChoice(facts, saved, chosen)) {
        case 'apply':
            return { visibility: chosen };
        case 'slotsFull':
            return undefined;
    }
};

/**
 * What a link's line address came to, against the draft: a row the draft holds, or a miss the cook is told about.
 * A key with "not addressed" cannot be written, and "addressed but absent" has its own case.
 */
export type ArrivalLine = { readonly kind: 'found'; readonly key: IngredientLineKey } | { readonly kind: 'missing' };

/**
 * Props for the ingredients field group — {@link RecipeFormSectionProps} plus the editor's own controllers. The
 * trailing add row is the group's own (plan 002 V1 B8): it commits through the row editor, so no host answers a
 * request to add.
 */
export interface RecipeIngredientsFieldsProps extends RecipeFormSectionProps {
    /**
     * Open a food's page: the row's `⋯ Open food` for a line that uses a food only the cook can see (private foods spec
     * D6). Web opens a new tab (the draft stays here); native pushes the food page above the editor. Absent when the host
     * has no such page, and the item is then not offered.
     */
    readonly onOpenFood?: (foodId: string) => void;
    /**
     * The editor's ONE background nutrition read (plan 002 V1 B5, `useLineNutrition`): every row's panel and the
     * running total read it, so nutrition never enters the draft. REQUIRED, so a host cannot ship a total without it.
     */
    readonly nutrition: IngredientNutrition;
    /** Try again for a FAILED row (`useLookupRetry`). REQUIRED, so a host cannot ship the button without the command. */
    readonly lookupRetry: LookupRetry;
    /**
     * The row editor the host owns (`useIngredientRowEditor`, `docs/design/rowEditorBlueprint.md` decision 1): the
     * entry, the authored-food form, the details dialog and what last settled. REQUIRED, so a host cannot ship rows
     * whose fields and actions commit nowhere.
     */
    readonly rowEditor: IngredientRowEditor;
    /** Paste a list, while the editor offers it (`usePasteIntoIngredients`): its rows and the empty section's button. */
    readonly paste?: IngredientsPasteView;
    /**
     * Where a link took the cook: a line this draft holds, whose row editor opens (read by the first render only, so
     * closing the editor never reopens it), or a line it does not hold, which one quiet line says until the cook opens a
     * row. Resolved ONCE by the editor from the link's address (`resolveArrival`).
     */
    readonly arrivalLine?: ArrivalLine;
    /**
     * The hold the editor's checkpoints read (`editor/hold.ts`): raised while a row editor is open, so its Cancel
     * can still put the line back, and let go of when it closes.
     */
    readonly rowEditHold?: Hold;
    /**
     * The cook's own line as the import read it, by line key, for a line that needs review (plan: needs-review). Display
     * only — never part of the draft.
     */
    readonly originalLines?: ReadonlyMap<IngredientLineKey, string>;
}

/**
 * What a pasted line not in the recipe yet is doing (plan 2026-10-15-011). The first four are the server's phase while
 * it reads the line; `stalled` and `retryable` wait on the cook; `ready` is read and waiting behind an earlier line
 * (lines join in paste order); `joining` is the next line, being looked up; `waiting` is that work paused for a
 * connection; `lookupFailed` is a lookup that failed and offers Try again. Precedence: `lookupFailed` > `waiting` > the
 * line's own state.
 */
export type PasteRowState =
    | 'queued'
    | 'reading'
    | 'retrying'
    | 'delayed'
    | 'stalled'
    | 'retryable'
    | 'ready'
    | 'joining'
    | 'waiting'
    | 'lookupFailed';

/** A pasted line not in the recipe yet (`usePasteIntoIngredients`). */
export interface PasteReadingRow {
    readonly key: string;
    /** The line's position in the paste, from 0. */
    readonly lineIndex: number;
    readonly sourceLine: string;
    readonly state: PasteRowState;
}

/** The step the paste is at, as its progress block says it (first match wins; `pasteProgressOf`). */
export type PasteProgressStatus =
    /** Lines wait on the cook: retryable lines and failed lookups. */
    | { readonly kind: 'needsYou'; readonly count: number }
    /** The work is paused for a connection. */
    | { readonly kind: 'offline' }
    /** Every line the server still holds is stalled. */
    | { readonly kind: 'stalled' }
    /** The line being worked on, by its 1-based position in the paste. */
    | {
          readonly kind: 'step';
          readonly step: 'queued' | 'reading' | 'retrying' | 'delayed' | 'joining';
          readonly position: number;
      };

/** The one progress block over a paste's unjoined lines (UX spec, plan 2026-10-15-011). */
export interface PasteProgress {
    /** Lines in the recipe so far: it never goes backward. */
    readonly done: number;
    /** Lines in the paste. */
    readonly count: number;
    readonly status: PasteProgressStatus;
    /** Retryable lines: Try again re-drives them all, so it is offered once, here, when any exist. */
    readonly retryCount: number;
    /** Lines Add the rest as written would add: the stalled and retryable ones. */
    readonly restCount: number;
}

/** What the paste's polite region may speak about: one of these changing, at most every few seconds. */
export type PasteMilestone = 'started' | 'needsYou' | 'stalled' | 'resumed' | 'offline';

/** The paste list for one container class: the matched lines, and the side pane beside them at the wide class. */
export interface PasteMatchLayout {
    /** The matched lines (`MatchLineList`'s props): the open line is the list's below the wide class, the pane's at it. */
    readonly list: MatchLineListProps;
    /** The pane (`PasteChoicePane`) at the wide class; `undefined` below it, and when no line is open to show. */
    readonly pane: PasteChoicePaneProps | undefined;
}

/**
 * The paste's MATCHED lines and what stands around them, for the Ingredients section (ADR-0071; owner rulings
 * 2026-10-25). The section draws the overlay-owned draft lines through `MatchLineList`, every other line as an ordinary
 * row, and no line twice.
 */
export interface PasteMatchingView {
    /** The draft line keys the paste list draws: the ordinary rows leave them out. */
    readonly ownedKeys: ReadonlySet<string>;
    /** "Added 8 lines" and the counts; `undefined` while no line has joined. */
    readonly summary: PasteMatchSummaryView | undefined;
    /** Moves when the summary should take focus (a pick left no open line); the section lowers nothing. */
    readonly summaryFocusSignal: number;
    /** Offline, or the daily limit: matching cannot run. */
    readonly notice: PasteMatchNotice | undefined;
    /**
     * The list for the container class (`wide`: the pane stands beside it). The handlers inside carry the cook's attention
     * (`noteAttention`) and the focus rules. `undefined` while no line is drawn.
     */
    readonly layoutFor: (wide: boolean) => PasteMatchLayout | undefined;
}

/** What the field group draws of a paste (build spec §7.5.1 "Reading", §7.5.4). */
export interface IngredientsPasteView {
    /** The paste's matched lines, the summary and the notice; `undefined` where a host draws none. */
    readonly matching?: PasteMatchingView;
    /** The pasted lines not in the recipe yet, in paste order: rows after the list's own. */
    readonly reading: readonly PasteReadingRow[];
    /** The progress block over them, while a paste is unfinished. */
    readonly progress: PasteProgress | undefined;
    /** Ask again for the line whose lookup failed. */
    readonly onRetryLookup: () => void;
    /** Re-drive every retryable line of the paste. */
    readonly onRetryParse: () => void;
    /** Add one line as the cook wrote it, by its `lineIndex`. */
    readonly onAddAsWritten: (lineIndex: number) => void;
    /** Add every stalled and retryable line as written. */
    readonly onAddRestAsWritten: () => void;
    /** Moves when focus should land on the progress block: the cook acted and no waiting row remains. */
    readonly focusSignal: number;
    /** Try again was refused: the block says so. */
    readonly retryFailed: boolean;
    /** The waiting row whose Add as written takes focus next, by its `lineIndex` (a level the row lowers). */
    readonly focusRow: number | undefined;
    /** The row took the focus it was asked for. */
    readonly onRowFocusHandled: () => void;
    /** The milestone to say politely, once per occurrence; the leaf words it. */
    readonly announcement:
        { readonly milestone: PasteMilestone; readonly count: number; readonly occurrence: number } | undefined;
    /** The empty section's Paste a list, beside the add field; `undefined` when paste is not offered. */
    readonly onOpen: (() => void) | undefined;
}

/** A blank instruction step: empty instruction, no timer. */
export const blankStep = (): RecipeFormStep => ({ instruction: '' });

/** A picked line without a group of its own: an add field's placement decides its group (§7.5.5). Pure. */
const withoutGroup = (line: ResolvedRecipeFormIngredient): ResolvedRecipeFormIngredient => {
    const { groupLabel: _placed, ...rest } = line;

    return rest;
};

/**
 * Apply one {@link DraftAction} — the SINGLE entry point for every recipe-draft transition.
 *
 * DESIGN PATTERN: Visitor, as an exhaustive `switch` over a discriminated union.
 *
 * ⛔ WHY ONE FUNCTION RATHER THAN NINE. `removeIngredientAt`/`removeStepAt` were the same function over a
 * different array field, and so were `updateIngredientAt`/`updateStepAt`; `setDifficulty`/`setMealType` each
 * re-spelled the omit-the-key rule that `filters/model.ts` also carries. Six field components across two
 * platforms imported the nine names, so the wide interface was paid for on every screen that edits a recipe.
 *
 * ⚠️ `removeAt` takes the FIELD because the two removals differed only in which array they filtered — that is
 * a parameter, not a second function. The two UPDATES stay separate members: their `patch` types differ
 * (`RecipeFormIngredient` vs `RecipeFormStep`), and collapsing them would widen the patch to a union that no
 * longer says which shape belongs to which field.
 *
 * @param values - The current draft.
 * @param action - The transition to apply.
 * @returns The next draft — never the input, mutated. Pure.
 */
export const applyDraftAction = (values: RecipeFormValues, action: DraftAction): RecipeFormValues => {
    switch (action.kind) {
        case 'appendResolvedIngredient':
            return action.placement === undefined
                ? appendResolvedIngredient(values, action.key, action.line)
                : {
                      ...values,
                      ingredients: placeIngredient(values.ingredients, {
                          ...withoutGroup(action.line),
                          ...(action.placement.group === undefined ? {} : { groupLabel: action.placement.group }),
                          key: action.key,
                      }),
                  };
        case 'moveIngredient':
            return moveIngredient(values, action.key, action.direction);
        case 'moveIngredientToGroup':
            return moveIngredientToGroup(values, action.key, action.group);
        case 'renameIngredientGroup':
            return renameIngredientGroup(values, action.from, action.to);
        case 'removeIngredientGroup':
            return removeIngredientGroup(values, action.label);
        case 'removeAt':
            return { ...values, [action.field]: values[action.field].filter((_, i) => i !== action.index) };
        case 'updateIngredientAt':
            return {
                ...values,
                ingredients: values.ingredients.map((line, i) =>
                    i === action.index ? { ...line, ...action.patch } : line,
                ),
            };
        case 'settleIngredientLines':
            return settleIngredientLines(values, action.answers);
        case 'removeIngredient':
            return values.ingredients.some((line) => line.key === action.key)
                ? { ...values, ingredients: values.ingredients.filter((line) => line.key !== action.key) }
                : values;
        case 'restoreIngredientFields':
            return values.ingredients.some((line) => line.key === action.key)
                ? {
                      ...values,
                      ingredients: values.ingredients.map((line) =>
                          line.key === action.key ? restoreLineFields(line, action.memento) : line,
                      ),
                  }
                : values;
        case 'rebindIngredient':
            return values.ingredients.some((line) => line.key === action.key)
                ? {
                      ...values,
                      ingredients: values.ingredients.map((line) =>
                          line.key === action.key ? withLineBinding(line, action.binding) : line,
                      ),
                  }
                : values;
        case 'updateStepAt':
            return {
                ...values,
                steps: values.steps.map((step, i) => (i === action.index ? { ...step, ...action.patch } : step)),
            };
        case 'setIngredientQuantityLow':
            return applyDraftAction(values, {
                kind: 'updateIngredientAt',
                index: action.index,
                patch: { quantity: action.value ?? Number.NaN },
            });
        case 'setIngredientQuantityHigh':
            // ⛔ NOT through `updateIngredientAt`, and this is the one member of the nine that could not be
            // collapsed into the patch path. Clearing the UPPER bound must REMOVE the key: a `Partial` patch
            // can only add or overwrite one, so patching `quantityHigh: NaN` leaves the key PRESENT — and
            // `draftQuantity` hands a non-finite upper bound to `statedQuantity`, which reads the pair as no
            // amount at all. Measured end-to-end through `toCreateRecipeInput`: on the patch path a line reading
            // `2 tbsp` whose range is typed and then cleared goes to the wire as `{ kind: 'absent' }`, with
            // `draftQuantityVerdict` still reporting `stated`, so nothing flags it. That is the "looks
            // complete but is silently discarded" row R40/R42 exist to prevent.
            //
            // ⚠️ The LOWER bound is the opposite case and stays on the patch path: `quantity` is a REQUIRED
            // `number`, so `NaN` IS the draft's absent sentinel there and removing the key is not expressible.
            return {
                ...values,
                ingredients: values.ingredients.map((line, i) => {
                    if (i !== action.index) {
                        return line;
                    }

                    const { quantityHigh: _cleared, ...rest } = line;

                    return action.value === undefined ? rest : { ...rest, quantityHigh: action.value };
                }),
            };
        case 'addStep':
            return { ...values, steps: [...values.steps, blankStep()] };

        case 'moveStep':
            return moveStep(values, action.from, action.to);

        case 'setStepTimer':
            return {
                ...values,
                steps: values.steps.map((step, i) => {
                    if (i !== action.index) {
                        return step;
                    }

                    // The omit-the-key rule, as `setDifficulty`'s: a cleared timer is no `timerSeconds` key at all.
                    const { timerSeconds: _cleared, ...rest } = step;

                    return action.seconds === undefined ? rest : { ...rest, timerSeconds: action.seconds };
                }),
            };

        case 'appendSteps':
            return action.instructions.length === 0
                ? values
                : {
                      ...values,
                      steps: [...values.steps, ...action.instructions.map((instruction) => ({ instruction }))],
                  };

        case 'setDifficulty': {
            // The omit-the-key rule: an explicit `undefined` is not the absence the schema means.
            //
            // ⚠️ Carried here from the two deleted setters, because it is the reasoning a reader needs at the
            // one surviving site and it compounds: the omit-never-undefined convention (§6) forbids the explicit
            // `undefined` outright, AND `recipeFormValuesEqual` (the discard guard) compares by
            // `JSON.stringify`, which DROPS an `undefined`-valued key — so the two spellings would compare
            // equal while being different objects.
            const { difficulty: _current, ...rest } = values;

            return action.value === undefined ? rest : { ...rest, difficulty: action.value };
        }

        case 'setMealType': {
            const { mealType: _current, ...rest } = values;

            return action.value === undefined ? rest : { ...rest, mealType: action.value };
        }

        case 'setSourceLink': {
            // Removed and re-added, never overwritten in place: the key stays LAST, which `recipeFormValuesEqual` reads.
            const { sourceLink: _current, ...rest } = values;

            return action.link === '' ? rest : { ...rest, sourceLink: action.link };
        }

        default:
            // ⛔ EXHAUSTIVENESS, checked by the compiler: an unhandled new member fails here rather than
            // falling through and silently dropping a user's edit.
            return action satisfies never;
    }
};

/**
 * Move the step at `from` to `to`, the others keeping their order. Module-private: {@link applyDraftAction}'s
 * `moveStep` is its one caller. Pure.
 *
 * @param values - The current draft.
 * @param from - The step's index.
 * @param to - The index it moves to.
 * @returns The next draft, or `values` itself when either index is out of range or they are equal.
 */
const moveStep = (values: RecipeFormValues, from: number, to: number): RecipeFormValues => {
    const { steps } = values;
    const moving = steps[from];

    if (moving === undefined || from === to || to < 0 || to >= steps.length) {
        return values;
    }

    const rest = steps.filter((_, i) => i !== from);

    return { ...values, steps: [...rest.slice(0, to), moving, ...rest.slice(to)] };
};

/**
 * Append an ingredient line a pick already RESOLVED, joining the section the cook is currently building (U27). Pure —
 * returns the next values, never mutates.
 *
 * ⛔ REPLACED `addIngredient` in U28, which appended a BLANK, UNRESOLVED line from the leaf's "+ Add
 * ingredient" button. That was a dead end in the literal sense: `validateRecipeForm` refused to advance
 * past it and `toCreateRecipeInput` dropped it on save, so the row a cook had just typed into disappeared.
 * The trailing add row (plan 002 V1 B8) commits a pick through the row editor, and this is what it appends.
 *
 * ⚠️ The inherited `groupLabel` is what keeps grouping from being eight identical typings, and moving it
 * here is a fix in its own right — U27 put it on the button, which means it sat ONLY on the path that
 * could not save, while the picker path (the one a cook actually completes) silently lost sectioning. The
 * Figma Make brief is explicit that "per-row typing is the wrong primary interaction"; since this appends
 * at the END, inheriting the LAST line's label is exactly what "name a section once, then keep adding to
 * it" means. Starting a new section stays one edit (type a different label), and an ungrouped list stays
 * ungrouped because there is nothing to inherit.
 *
 * ⛔ ONLY the section is inherited. Carrying the preparation forward would assert "finely chopped" about a
 * food the picker resolved without any such claim.
 *
 * ⛔ MODULE-PRIVATE, and deliberately so: {@link applyDraftAction} is the form's ONE entry point, and this
 * is the section-label logic that its `appendResolvedIngredient` action delegates to. Exporting it again
 * would reopen the second door the collapse closed.
 *
 * @param values - The current form values.
 * @param key - The new line's identity, minted at the edge.
 * @param line - The resolved line to append (its `ingredientId` is non-null by type).
 * @returns The next values with that line appended.
 */
const appendResolvedIngredient = (
    values: RecipeFormValues,
    key: IngredientLineKey,
    line: ResolvedRecipeFormIngredient,
): RecipeFormValues => {
    // ⛔ Through `groupLabelOf` (`./ingredientGroups.ts`), so a cleared or padded label is never propagated onto the next line — the
    // draft's spelling of "ungrouped" is the same one the fold and the wire use.
    const last = values.ingredients[values.ingredients.length - 1];
    const groupLabel = last === undefined ? undefined : groupLabelOf(last);

    return {
        ...values,
        ingredients: [
            ...values.ingredients,
            // Spread-when-present, never `groupLabel: undefined` — the §6 convention, and the
            // draft must not acquire a key the line does not have. The picker's own label wins when it has
            // one, which is why the inherited value is spread FIRST.
            // The key comes LAST so nothing spread from the line can override it.
            { ...(groupLabel === undefined ? {} : { groupLabel }), ...line, key },
        ],
    };
};

/** One ingredient line as a section renders it: the line itself, plus its index in `values.ingredients`. */
export interface RecipeIngredientSectionLine {
    /** The line. */
    readonly line: RecipeFormIngredient;
    /**
     * Its index in `values.ingredients` — NOT its position within the section.
     *
     * ⛔ This is what every edit helper takes (`updateIngredientAt`, `removeIngredientAt`) and what the
     * `Ingredient {number}` accessible labels are numbered from, so it must keep addressing the same line.
     * A section-relative index would edit the wrong row while the screen looked perfectly correct.
     */
    readonly index: number;
}

/** A run of consecutive ingredient lines sharing one section label (U27). */
export interface RecipeIngredientSection {
    /** The section heading, or ABSENT for a run of ungrouped lines — which renders with NO chrome at all. */
    readonly label?: string;
    /** The lines in this run, in stored order. */
    readonly lines: readonly RecipeIngredientSectionLine[];
}

/**
 * Fold a recipe's ingredient lines into the sections both form leaves render (U27). Pure.
 *
 * DESIGN PATTERN: pure projection. It is the ONE fold, shared by the web and native leaves, so the two
 * platforms cannot section a recipe differently.
 *
 * ⛔ BY CONSECUTIVE RUN, never by label identity. `[Dry][Wet][Dry]` is THREE sections in that order;
 * grouping by identity would pull the third line up beside the first and REORDER the recipe, which is the
 * one thing a stored order must never do. The accepted consequence is that a label used in two
 * non-adjacent runs renders twice — which is what the array says, and a cook fixes by moving the line.
 *
 * ⚠️ An UNGROUPED recipe folds to ONE section with NO label, and the leaves render no heading for an
 * unlabelled section — so a recipe that never groups looks exactly as it did before U27. Most recipes will
 * never group, and those must not look unfinished.
 *
 * @param values - The current form values.
 * @returns The sections, in stored order; empty when the recipe has no ingredient lines.
 */
export const ingredientSections = (values: RecipeFormValues): readonly RecipeIngredientSection[] =>
    values.ingredients.reduce<RecipeIngredientSection[]>((sections, line, index) => {
        const label = groupLabelOf(line);
        const previous = sections[sections.length - 1];
        const entry: RecipeIngredientSectionLine = { line, index };

        if (previous !== undefined && previous.label === label) {
            return [...sections.slice(0, -1), { ...previous, lines: [...previous.lines, entry] }];
        }

        return [...sections, { ...(label === undefined ? {} : { label }), lines: [entry] }];
    }, []);

/**
 * The text a quantity input DISPLAYS for one bound (U9). Pure — the single formatter both platform leaves
 * use, so an absent amount cannot render as an empty field on one platform and as something else on the other.
 *
 * ⛔ An absent bound renders as the EMPTY STRING. The draft spells an absent lower bound `NaN`
 * (`RecipeFormIngredient.quantity` is a required `number`), and `String(Number.NaN)` is the literal text
 * `"NaN"` — which is what a naive `String(line.quantity)` would have put inside the input.
 *
 * @param bound - The stated bound, or `undefined`/`NaN` when the line states none.
 * @returns The input's value text (`''` when no amount is stated).
 */
export const quantityInputValue = (bound: number | undefined, formatTag: string): string =>
    bound === undefined || !Number.isFinite(bound) ? '' : formatEditableNumber(bound, formatTag);

/** One selectable meal type in the picker. `value` absent = the "not stated" option (clears the field). */
export interface MealTypeOption {
    /** The meal type this option states, or absent for the "not stated" (clear) option. */
    readonly value?: RecipeMealType;
    /** The localized, accessible label shown for the option. */
    readonly label: string;
}

/**
 * The ordered meal-type picker options — the vocabulary in DAY order, then an explicit "not stated" (clear)
 * option — with their localized labels. Derived from `RECIPE_MEAL_TYPES` rather than listed a second time, so
 * a vocabulary addition cannot ship with no way to choose it. Shared by both platform leaves so the option
 * set and order cannot drift. Pure.
 *
 * @param messages - The resolved form messages for the active locale.
 * @returns The picker options in display order, with the clear option last.
 */
export const mealTypeOptions = (messages: RecipeFormMessages): MealTypeOption[] => [
    ...RECIPE_MEAL_TYPES.map((value) => ({ value, label: messages.mealTypeOptions[value] })),
    { label: messages.mealTypeNotStated },
];

/** One selectable difficulty in the picker. `value` absent = the "not stated" option (clears the field). */
export interface DifficultyOption {
    /** The difficulty this option states, or absent for the "not stated" (clear) option. */
    readonly value?: RecipeDifficulty;
    /** The localized, accessible label shown for the option. */
    readonly label: string;
}

/**
 * The ordered difficulty picker options — Easy, Medium, Hard, then an explicit "not stated" (clear) option —
 * with their localized labels. Shared by both platform leaves so the option set and order cannot drift. Pure.
 *
 * @param messages - The resolved form messages for the active locale.
 * @returns The picker options in display order.
 */
export const difficultyOptions = (messages: RecipeFormMessages): DifficultyOption[] => [
    { value: RecipeDifficulty.EASY, label: messages.difficultyEasy },
    { value: RecipeDifficulty.MEDIUM, label: messages.difficultyMedium },
    { value: RecipeDifficulty.HARD, label: messages.difficultyHard },
    { label: messages.difficultyNotStated },
];

/** A difficulty or meal-type option that STATES a value: the choice rows' options, which have no "not stated" chip. */
export interface StatedOption<T extends string> {
    readonly value: T;
    readonly label: string;
}

/**
 * The difficulty choice row's options: {@link difficultyOptions} without its "not stated" option, because nothing
 * chosen IS "not stated" and pressing the chosen one clears it (build spec §7.4). Pure.
 *
 * @param messages - The resolved form messages for the active locale.
 * @returns Easy, Medium, Hard.
 */
export const statedDifficultyOptions = (messages: RecipeFormMessages): StatedOption<RecipeDifficulty>[] =>
    difficultyOptions(messages).flatMap((option) =>
        option.value === undefined ? [] : [{ value: option.value, label: option.label }],
    );

/**
 * The meal-type choice row's options: {@link mealTypeOptions} without its "not stated" option. Pure.
 *
 * @param messages - The resolved form messages for the active locale.
 * @returns The meal types, in day order.
 */
export const statedMealTypeOptions = (messages: RecipeFormMessages): StatedOption<RecipeMealType>[] =>
    mealTypeOptions(messages).flatMap((option) =>
        option.value === undefined ? [] : [{ value: option.value, label: option.label }],
    );

/**
 * The option a choice row reported, typed back from its string, or `undefined` for a cleared choice. Pure.
 *
 * @param options - The row's options.
 * @param value - What the row reported: an option's value, or `null` when the chosen one was pressed again.
 * @returns The stated value, or `undefined` when nothing is chosen.
 */
export const statedChoice = <T extends string>(
    options: readonly StatedOption<T>[],
    value: string | null,
): T | undefined => options.find((option) => option.value === value)?.value;

/**
 * Each entry's folded name and its folded aliases, as the starts of its words: what {@link cuisineSuggestions} matches
 * against. Built once.
 */
const CUISINE_MATCH_FORMS: readonly { readonly cuisine: Cuisine; readonly names: readonly string[] }[] = CUISINES.map(
    (cuisine) => ({
        cuisine,
        names: [
            foldCuisine(cuisine),
            ...Object.entries(CUISINE_ALIASES)
                .filter(([, entry]) => entry === cuisine)
                .map(([alias]) => foldCuisine(alias)),
        ],
    }),
);

/** The folded name from each word start: `"tex mex"` → `["tex mex", "mex"]`. */
const laterWordStarts = (folded: string): readonly string[] =>
    folded
        .split(' ')
        .slice(1)
        .map((_, index, words) => words.slice(index).join(' '));

/**
 * The cuisines the Cuisine field suggests for what the cook has typed (`docs/design/uiOverhaul/cuisineField.md` §2):
 * every entry for an empty field; otherwise the entries whose folded name, or an alias's, STARTS with the folded text,
 * then those where it starts a LATER word ("mex" gives Mexican, then Tex-Mex), each run in the list's order. Matching at
 * a word start rather than anywhere is what keeps "an" from suggesting half the list. A cuisine the list does not hold
 * is never suggested away: the field keeps the text, and the host offers it as the cook's own. Shared by both platform
 * leaves, so the list and its narrowing cannot drift between them. Pure.
 *
 * @param typed - The field's text.
 * @returns The suggestions, in display order.
 */
export const cuisineSuggestions = (typed: string): readonly string[] => {
    const needle = foldCuisine(typed);

    if (needle === '') {
        return CUISINES;
    }

    const starts = CUISINE_MATCH_FORMS.filter(({ names }) => names.some((name) => name.startsWith(needle)));
    const later = CUISINE_MATCH_FORMS.filter(
        (form) =>
            !starts.includes(form) &&
            form.names.some((name) => laterWordStarts(name).some((start) => start.startsWith(needle))),
    );

    return [...starts, ...later].map(({ cuisine }) => cuisine);
};

/**
 * Parse a comma-separated text input into a trimmed, non-empty list of tokens. Pure — order-preserving;
 * empties are dropped. Retained as a general list-parsing util; the tags/dietary fields no longer use it (they
 * moved to the `ChipInput` token control — U6), which appends one chip at a time
 * via {@link addChip} instead of re-parsing a whole comma string on every keystroke.
 *
 * @param text - The raw comma-separated text.
 * @returns The list of trimmed, non-empty tokens.
 */
export const parseCommaList = (text: string): string[] =>
    text
        .split(',')
        .map((token) => token.trim())
        .filter((token) => token.length > 0);

/**
 * Append `token` (trimmed) to a chip `list`, unless it is blank or a case-insensitive duplicate of a chip
 * already present — the pure transition the `ChipInput` token control commits on
 * each entry (U6, replacing the comma-text field's whole-string re-parse). Returns a NEW array on an actual
 * add and a copy otherwise, so a caller can compare lengths to detect whether anything was added. Pure.
 *
 * @param list - The current chip list.
 * @param token - The raw text the user entered for the next chip.
 * @returns The next chip list (a copy when the token was blank or a duplicate).
 */
export const addChip = (list: readonly string[], token: string): string[] => {
    const trimmed = token.trim();

    if (trimmed === '' || list.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
        return [...list];
    }

    return [...list, trimmed];
};

/**
 * Split typed text at its commas: the finished values before the last comma, and the text still being typed. Pure.
 *
 * @param text - The field's text.
 * @returns The finished values and the rest.
 */
export const splitAtCommas = (text: string): { readonly finished: readonly string[]; readonly rest: string } => {
    const parts = text.split(',');

    return { finished: parts.slice(0, -1), rest: parts.at(-1) ?? '' };
};

/**
 * Add each of `tokens` to `values` in turn. Pure.
 *
 * @param values - The current values.
 * @param tokens - The typed values.
 * @returns The next values.
 */
export const addChips = (values: readonly string[], tokens: readonly string[]): string[] =>
    tokens.reduce<string[]>((list, token) => addChip(list, token), [...values]);

/**
 * Remove the chip at `index` from a chip `list`. Out-of-range indices are a no-op copy. Pure — the
 * `ChipInput` control's remove-chip transition (U6).
 *
 * @param list - The current chip list.
 * @param index - The zero-based chip index to remove.
 * @returns The next chip list with that chip removed.
 */
export const removeChipAt = (list: readonly string[], index: number): string[] => list.filter((_, i) => i !== index);

/**
 * The localized note a NON-CANONICAL unit carries, or `undefined` for an ordinary one (plan U25). Pure.
 *
 * DESIGN PATTERN: the same Specification-to-copy adapter {@link resolutionStatusLabel} is — ONE mapping from
 * a domain verdict to a localized string, shared by both platform leaves so they cannot mark a unit
 * differently.
 *
 * ⛔ The verdict is DERIVED here, at render, from `recipe-core`'s `classifyUnit`. It is never a persisted
 * flag and never a wire field: the unit string already carries the fact, and a stored class beside it would
 * be a second representation that can disagree with the first.
 *
 * ⛔ THREE outcomes, not two, and the third is why this is text rather than styling. A deliberate `handful`
 * must not read like a mistyped `blorp` — a colour-only mark (the Figma Make mockup's) cannot express that,
 * and it fails WCAG 1.4.1 besides. Neither note is an error: an unknown unit is ACCEPTED, never rejected.
 *
 * @param messages - The localized form copy.
 * @param unit - The unit as the cook wrote it; an absent or empty unit is a UNITLESS line, not an
 *   unrecognised one, and carries no note.
 * @returns The note, or `undefined` when the unit is canonical, a size word, or absent.
 */
export const unitClassNote = (messages: RecipeFormMessages, unit?: string): string | undefined => {
    const written = unit?.trim() ?? '';

    // ⛔ A size word (`large`, `small`, `medium`) is a measure the cook may state: the owner ruled "1 large" a fine
    // measure, and the add field's reader (`leadingMeasure.ts`) reads the same word as a unit, so two authorities must
    // not disagree. The check is HERE and not in `classifyUnit`, which feeds gram conversion and must keep answering
    // `unknown` for a word that has no weight.
    if (written === '' || isSizeWord(written)) {
        return undefined;
    }

    switch (classifyUnit(written)) {
        case 'canonical':
            return undefined;
        case 'subjective':
            return messages.ingredientUnitSubjectiveNote;
        case 'unknown':
            // ⛔ NOT while the cook is still mid-word. Classifying every keystroke flashes "Unrecognised
            // unit" after `c` and after `cu` on the way to `cup` — telling someone they are wrong while they
            // are still typing the right answer. A value that is a PREFIX of a real unit is withheld
            // judgement, not judged; the note appears once what they typed can no longer become one.
            //
            // ⚠️ Only the UNKNOWN note is deferred. A subjective unit is typed whole (`handful`, `to taste`)
            // and its note is reassurance rather than a correction, so there is nothing to soften.
            //
            // ⛔ THE PREFIX TEST FOLDS CASE AND THE CLASSIFICATION ABOVE DOES NOT, and that asymmetry is the
            // point rather than an inconsistency (U35, owner ruling 2026-08-25). `classifyUnit` is asked
            // about the spelling the cook TYPED, because `T` (tablespoon) and `t` (teaspoon) are different
            // units; `UNIT_VOCABULARY` holds only lower-case canonical forms, so asking it whether `Cup`
            // begins one has to fold, or a cook typing a capital `C` would be told "Unrecognised unit"
            // while still on their way to `Cup`. Two questions, two folds, each right for its own.
            return UNIT_VOCABULARY.some((candidate) => candidate.startsWith(written.toLowerCase()))
                ? undefined
                : messages.ingredientUnitUnknownNote;
    }
};

/**
 * The localized note an UNRESOLVED ingredient line carries, or `undefined` for a line with a food (U28).
 * Pure.
 *
 * DESIGN PATTERN: the same Specification-to-copy adapter that {@link unitClassNote} and
 * {@link resolutionStatusLabel} are — ONE mapping from a domain verdict to a localized string, shared by
 * both platform leaves so they cannot say different things about the same row.
 *
 * ⛔ THE VERDICT COMES FROM THE LINE, NOT FROM `errors`. Until U28 an unresolved row was marked only once a
 * submit attempt had populated `errors.ingredients`, so a draft restored holding one rendered as an
 * ordinary, complete-looking row — and `toCreateRecipeInput` then dropped it in silence on save. The
 * ingredient-entry brief forbids exactly that: "Do not design a row that looks complete but is silently
 * discarded." U28 removes every way to CREATE such a row; this is what keeps one that already exists
 * honest, instead of hiding it or dropping it.
 *
 * ⛔ It reads `isResolvedIngredientId` — the SAME predicate `validateRecipeForm` blocks on — rather than a
 * second `!== null` check. A leaf marking a different set of rows from the set that blocks Publish is
 * the drift one shared predicate exists to prevent, and an empty-string id is the case that separates them.
 *
 * @param messages - The resolved form messages for the active locale.
 * @param line - The ingredient line to judge.
 * @returns The note, or `undefined` when the line has resolved to a food.
 */
export const unresolvedLineNote = (messages: RecipeFormMessages, line: RecipeFormIngredient): string | undefined =>
    isResolvedIngredientId(line.ingredientId) ? undefined : messages.ingredientNoFoodNote;

/**
 * The localized label for an ingredient line's resolution status. Pure.
 *
 * @param messages - The resolved form messages for the active locale.
 * @param status - The line's resolution status.
 * @returns The localized status label.
 */
export const resolutionStatusLabel = (messages: RecipeFormMessages, status: FoodResolutionStatus): string =>
    messages[resolutionStatusWordKey(status)];
