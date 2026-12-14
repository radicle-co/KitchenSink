/**
 * @module @commise/features-recipes/form — one ingredient row's view in the field group (plan 002 V1, curated U15; the
 * UI overhaul's read row and row editor, build spec §7.5.1 and §7.5.2): what each control says, whether it is invalid
 * or busy, which control is asked to take focus, and what each action does. `useIngredientsFields` builds one per row;
 * both `RecipeIngredientsFields` leaves draw it.
 *
 * A row READS quietly: its amount, its name and preparation, its `⋯`, and a second line only when the cook must act
 * (`rowSecondLineOf`). Its fields live in the row editor (`lineEditor`), opened by the row's open control or `⋯` Edit.
 * The row's food search (Change food, Find a food, a line with no food) still turns the name into the entry field.
 *
 * The ONE row policy (`rowPresentationOf`) decides the state's remedies and its panel; `rowMenuOf` composes them with the
 * row's own and its position's `⋯` items. Everything else here is derived from the LINE at render, never stored: U28's
 * no-food note (a row restored unresolved says so before anyone presses anything, which `errors` cannot, since only a
 * submit fills it), U25's unit class (`recipe-core`'s `classifyUnit`, so the editor, the service and the leaves agree
 * on `handful`), and R9's stand-in (`namelessLineCopy.md` §6c, display only, never a field value).
 *
 * Pure: it builds handlers and calls none of them.
 *
 * @pattern Presentation Model — the row's state and commands, derived from the line and the field group's controllers
 */
import { type Locale, fillTemplate } from '@commise/i18n';
import type { ActionMenuItem } from '@commise/ui/action-menu';

import { isStandInName, lineAmountName } from '../detail/lineName.js';
import { formatAmount, isLineNeedsReview, lineSummary, lineTailOf } from '../detail/model.js';
import type { LineCommitTarget } from '../hooks/lineCommit.js';
import type { IngredientRowEditor } from '../hooks/useIngredientRowEditor.js';
import { controlName } from '../format/cookAmount.js';
import type { RecipeMessages } from '../messages.js';
import {
    ingredientAmountNoteId,
    ingredientEntryDescribedBy,
    ingredientQuantityDescribedBy,
    ingredientsErrorId,
    ingredientUnitNoteId,
    ingredientCountedAsId,
} from './fieldErrorIds.js';
import { ingredientEditorFieldId, type IngredientEditorField } from './fieldIds.js';
import { canMoveIngredient, groupLabelOf } from './ingredientGroups.js';
import type { LineFieldsMemento } from './lineFieldsMemento.js';
import type { IngredientLineKey } from './lineKey.js';
import type { LookupRetry } from './ingredientStatus.js';
import { panelBodyOf, type RowPanelBody } from './ingredientRowPanel.js';
import {
    detailsEntryOf,
    namesAFood,
    rowPresentationOf,
    rowVariantParts,
    type IngredientRowAction,
    type IngredientRowPresentation,
} from './ingredientRowPolicy.js';
import type { RecipeFormMessages } from './messages.js';
import { nutritionPanelOf, rowFiguresOf, rowHasVariantsOf } from './nutritionPanel.js';
import type { IngredientNutrition } from './nutritionLookup.js';
import { readAmountField } from './leadingMeasure.js';
import { quantityInputValue, unitClassNote, unresolvedLineNote } from './props.js';
import { draftQuantity, draftQuantityVerdict } from './quantity.js';
import { removalFocusTarget } from './removalFocusTarget.js';
import { rowBusyText, rowPendingSentence, type RowCommitCopy } from './rowCommitMessage.js';
import type { RowEntryFieldInput } from './rowEntryField.js';
import { privateFoodRowIndexes } from './privateFoodLines.js';
import { rowMenuOf, type RowMenuAction } from './rowMenu.js';
import { rowSecondLineOf } from './rowSecondLine.js';
import { shortlistSettledAt, type ShortlistPanelProps } from './shortlistPanel.model.js';
import { unitSuggestionsOf } from './unitSuggestions.js';
import { NO_FOCUS, type ControlFocus } from '../common/controlFocus.js';
import type { RowFocus } from './useRowFocus.js';
import type { RecipeFormErrors } from './validate.js';
import type { RecipeFormIngredient, RecipeFormValues } from './values.js';

/**
 * The name of a row's open control: "Edit" and the row as it reads (amount, name), then the preparation after a comma
 * when the line has one. One builder for both platforms' leaves, so the name cannot drift from what the row shows. Pure.
 *
 * @param m - The field group's copy.
 * @param item - The amount and the food, as the row reads them.
 * @param prep - The line's trimmed preparation, if any.
 * @returns The accessible name.
 */
export function rowOpenLabelOf(m: RecipeFormMessages, item: string, prep: string | undefined): string {
    return prep === undefined || prep === ''
        ? fillTemplate(m.rowOpenLabel, { item })
        : fillTemplate(m.rowOpenLabelWithPrep, { item, prep });
}

