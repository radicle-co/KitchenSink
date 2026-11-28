/**
 * The recipe sheet footers' measured layout (KTD-3 of the sheet footer plan, C2): per footer, the `DialogActions` shares and
 * threshold it ships with, and the longest real label pair that earned them. `sheetFooters.fit.test.ts` proves each
 * threshold is the smallest that fits at +35%; each sheet's own test reads its numbers from here, so each lives once.
 */
import { pluralOf, resolveMessages } from '@commise/i18n';
import { MAX_RECIPE_INGREDIENTS } from '@kitchensink/recipe-core';
import type { DialogActionsShares, DialogActionsSideBySideFrom } from '@commise/ui/dialog-actions';
import type { FooterAction } from '@commise/ui/testing/footer-fit-types';

import { collectionMessages } from '../collections/messages.js';
import { editorMessages } from '../editor/messages.js';
import { filterMessages } from '../filters/messages.js';
import { importMessages } from '../import/messages.js';
import { recipeMessages } from '../messages.js';
import { recipeActionMessages } from '../actions/messages.js';
import { fillTemplate } from '@commise/i18n';

const editor = resolveMessages(editorMessages, 'en');
const filters = resolveMessages(filterMessages, 'en');
const imports = resolveMessages(importMessages, 'en');
const collections = resolveMessages(collectionMessages, 'en');
const recipes = resolveMessages(recipeMessages, 'en');
const actions = resolveMessages(recipeActionMessages, 'en');

/** The widest count a filter's or a step paste's label can carry. Neither is capped, so this is an assumption, six digits. */
const LARGEST_COUNT = 999_999;

const action = (label: string, glyph: boolean): FooterAction => ({ label, glyph });

export interface FooterFit {
    readonly shares: DialogActionsShares;
    readonly sideBySideFrom: DialogActionsSideBySideFrom;
    /** The longest real pair of labels, dismiss first. */
    readonly actions: readonly FooterAction[];
}

/** One row per footer, keyed as the wiring tests name them. */
export const RECIPE_FOOTERS = {
    privateFoodsRefusal: {
        shares: 'content',
        sideBySideFrom: 600,
        actions: [action(editor.publishRefused.back, false), action(editor.publishRefused.savePrivate, true)],
    },
    publishBlocked: {
        shares: 'equal',
        sideBySideFrom: 600,
        actions: [action(editor.publishBlocked.publishPublic, true), action(editor.publishBlocked.keepDraft, true)],
    },
    recipeUpsell: {
        shares: 'equal',
        sideBySideFrom: 400,
        actions: [action(actions.upsell.seePremium, true), action(actions.upsell.notNow, true)],
    },
    collectionUpsell: {
        shares: 'equal',
        sideBySideFrom: 400,
        actions: [action(collections.dialogs.upsellSee, true), action(collections.dialogs.upsellNotNow, true)],
    },
    importWizardLeave: {
        shares: 'content',
        sideBySideFrom: 600,
        actions: [action(imports.leave.keep, true), action(imports.leave.confirm, true)],
    },
    publishOpenChoices: {
        shares: 'content',
        sideBySideFrom: 600,
        actions: [action(editor.openChoices.chooseNow, true), action(editor.openChoices.publishAnyway, true)],
    },
    filterSheet: {
        shares: 'content',
        sideBySideFrom: 600,
        actions: [
            action(filters.clearAll, true),
            action(fillTemplate(filters.showResultsOther, { count: LARGEST_COUNT }), true),
        ],
    },
    collectionSheet: {
        shares: 'content',
        sideBySideFrom: 400,
        actions: [action(collections.sheet.cancel, false), action(collections.sheet.create, true)],
    },
    collectionSheetRename: {
        shares: 'content',
        sideBySideFrom: 400,
        actions: [action(collections.sheet.cancel, false), action(collections.rename.save, true)],
    },
    pasteList: {
        shares: 'content',
        sideBySideFrom: 440,
        actions: [
            action(editor.ingredients.pasteCancel, false),
            action(pluralOf(editor.ingredients.pasteAdd, MAX_RECIPE_INGREDIENTS, 'en'), true),
        ],
    },
    pasteSteps: {
        shares: 'content',
        sideBySideFrom: 400,
        actions: [
            action(editor.steps.pasteCancel, false),
            action(pluralOf(editor.steps.pasteAdd, LARGEST_COUNT, 'en'), true),
        ],
    },
    variantDetails: {
        shares: 'content',
        sideBySideFrom: 400,
        actions: [action(recipes.ingredientDetails.remove, true), action(recipes.ingredientDetails.dismiss, true)],
    },
} as const satisfies Readonly<Record<string, FooterFit>>;
