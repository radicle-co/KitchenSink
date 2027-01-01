/**
 * @module @commise/features-account/danger/model — platform-neutral prop contracts for the account
 * danger-zone building blocks (CR-002 / U4b). The web (`AccountEraseDialog.tsx`, Radix `Dialog`) and native
 * (`AccountEraseDialog.native.tsx`, RN primitives) leaves implement the SAME {@link AccountEraseDialogProps}
 * surface, so the two platform renders can never drift on shape. The flow hook owns the phrase and election gate; the
 * host nests the parts of the election in the dialog.
 *
 * No component here owns remote state or performs a mutation.
 * The composing app container owns the recipe fetch, the erasure mutation ("Command"), and the ephemeral
 * form state (open flag, typed phrase, the selected-id set), and passes them in as data + callbacks. Account
 * CLOSURE (recoverable) is intentionally NOT a component here — it is a plain confirmation the app renders
 * through `@commise/ui`'s `ConfirmDialog`; only ERASURE needs a bespoke phrase-gated, election-bearing surface.
 */
import type { ReactNode } from 'react';

import type { ErasureLists } from '../erasure.js';

/** A recipe the donate election may offer — the minimum an owner needs to identify one to keep public. */
export interface DonatableRecipe {
    /** The recipe id sent back in `publishRecipeIds` when elected. */
    readonly id: string;
    /** The recipe's display title (the checkbox's accessible name). */
    readonly title: string;
}

/**
 * The donate election as the host draws it. Recipes exist only once every page of the owner's list is in, so no
 * leaf can draw or send a part of it.
 */
export type EraseElection =
    | { readonly state: 'loading'; readonly loaded: number; readonly total?: number }
    | { readonly state: 'failed' }
    | ({ readonly state: 'complete' } & ErasureLists<DonatableRecipe>);

/** Props for the `EraseRecipesWait` leaves. */
export type RecipesWaitProps = Omit<Extract<EraseElection, { readonly state: 'loading' }>, 'state'>;

/** Props for the `EraseDonateList` leaves. */
export interface DonateListProps {
    /** The recipes offered to keep public. */
    readonly recipes: readonly DonatableRecipe[];
    /** The ids currently elected for donation (a controlled selection the container owns). */
    readonly selectedRecipeIds: readonly string[];
    /** Toggle a recipe's donation election. */
    readonly onToggleRecipe: (recipeId: string) => void;
    /** The choice is locked: the same rows, which say that they are disabled and which a press does not change. */
    readonly disabled?: boolean;
}

/** How the box of the choice is drawn: `chip` once the sentence says why the choice is locked. */
type EraseChoiceSurface = 'plain' | 'chip';

/** Props for the boxes around the choice. Both are always drawn, so the rows are not mounted again at the lock. */
export interface EraseChoiceSurfaceProps {
    readonly surface: EraseChoiceSurface;
    readonly children: ReactNode;
}

/** The election and its ticks: what `eraseElectionParts` draws from. */
export type EraseElectionPartsInput = Required<Omit<DonateListProps, 'recipes'>> & {
    readonly election: EraseElection;
    /** Why it can no longer be changed, once a recipe step was accepted; else `null`. */
    readonly lockedLine: string | null;
};

/** Props for the `EraseDeletedRecipes` leaves. */
export type DeletedRecipesProps = { readonly groups: ErasureLists<DonatableRecipe>['deleted'] };

/** Props for the `EraseConfirmWait` leaves. */
export interface ConfirmWaitProps {
    /** The line at the button: why the confirm action waits, or what a press deletes without a list. */
    readonly line: string | undefined;
    /** What is heard besides it: the end of a shown wait, or the locked sentence, else empty. */
    readonly spoken: string;
}

/**
 * Controlled prop contract for the account-ERASURE dialog: an irreversibility warning, the parts the host nests
 * as `children`, and the confirmation-phrase gate. The state of both buttons is decided once, in the flow, so both
 * platforms gate identically.
 */
export interface AccountEraseDialogProps {
    /** Whether the dialog is shown. When `false` the component renders nothing. */
    readonly open: boolean;
    /** What the host nests between the warning and the phrase field: the parts of the donate election. */
    readonly children: ReactNode;
    /** The destructive action: its state, and a press that does nothing while `disabled`. */
    readonly confirm: { readonly disabled: boolean; readonly busy: boolean; readonly onPress: () => void };
    /** Cancel, Escape, the backdrop and Back: all refused while `disabled`. */
    readonly cancel: { readonly disabled: boolean; readonly onPress: () => void };
    /** The line at the button (why it waits, or what a press deletes), also its description; absent otherwise. */
    readonly waitLine?: string;
    /** The end of a wait that was on the screen, or the locked sentence, heard once; else empty. */
    readonly announcement: string;
    /** The confirmation phrase the user has typed so far (controlled). */
    readonly phrase: string;
    /** Report a change to the typed confirmation phrase. */
    readonly onPhraseChange: (value: string) => void;
    /** The failure that is seen; absent when there is none. */
    readonly errorLine?: string;
    /** The failure that is heard, empty when there is none. `occurrence` grows with each failure, so equal words speak. */
    readonly alert: { readonly line: string; readonly occurrence: number };
}