/** What every row's view is derived from: the field group's props, its controllers and its copy. */
export interface IngredientRowContext {
    readonly values: RecipeFormValues;
    readonly errors: RecipeFormErrors | undefined;
    readonly nutrition: IngredientNutrition;
    readonly lookupRetry: LookupRetry;
    readonly rowEditor: IngredientRowEditor;
    readonly focus: RowFocus;
    readonly m: RecipeFormMessages;
    readonly shared: Pick<RecipeMessages, 'ingredientLineName' | 'ingredientDetails'>;
    readonly locale: Locale;
    readonly commitCopy: RowCommitCopy;
    /** The failure line a settled pick shows at `target`, unless the cook has moved past it. */
    readonly failureOf: (target: LineCommitTarget) => string | undefined;
    /**
     * The failure at `target` to say as an alert: {@link failureOf}, only when it settled after the field group mounted
     * (`docs/design/rowEditorOpenDecisions.md` E2). An alert reports an event; a failure found on return is a state.
     */
    readonly alertOf: (target: LineCommitTarget) => string | undefined;
    /** The cook moved past the settled failure: new text, Change food again, Cancel. */
    readonly moveOn: () => void;
    /** Which row's editor is open, and the editor's own view state (`useIngredientsFields`). */
    readonly lineEditor: LineEditorState;
    /** Open the Food details sheet for a row (`⋯` Food details). */
    readonly openFoodDetails: (key: IngredientLineKey) => void;
    /** Open the Move to group sheet for a row (`⋯` Move to group…). */
    readonly openMoveToGroup: (key: IngredientLineKey) => void;
    /** How many named groups the list has: its lines' and the cook's new, empty ones. */
    readonly groupCount: number;
    /** Open a food's page (`⋯` Open food); absent when the host offers none. */
    readonly openFood?: (foodId: string) => void;
    /** The cook's original line by key, from the server read; display only, never part of the draft. */
    readonly originalLines?: ReadonlyMap<IngredientLineKey, string>;
    /**
     * Name a field to the screen's scroll host, which shows it and moves the screen-reader cursor to it, as a refused
     * Publish does. Answers whether the host found the field. Absent when the screen has no host: a refused Done then
     * asks the field for focus, and so it does when the host did not find the field.
     */
    readonly nameField?: (id: string) => boolean;
}

/**
 * The row editor's view state, held by the field group: one editor open at a time (build spec §7.5.2), which rows
 * have their range shown before it has an upper bound, and whether the open editor shows its food's details.
 */
export interface LineEditorState {
    readonly openKey: IngredientLineKey | undefined;
    /** Open a row's editor; another open one closes, keeping its values (they are the draft's already). */
    readonly open: (key: IngredientLineKey) => void;
    readonly close: () => void;
    /**
     * What the open editor's Cancel puts back: the line as it was when this row's editor opened, and whether its range was
     * shown then. `undefined` for a row whose editor is not open. Dropped by `close`, so Change (which closes) keeps the
     * food it picks.
     */
    readonly restorePoint: (
        key: IngredientLineKey,
    ) => { readonly memento: LineFieldsMemento; readonly rangeShown: boolean } | undefined;
    /** "+ Add a range" was pressed on this row, before it holds an upper bound. */
    readonly rangeShown: (key: IngredientLineKey) => boolean;
    readonly showRange: (key: IngredientLineKey) => void;
    readonly hideRange: (key: IngredientLineKey) => void;
    /** The open editor shows its food's details. */
    readonly detailsOpen: boolean;
    readonly toggleDetails: () => void;
    /**
     * The text the cook typed in one bound of the Amount field while the editor is open; `undefined` once it closes. The
     * field shows it while it states the draft's amount ("1." on the way to "1.5") or states none the draft could hold.
     */
    readonly amountText: (key: IngredientLineKey, bound: AmountBound) => string | undefined;
    readonly setAmountText: (key: IngredientLineKey, bound: AmountBound, text: string) => void;
    /** Forget one bound's typed text, so the field shows the draft's amount in the region's form (the cook left the field). */
    readonly clearAmountText: (key: IngredientLineKey, bound: AmountBound) => void;
}

/** One bound of the Amount field. */
export type AmountBound = 'low' | 'high';

/** The names of the row's `⋯` and of the close controls of what it and the attention line open. */
export interface IngredientRowLabels {
    /** The close control of the row's panel (the attention line's, or Food details'). */
    readonly panelClose: string;
    readonly actionsTrigger: string;
    readonly actionsClose: string;
}

/** What describes each of the row editor's amount and unit fields: the ids of the notes and errors about them. */
export interface IngredientRowDescriptions {
    readonly quantity: string | undefined;
    readonly quantityHigh: string | undefined;
    readonly unit: string | undefined;
}

/** The row's field edits, each taking the field's text. No group: groups are set at the section level (§7.5.2). */
export interface IngredientRowEdits {
    readonly quantityLow: (text: string) => void;
    readonly quantityHigh: (text: string) => void;
    readonly unit: (text: string) => void;
    readonly preparation: (text: string) => void;
    readonly displayText: (text: string) => void;
    readonly note: (text: string) => void;
}

/** A read row's second line, worded (`rowSecondLineOf`). */
/** What the row says of a private food. */
export type RowPrivateFoodView =
    { readonly kind: 'attention'; readonly text: string } | { readonly kind: 'badge'; readonly text: string };

export type RowSecondLineView =
    | { readonly kind: 'none' }
    | { readonly kind: 'working'; readonly text: string }
    | {
          readonly kind: 'attention';
          readonly text: string;
          /** The control's name: its words, then the food (SC 2.5.3). */
          readonly label: string;
          /** The row's panel, or the food search for a line with no food. */
          readonly opens: 'panel' | 'entry';
      };

/** The row editor (build spec §7.5.2), as both frames draw it: the phone sheet and the inline panel. */
export interface RowLineEditorView {
    /** The phone sheet's title: the row's food. */
    readonly title: string;
    readonly closeLabel: string;
    /**
     * Present when the line needs review: the editor opens with the notice, and Change is the secondary action. The
     * cook's own line, shown verbatim in the notice, lives INSIDE it, so an original without the notice cannot be built.
     */
    readonly reviewNotice?: { readonly originalLine?: string };
    /** The notice's focus request: a level the notice group takes while the editor is open (an arrival at the line). */
    readonly noticeFocus?: ControlFocus;
    /** The lower bound's focus request: a Done refused for an unreadable amount lands on the first field the cook must fix. */
    readonly amountFocus: ControlFocus;
    /** The upper bound's, for the same refusal when only it is unreadable. */
    readonly amountHighFocus: ControlFocus;
    /** The food as one line: its name, and its calories per 100 g when food publishes them. */
    readonly food: string;
    readonly ids: Readonly<Record<IngredientEditorField, string>>;
    /** The amount fields' text: empty for no amount, never "0" or "NaN" (R40). */
    readonly amountLow: string;
    readonly amountHigh: string;
    readonly rangeShown: boolean;
    /** The submit refused the pair, or a bound holds text that states no amount. */
    readonly amountInvalid: boolean;
    /** "Check the amount", while a bound holds text that states no amount; each bound is described by it. */
    readonly amountNote: { readonly id: string; readonly text: string } | undefined;
    readonly unit: string;
    /** "Name on the recipe": the line's `displayText` as typed; empty shows the matched food's name. */
    readonly displayText: string;
    /** The Name field's placeholder: the matched food's name, which an empty field shows. */
    readonly displayTextPlaceholder: string;
    /** "Note": the line's `note` as typed. */
    readonly note: string;
    readonly unitSuggestions: readonly string[];
    /** U25: the unit is not one the vocabulary knows; text that describes the field, never an invalid mark. */
    readonly unitNote: string | undefined;
    readonly prep: string;
    readonly describedBy: IngredientRowDescriptions;
    /** The food's details can be shown (the row is quiet and food has something to say). */
    readonly detailsOffered: boolean;
    readonly detailsOpen: boolean;
    readonly onAmountLow: (text: string) => void;
    readonly onAmountHigh: (text: string) => void;
    /** The cook left the lower bound: a text the field read gives way to the amount, shown in the region's form. */
    readonly onAmountLowBlur: () => void;
    /** The cook left the upper bound, as {@link onAmountLowBlur}. */
    readonly onAmountHighBlur: () => void;
    readonly onAddRange: () => void;
    readonly onRemoveRange: () => void;
    readonly onUnit: (text: string) => void;
    readonly onPrep: (text: string) => void;
    readonly onDisplayText: (text: string) => void;
    readonly onNote: (text: string) => void;
    /** Change, beside the food; absent where the row's state forbids it (a shortlist row's panel is the remedy). */
    readonly onChangeFood: (() => void) | undefined;
    readonly onToggleDetails: () => void;
    /** Done or Escape: the editor closes, keeping what was edited, and focus returns to the row. */
    readonly onDone: () => void;
    /** Cancel: what the editor edited is put back, the editor closes, and focus returns to the row. */
    readonly onCancel: () => void;
}

/** One row, as both leaves draw it. */
export interface IngredientRowView {
    readonly line: RecipeFormIngredient;
    readonly index: number;
    /** The row's 1-based number, which names its controls. */
    readonly number: number;
    readonly presentation: IngredientRowPresentation;
    /** Slot 1's panel body. */
    readonly body: RowPanelBody;
    /** The read withheld the line's name: its stand-in shows in the name's place (plan 002 R9). */
    readonly standIn: boolean;
    readonly displayName: string;
    /**
     * The food the glyph and `⋮` name. A stand-in names nothing, so it carries the amount too, or a list of private
     * rows is a list of identical "About Private ingredient" buttons (namelessLineCopy §7, 1.1.1/2.5.3).
     */
    readonly triggerFood: string;
    /** A variant-bound line's parts, from its own binding, so a retired variant still shows them (§S1). */
    readonly variantParts: readonly [string, ...string[]] | undefined;
    readonly changing: boolean;
    /** The amount's text ("2–2.5 kg"); `''` for no amount, never an invented "1" (F5). */
    readonly amountText: string;
    /** The note after the name ("9 inch", with a no-break space inside), or `undefined` when there is none. */
    readonly noteText: string | undefined;
    /** The preparation after the note, or `undefined` when there is none. */
    readonly prepText: string | undefined;
    /**
     * "Counted as {food}": the row's quiet second line when it shows the cook's own words. `undefined` when the row shows
     * the food's name, and whenever an attention, working, failure or pending line takes the slot.
     */
    readonly countedAs: string | undefined;
    /** The id of the {@link countedAs} line, which describes the open control. */
    readonly countedAsId: string;
    /** The open control's name: "Edit {amount} {food}" (§7.5.1). */
    readonly openLabel: string;
    /** The second line: none for a healthy row (§7.5.1). */
    readonly secondLine: RowSecondLineView;
    /**
     * A private food: in a PUBLIC recipe an attention line ("Private food. A public recipe can't use it."), in a private one a
     * quiet badge. It is not the second line, which is a control: this one is read and opens nothing (private foods spec D3).
     */
    readonly privateFood: RowPrivateFoodView | undefined;
    /** U9: the submit refused this row's amounts; the list's error says the rule. */
    readonly amountInvalidNote: string | undefined;
    /** The row's food search is open: the name is the entry field (Change food, Find a food, no food). */
    readonly inEntry: boolean;
    /** "You wrote: “…”", a caption above the food search while Change is open on a line that needs review. */
    readonly youWroteInline: string | undefined;
    /** This row's editor is open. */
    readonly editorOpen: boolean;
    readonly lineEditor: RowLineEditorView;
    /**
     * U28: the row names no food. Shown as TEXT beside the row, never a colour on it (WCAG 1.4.1, and a colour cannot
     * name the remedy), as a standing note rather than an alert, so a list of eight does not shout eight times.
     */
    readonly noFoodNote: string | undefined;
    /**
     * U25: the unit is not one the vocabulary knows. TEXT, not colour (WCAG 1.4.1), which also tells a deliberate
     * `handful` from a mistyped `blorp`; it describes the field and never marks it invalid.
     */
    readonly unitNote: string | undefined;
    /** Both bounds carry the mark: the invalid thing is the PAIR, and either half may be the correct one. */
    readonly quantityInvalid: boolean;
    readonly describedBy: IngredientRowDescriptions;
    /** Text a save or Next refused, said on its row in the row's own words (§4b, item 4, R7). */
    readonly pendingText: string | undefined;
    /** A pick on this row that did not take: shown on the row, said assertively by the field. */
    readonly failure: string | undefined;
    /** What a pick in flight on this row is doing (§S13 P11). */
    readonly busyText: string | undefined;
    /** A pick on this row runs: its other actions do nothing ("Busy and disabled", rule 2). */
    readonly busy: boolean;
    /** A Try again for the row's failed lookup runs. */
    readonly retrying: boolean;
    readonly labels: IngredientRowLabels;
    /** The entry combobox's input (`rowEntryFieldOf`), for a row whose name is in entry mode. */
    readonly entryField: RowEntryFieldInput;
    /** The `⋯` items (`rowMenuOf`), without the destructive one. */
    readonly actions: readonly ActionMenuItem[];
    /** The `⋯`'s destructive item (Remove), which the menu draws last, after a divider. */
    readonly destructiveAction: ActionMenuItem | undefined;
    readonly openFocus: ControlFocus;
    readonly actionsFocus: ControlFocus;
    /** Rows 6 and 7's panel props, closing the glyph's panel with `close`. */
    readonly shortlist: (close: () => void) => ShortlistPanelProps;
    readonly onRemove: () => void;
    readonly onRetryLookup: () => void;
    /** The open control: open this row's editor. */
    readonly onOpen: () => void;
    /** Start the row's food search (a line with no food's attention line, Find a food, Change food, Change). */
    readonly onBeginEntry: () => void;
    /** Leave the entry without a pick: the field puts back what the line holds, and focus returns to the row. */
    readonly onLeaveEntry: () => void;
    /** Focus left the row: a row in Change food with nothing new typed ends it (item 4). */
    readonly onFocusLeft: () => void;
    readonly edit: IngredientRowEdits;
}

/** The row's notes and invalid marks, from the line alone (and, for the pair, the submit's error). Pure. */
const rowMarksOf = (line: RecipeFormIngredient, index: number, ctx: IngredientRowContext) => {
    const noFoodNote = unresolvedLineNote(ctx.m, line);
    const standIn = isStandInName(line);
    const quantityInvalid =
        ctx.errors?.ingredients === 'ingredientsQuantityInvalid' && draftQuantityVerdict(line) === 'invalid';
    const unitNote = unitClassNote(ctx.m, line.unit);

    return {
        noFoodNote,
        standIn,
        quantityInvalid,
        unitNote,
        describedBy: {
            quantity: ingredientQuantityDescribedBy(index, standIn, quantityInvalid),
            quantityHigh: quantityInvalid ? ingredientsErrorId : undefined,
            unit: unitNote === undefined ? undefined : ingredientUnitNoteId(index),
        },
    };
};

/**
 * The `⋯`'s and the panel close's names: a variant-bound row names its parts after the food, so two rows on one root
 * differ (item 6). Pure.
 */
const rowLabelsOf = (
    m: RecipeFormMessages,
    parts: readonly string[] | undefined,
    triggerFood: string,
    displayName: string,
): IngredientRowLabels => {
    const partsLabel = parts?.join(', ');
    const labelled = (plain: string, withDetails: string, food: string): string =>
        partsLabel === undefined
            ? fillTemplate(plain, { food })
            : fillTemplate(withDetails, { food, parts: partsLabel });

    return {
        panelClose: labelled(
            m.ingredientStatusPanelCloseLabel,
            m.ingredientStatusPanelCloseLabelWithDetails,
            displayName,
        ),
        actionsTrigger: labelled(m.ingredientActionsMenuLabel, m.ingredientActionsMenuLabelWithDetails, triggerFood),
        actionsClose: labelled(
            m.ingredientActionsMenuCloseLabel,
            m.ingredientActionsMenuCloseLabelWithDetails,
            triggerFood,
        ),
    };
};

/**
 * The row's field edits, each the editor's own draft transition (`rowEditor.dispatch`), so it meets the draft as it is
 * when it runs rather than as this render saw it. An amount bound keeps the cook's text (`LineEditorState.amountText`)
 * and states only what `readAmountField` reads: text it cannot read changes nothing in the draft. Pure.
 */
const rowEditsOf = (line: RecipeFormIngredient, index: number, ctx: IngredientRowContext): IngredientRowEdits => {
    const { dispatch } = ctx.rowEditor;

    const amount = (bound: AmountBound, text: string): void => {
        ctx.lineEditor.setAmountText(line.key, bound, text);
        const reading = readAmountField(text, ctx.locale);

        if (reading.kind === 'unreadable') {
            return;
        }

        const value = reading.kind === 'amount' ? reading.value : undefined;

        dispatch(
            bound === 'low'
                ? { kind: 'setIngredientQuantityLow', index, value }
                : { kind: 'setIngredientQuantityHigh', index, value },
        );
    };

    return {
        quantityLow: (text) => amount('low', text),
        quantityHigh: (text) => amount('high', text),
        unit: (text) => dispatch({ kind: 'updateIngredientAt', index, patch: { unit: text } }),
        preparation: (text) => dispatch({ kind: 'updateIngredientAt', index, patch: { preparation: text } }),
        displayText: (text) => dispatch({ kind: 'updateIngredientAt', index, patch: { displayText: text } }),
        note: (text) => dispatch({ kind: 'updateIngredientAt', index, patch: { note: text } }),
    };
};

/** What one of the `⋯`'s items does on this row. */
interface RowActionTarget {
    readonly line: RecipeFormIngredient;
    readonly target: LineCommitTarget & { readonly kind: 'line' };
    readonly displayName: string;
    readonly onRemove: () => void;
    readonly onBeginEntry: () => void;
}

/**
 * The `⋯`: its items in `rowMenuOf`'s order, with Remove taken out as the menu's destructive item. Pure.
 *
 * @param actions - The row's `⋯` items.
 * @param itemOf - Builds one menu item.
 * @returns The menu's actions and its destructive one.
 */
const menuOf = (
    actions: readonly RowMenuAction[],
    itemOf: (action: RowMenuAction) => ActionMenuItem,
): Pick<IngredientRowView, 'actions' | 'destructiveAction'> => ({
    actions: actions.filter((action) => action !== 'remove').map(itemOf),
    destructiveAction: actions.includes('remove') ? itemOf('remove') : undefined,
});

/** One of the `⋯`'s items. Pure. */
const actionItemOf = (action: RowMenuAction, row: RowActionTarget, ctx: IngredientRowContext): ActionMenuItem => {
    const { m, rowEditor, focus } = ctx;
    const { line, target } = row;

    const move = (direction: 'up' | 'down'): void => {
        ctx.rowEditor.dispatch({ kind: 'moveIngredient', key: line.key, direction });
        // The row moved under the `⋯`: focus stays on it, wherever it went (native moves its cursor explicitly).
        focus.request(line.key, 'actions');
    };

    switch (action) {
        case 'edit':
            return { id: action, label: m.rowEdit, onSelect: () => ctx.lineEditor.open(line.key) };
        case 'foodDetails':
            return { id: action, label: m.rowFoodDetails, onSelect: () => ctx.openFoodDetails(line.key) };
        case 'openFood':
            return {
                id: action,
                label: m.rowOpenFood,
                onSelect: () => {
                    if (line.foodId !== undefined) {
                        ctx.openFood?.(line.foodId);
                    }
                },
            };
        case 'moveToGroup':
            return { id: action, label: m.rowMoveToGroup, onSelect: () => ctx.openMoveToGroup(line.key) };
        case 'moveUp':
            return { id: action, label: m.rowMoveUp, onSelect: () => move('up') };
        case 'moveDown':
            return { id: action, label: m.rowMoveDown, onSelect: () => move('down') };
        case 'changeFood':
            return { id: action, label: m.statusActionChangeFood, onSelect: row.onBeginEntry };
        case 'findFood':
            // The quiet row has no field of its own: Find a food opens its food search on the cook's own words.
            return { id: action, label: m.statusActionFindFood, onSelect: row.onBeginEntry };
        case 'createOwnFood':
            return {
                id: action,
                label: m.createCustomFoodIconLabel,
                // §5a: the form shows the name it will create, the text the cook typed or the line's own.
                onSelect: () => rowEditor.authoredFood.open(rowEditor.entry.textOf(target).trim(), target),
            };
        case 'addDetails':
        case 'editDetails':
            return {
                id: action,
                label:
                    action === 'addDetails'
                        ? ctx.shared.ingredientDetails.actionAdd
                        : ctx.shared.ingredientDetails.actionEdit,
                onSelect: () => {
                    // The policy offers these only on a line bound to a root (its own, or its variant's).
                    if (line.foodId === undefined) {
                        return;
                    }

                    rowEditor.details.open({
                        key: line.key,
                        rootId: line.foodId,
                        foodName: row.displayName,
                        entry: detailsEntryOf(action, line.variant),
                    });
                },
            };
        case 'remove':
            return { id: action, label: m.statusActionRemove, onSelect: row.onRemove };
    }
};

/** The `⋯` items the row's state and position allow (`rowMenuOf`). Pure. */
const rowMenuActionsOf = (
    line: RecipeFormIngredient,
    presentation: IngredientRowPresentation,
    foodDetails: boolean,
    ctx: IngredientRowContext,
): readonly RowMenuAction[] => {
    const { slot2 } = presentation;

    return rowMenuOf(slot2.kind === 'menu' ? slot2.actions : [slot2.action], {
        foodDetails,
        openFood: line.foodVisibility === 'private' && line.foodId !== undefined && ctx.openFood !== undefined,
        canMoveUp: canMoveIngredient(ctx.values, line.key, 'up'),
        canMoveDown: canMoveIngredient(ctx.values, line.key, 'down'),
        canMoveToGroup: ctx.groupCount > 0 || groupLabelOf(line) !== undefined,
    });
};

/** The food as the row editor names it: with its calories per 100 g when food publishes them. Pure. */
const editorFoodLine = (line: RecipeFormIngredient, foodName: string, ctx: IngredientRowContext): string => {
    const panel = nutritionPanelOf(line, ctx.nutrition.lookup);
    const calories = panel.kind === 'figures' ? panel.figures.calories : undefined;

    return calories === undefined
        ? foodName
        : fillTemplate(ctx.m.rowFoodCalories, {
              food: foodName,
              cal: new Intl.NumberFormat(ctx.locale, { maximumFractionDigits: 0 }).format(calories),
          });
};

/** What the row editor's view is built from, beyond the context. */
interface LineEditorInput {
    readonly line: RecipeFormIngredient;
    readonly index: number;
    readonly displayName: string;
    /** The matched food's name, which the cook's own words (`displayText`) do not replace. */
    readonly foodName: string;
    readonly marks: ReturnType<typeof rowMarksOf>;
    readonly detailsOffered: boolean;
    readonly onChangeFood: (() => void) | undefined;
    /** The cook's original line for this line, when the server sent one (whether or not it needs review). */
    readonly originalLine: string | undefined;
    readonly noticeFocus: ControlFocus;
    readonly amountFocus: ControlFocus;
}

/** What one bound of the Amount field shows, and whether its text states no amount. */
interface AmountFieldView {
    readonly text: string;
    readonly unreadable: boolean;
}

/**
 * One bound of the Amount field: the cook's own text while it states the draft's bound, or states no amount at all
 * (marked, so the cook can fix it); the draft's bound once the draft has moved past the text. Pure.
 */
const amountFieldOf = (bound: number | undefined, typed: string | undefined, formatTag: string): AmountFieldView => {
    const drafted = quantityInputValue(bound, formatTag);

    if (typed === undefined) {
        return { text: drafted, unreadable: false };
    }

    const reading = readAmountField(typed, formatTag);

    switch (reading.kind) {
        case 'unreadable':
            return { text: typed, unreadable: true };
        case 'blank':
            return { text: drafted === '' ? typed : drafted, unreadable: false };
        case 'amount':
            return { text: reading.value === bound ? typed : drafted, unreadable: false };
    }
};

/** A description list with `id` added. Pure. */
const describedWith = (ids: string | undefined, id: string | undefined): string | undefined =>
    id === undefined ? ids : [ids, id].filter((each) => each !== undefined).join(' ');

/** "You wrote: …" above the food search, while Change is open on a line that needs review and the original is known. Pure. */
const youWroteInlineOf = (
    line: RecipeFormIngredient,
    changing: boolean,
    ctx: IngredientRowContext,
): string | undefined => {
    const original = ctx.originalLines?.get(line.key);

    return changing && isLineNeedsReview(line) && original !== undefined
        ? fillTemplate(ctx.m.rowYouWroteInline, { line: original })
        : undefined;
};

/** The row editor's view (build spec §7.5.2). Pure: its handlers run only when a control calls them. */
const lineEditorOf = (input: LineEditorInput, ctx: IngredientRowContext): RowLineEditorView => {
    const { line, index, displayName, foodName, marks } = input;
    const { m, lineEditor, focus } = ctx;
    const edit = rowEditsOf(line, index, ctx);
    const unit = line.unit ?? '';
    const rangeShown = line.quantityHigh !== undefined || lineEditor.rangeShown(line.key);
    const low = amountFieldOf(line.quantity, lineEditor.amountText(line.key, 'low'), ctx.locale);
    const high = amountFieldOf(line.quantityHigh, lineEditor.amountText(line.key, 'high'), ctx.locale);

    // Leaving a field shows a plain number back in the region's form ("1,5" typed in en-US shows 1.5), so the cook sees
    // what was saved. A fraction stays as typed, and so does text the field could not read, marked, so the cook sees
    // what is wrong.
    const showBack = (bound: AmountBound): void => {
        const typed = lineEditor.amountText(line.key, bound);

        if (typed !== undefined) {
            const reading = readAmountField(typed, ctx.locale);

            if (reading.kind === 'amount' && reading.via === 'locale') {
                lineEditor.clearAmountText(line.key, bound);
            }
        }
    };

    const unreadable = low.unreadable || (rangeShown && high.unreadable);
    // A refused Done points at the first marked field: the lower bound, unless only the upper one cannot be read.
    const lowTakesFocus = low.unreadable || !(rangeShown && high.unreadable);
    const amountNote = unreadable ? { id: ingredientAmountNoteId(line.key), text: m.rowAmountInvalid } : undefined;

    const needsReview = isLineNeedsReview(line);

    return {
        title: displayName,
        noticeFocus: input.noticeFocus,
        amountFocus: lowTakesFocus ? input.amountFocus : NO_FOCUS,
        amountHighFocus: lowTakesFocus ? NO_FOCUS : input.amountFocus,
        closeLabel: fillTemplate(m.rowEditorClose, { food: displayName }),
        ...(needsReview
            ? { reviewNotice: input.originalLine === undefined ? {} : { originalLine: input.originalLine } }
            : {}),
        food: editorFoodLine(line, foodName, ctx),
        ids: {
            amount: ingredientEditorFieldId(line.key, 'amount'),
            amountHigh: ingredientEditorFieldId(line.key, 'amountHigh'),
            unit: ingredientEditorFieldId(line.key, 'unit'),
            displayText: ingredientEditorFieldId(line.key, 'displayText'),
            note: ingredientEditorFieldId(line.key, 'note'),
            prep: ingredientEditorFieldId(line.key, 'prep'),
        },
        amountLow: low.text,
        amountHigh: high.text,
        rangeShown,
        amountInvalid: marks.quantityInvalid || unreadable,
        amountNote,
        unit,
        unitSuggestions: unitSuggestionsOf(unit),
        unitNote: marks.unitNote,
        displayText: line.displayText ?? '',
        displayTextPlaceholder: foodName,
        note: line.note ?? '',
        prep: line.preparation ?? '',
        describedBy: {
            ...marks.describedBy,
            quantity: describedWith(marks.describedBy.quantity, amountNote?.id),
            quantityHigh: describedWith(marks.describedBy.quantityHigh, amountNote?.id),
        },
        detailsOffered: input.detailsOffered,
        detailsOpen: input.detailsOffered && lineEditor.detailsOpen,
        onAmountLow: edit.quantityLow,
        onAmountLowBlur: () => {
            showBack('low');
        },
        onAmountHighBlur: () => {
            showBack('high');
        },
        // Typing in the upper bound keeps it shown: emptying it mid-edit must not take the field away.
        onAmountHigh: (text) => {
            lineEditor.showRange(line.key);
            edit.quantityHigh(text);
        },
        onAddRange: () => lineEditor.showRange(line.key),
        onRemoveRange: () => {
            edit.quantityHigh('');
            lineEditor.hideRange(line.key);
        },
        onUnit: edit.unit,
        onPrep: edit.preparation,
        onDisplayText: edit.displayText,
        onNote: edit.note,
        onChangeFood: input.onChangeFood,
        onToggleDetails: lineEditor.toggleDetails,
        // An amount that cannot be read keeps the editor open: Done would store the last readable prefix of what the cook
        // typed (a 1000x-shrunk "1,234" on the way to "1,234.5"). The marked field is named to the screen's scroll host,
        // which shows it with its message (in the phone sheet it also puts the keyboard away); a screen with no host, or
        // one that does not find the field, asks the field for focus.
        onDone: () => {
            if (unreadable) {
                const fieldId = ingredientEditorFieldId(line.key, lowTakesFocus ? 'amount' : 'amountHigh');

                if (ctx.nameField === undefined || !ctx.nameField(fieldId)) {
                    focus.request(line.key, 'amount');
                }

                return;
            }

            lineEditor.close();
            focus.request(line.key, 'open');
        },
        onCancel: () => {
            const point = lineEditor.restorePoint(line.key);

            if (point !== undefined) {
                ctx.rowEditor.dispatch({ kind: 'restoreIngredientFields', key: line.key, memento: point.memento });
                // The range was a view state of its own: put it back as it was, then close (which drops the typed amount text).
                (point.rangeShown ? lineEditor.showRange : lineEditor.hideRange)(line.key);
            }

            lineEditor.close();
            focus.request(line.key, 'open');
        },
    };
};

/** What the row says of a private food: attention in a public recipe, a badge in a private one. Pure. */
const privateFoodViewOf = (
    line: RecipeFormIngredient,
    index: number,
    ctx: IngredientRowContext,
): RowPrivateFoodView | undefined => {
    if (line.foodVisibility !== 'private') {
        return undefined;
    }

    return privateFoodRowIndexes(ctx.values).includes(index)
        ? { kind: 'attention', text: ctx.m.rowPrivateFoodInPublic }
        : { kind: 'badge', text: ctx.m.rowPrivateFoodBadge };
};

/** The second line, worded. Pure. */
const secondLineViewOf = (
    line: RecipeFormIngredient,
    inEntry: boolean,
    retrying: boolean,
    triggerFood: string,
    m: RecipeFormMessages,
): RowSecondLineView => {
    const second = inEntry ? ({ kind: 'none' } as const) : rowSecondLineOf(line, retrying);

    switch (second.kind) {
        case 'none':
            return second;
        case 'working':
            return { kind: 'working', text: m[second.text] };
        case 'attention':
            return {
                kind: 'attention',
                text: m[second.text],
                label: fillTemplate(m.rowAttentionLabel, { state: m[second.text], food: triggerFood }),
                opens: second.opens,
            };
    }
};

/**
 * The row's quiet "Counted as {food}" line, or "Not counted" for a stand-in row that holds the cook's words. Pure.
 *
 * @param facts - Whether the row shows the cook's words, whether it is a stand-in holding them, whether the slot is free.
 * @param m - The form's copy.
 * @returns The line, or `undefined` when the slot stays empty.
 */
const countedAsLineOf = (
    facts: {
        readonly writtenWords: boolean;
        readonly standInWords: boolean;
        readonly quiet: boolean;
        readonly foodName: string;
    },
    m: RecipeFormMessages,
): string | undefined => {
    if (!facts.quiet) {
        return undefined;
    }

    if (facts.standInWords) {
        return m.rowNotCounted;
    }

    return facts.writtenWords && facts.foodName !== ''
        ? fillTemplate(m.rowCountedAs, { food: facts.foodName })
        : undefined;
};

/**
 * One row's view.
 *
 * @param line - The line.
 * @param index - Its position in the draft.
 * @param ctx - The field group's props, controllers and copy.
 * @returns The row's view. Pure: its handlers run only when a control calls them.
 */
export const ingredientRowViewOf = (
    line: RecipeFormIngredient,
    index: number,
    ctx: IngredientRowContext,
): IngredientRowView => {
    const { m, rowEditor, focus, lookupRetry } = ctx;
    const { entry } = rowEditor;
    const number = index + 1;
    const target = { kind: 'line', key: line.key } as const satisfies LineCommitTarget;
    const marks = rowMarksOf(line, index, ctx);
    const changing = entry.changing.has(line.key);
    // A row with no food searches to FIND one: its copy and its Cancel never say a food is kept.
    const changingFood = changing && namesAFood(line);
    const facts = {
        figures: rowFiguresOf(line, ctx.nutrition.lookup),
        hasVariants: rowHasVariantsOf(line, ctx.nutrition.lookup),
    };
    const presentation = rowPresentationOf(line, { ...facts, changing });
    const body = panelBodyOf(presentation.panel, presentation.standIn);
    const variantParts = rowVariantParts(line);
    const inFlight = rowEditor.pickInFlight(target);
    const busy = inFlight !== undefined;
    const retrying = line.ingredientId !== null && lookupRetry.retrying.has(line.ingredientId);
    const quantity = draftQuantity(line);
    // D21: a count of one reads in the singular. DISPLAY only; `line` keeps the name as stored.
    const foodName = lineAmountName(
        { ...line, displayText: undefined },
        quantity,
        line.unit,
        ctx.shared.ingredientLineName,
    );
    // The row shows the cook's own words when the line has them, else the food's name. A stand-in row keeps its stand-in.
    const displayName = presentation.standIn
        ? foodName
        : lineAmountName(line, quantity, line.unit, ctx.shared.ingredientLineName);
    const writtenWords = !presentation.standIn && displayName !== foodName;
    // A stand-in row (a food the cook may not see) that holds the cook's words: the chip stays, and nothing is counted.
    const standInWords = presentation.standIn && (line.displayText ?? '').trim() !== '';
    // The row reads like the recipe page: a word unit takes the amount's number ("7 cups"). The fields keep the draft as written.
    const amountText = formatAmount(quantity, ctx.locale, line.unit);
    // A stand-in row is named by its amount too, as the row shows it (WCAG 2.5.3, option C).
    const triggerFood = presentation.standIn
        ? controlName(lineSummary({ ...line, quantity }, ctx.locale, ctx.shared.ingredientLineName))
        : displayName;
    const failure = ctx.failureOf(target);
    const pendingText = rowPendingSentence(
        {
            refused: rowEditor.pendingRefused,
            pending: entry.isPending(target),
            changing: changingFood,
            text: entry.textOf(target),
            food: displayName,
        },
        m,
    );
    const nameFocus = focus.name(line.key);
    const secondLine = secondLineViewOf(line, changing, retrying, triggerFood, m);
    const foodDetails = secondLine.kind === 'none' && !changing && facts.figures !== 'unpublished';
    const stateActions: readonly IngredientRowAction[] =
        presentation.slot2.kind === 'menu' ? presentation.slot2.actions : [presentation.slot2.action];
    const busyText = rowBusyText(inFlight, ctx.commitCopy, rowEditor.naming);
    // "Counted as" takes the second line only when nothing needs the cook: an attention, working, failure, pending or
    // refused-amount line takes its place (design answers 2026-11-08 item 1).
    const quiet =
        secondLine.kind === 'none' &&
        !changing &&
        !marks.quantityInvalid &&
        busyText === undefined &&
        pendingText === undefined &&
        failure === undefined;
    const prep = line.preparation?.trim();
    const note = line.note?.trim();
    const tail = lineTailOf({ note, preparation: prep });

    const onRemove = (): void => {
        if (busy) {
            return;
        }

        const removal = removalFocusTarget(ctx.values.ingredients, index);

        rowEditor.dispatch({ kind: 'removeIngredient', key: line.key });

        // §7.5.1: hand focus on to the next row rather than drop it to the page.
        if (removal.kind === 'open') {
            focus.request(removal.key, 'open');
        } else {
            focus.requestTrailing();
        }
    };

    const onBeginEntry = (): void => {
        ctx.moveOn();
        entry.beginChange(line.key);
        focus.request(line.key, 'name');
    };

    // Item 4: the entry ends without a pick and focus returns to the row, as the row editor's does (§7.5.2).
    const onLeaveEntry = (): void => {
        ctx.moveOn();
        entry.abandon(target);
        focus.request(line.key, 'open');
    };

    const canChangeFood =
        stateActions.includes('changeFood') ||
        stateActions.includes('findFood') ||
        (secondLine.kind === 'attention' && secondLine.opens === 'entry');

    return {
        line,
        index,
        number,
        presentation,
        body,
        standIn: marks.standIn,
        displayName,
        triggerFood,
        variantParts,
        changing,
        amountText,
        noteText: lineTailOf({ note, preparation: undefined })[0],
        prepText: prep === undefined || prep === '' ? undefined : prep,
        countedAs: countedAsLineOf({ writtenWords, standInWords, quiet, foodName }, m),
        countedAsId: ingredientCountedAsId(line.key),
        // A stand-in row shows no note or preparation (the leaves draw them only beside a real name), so its name carries
        // none. "Counted as" is the control's description, never part of its name (#144).
        openLabel: presentation.standIn
            ? rowOpenLabelOf(m, triggerFood, undefined)
            : controlName(
                  rowOpenLabelOf(
                      m,
                      `${amountText} ${displayName}`.trim(),
                      tail.length === 0 ? undefined : tail.join(', '),
                  ),
              ),
        secondLine,
        privateFood: privateFoodViewOf(line, index, ctx),
        amountInvalidNote: marks.quantityInvalid ? m.rowAmountInvalid : undefined,
        inEntry: changing,
        youWroteInline: youWroteInlineOf(line, changing, ctx),
        editorOpen: ctx.lineEditor.openKey === line.key,
        lineEditor: lineEditorOf(
            {
                line,
                index,
                noticeFocus: focus.editor(line.key),
                amountFocus: focus.amount(line.key),
                displayName,
                foodName,
                marks,
                detailsOffered: foodDetails,
                originalLine: ctx.originalLines?.get(line.key),
                onChangeFood: canChangeFood
                    ? () => {
                          ctx.lineEditor.close();
                          onBeginEntry();
                      }
                    : undefined,
            },
            ctx,
        ),
        noFoodNote: marks.noFoodNote,
        unitNote: marks.unitNote,
        quantityInvalid: marks.quantityInvalid,
        describedBy: marks.describedBy,
        pendingText,
        failure,
        busyText,
        busy,
        retrying,
        labels: rowLabelsOf(m, variantParts, triggerFood, displayName),
        entryField: {
            target,
            number,
            entry,
            changing: changingFood,
            food: displayName,
            invalid: marks.noFoodNote !== undefined || pendingText !== undefined,
            pickFailure: ctx.alertOf(target),
            describedBy: ingredientEntryDescribedBy(index, line.key, {
                noFoodNote: marks.noFoodNote !== undefined,
                unresolvedError: ctx.errors?.ingredients === 'ingredientsUnresolved',
                pending: pendingText !== undefined,
                failure: failure !== undefined,
            }),
            focusRequested: nameFocus.requested,
            listRequested: false,
            refusalFocus: focus.refusal.name(line.key),
            onFocusRequestHandled: nameFocus.onHandled,
            onCancel: onLeaveEntry,
            onAbandon: onLeaveEntry,
            onTextChange: ctx.moveOn,
            naming: rowEditor.naming,
            limitRefusals: rowEditor.limitRefusals,
        },
        ...menuOf(rowMenuActionsOf(line, presentation, foodDetails, ctx), (action) =>
            actionItemOf(action, { line, target, displayName, onRemove, onBeginEntry }, ctx),
        ),
        openFocus: focus.open(line.key),
        actionsFocus: focus.actions(line.key),
        shortlist: (close) => ({
            reason: body.kind === 'candidates' ? 'unresolved' : 'ambiguous',
            food: displayName,
            phrase: line.name ?? '',
            inFlight,
            lastPick: shortlistSettledAt(rowEditor.settled, line.key),
            limitRefusals: rowEditor.limitRefusals,
            holdLimit: rowEditor.sourceLimit.hold,
            naming: rowEditor.naming,
            onPick: (pick) => rowEditor.pickFromShortlist(line.key, pick),
            onSettled: close,
            onNoneOfThese: () => {
                // The attention line and its panel go as the row enters its search, so there is no focus return to wait
                // for: the field asks for focus at once.
                entry.beginChange(line.key);
                focus.request(line.key, 'name');
                close();
            },
        }),
        onRemove,
        onRetryLookup: () => {
            if (line.ingredientId !== null) {
                lookupRetry.retry(line.ingredientId, line.key);
                // The attention line that opened the panel gives way to "Looking it up…" while the ask runs, so focus
                // goes to the control that stays: the row's open control (§2d: never dropped to the page).
                focus.request(line.key, 'open');
            }
        },
        onOpen: () => ctx.lineEditor.open(line.key),
        onBeginEntry,
        onLeaveEntry,
        onFocusLeft: () => {
            if (changing) {
                entry.leave(target);
            }
        },
        edit: rowEditsOf(line, index, ctx),
    };
};
