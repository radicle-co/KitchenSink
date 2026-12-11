/**
 * @module @commise/features-recipes/actions/messages — user-facing copy for the recipe-action cluster.
 *
 * Shared, platform-neutral strings for the recipe-action building blocks (T068 delete dialog, T074
 * visibility toggle), exported once and consumed by BOTH the web `.tsx` and native
 * `.native.tsx` leaves (via `useMessages`), so the platforms cannot drift on copy. Mirrors the shape of the
 * feature's shared `../messages.ts`; the `en` set is required and adding a locale is just another key.
 */
import type { LocalizedMessages } from '@commise/i18n';

/** Copy for the delete-confirmation dialog (T068). */
export interface RecipeDeleteDialogMessages {
    /** Dialog title / accessible name. */
    readonly title: string;
    /** Confirmation body naming the recipe (contains `{title}`). */
    readonly body: string;
    /** Label of the destructive confirm action. */
    readonly confirm: string;
    /** Label of the safe action, a verb naming what is kept (spec §6.5); focus opens on it. */
    readonly keep: string;
    /** Busy indicator shown while the delete is in flight. */
    readonly deletingLabel: string;
    /** Error shown inside the dialog when the delete fails, so it never silently stops (B17). */
    readonly error: string;
}

/**
 * Copy for the confirm a cook sees before a private recipe goes public (UX SPECIFY 2026-10-15, amended by owner ruling
 * 2026-10-26 / ADR-0073). The body states the cost plainly and per reason (`recipeMakePublicConsequence`), describes public
 * recipes in general (a public DRAFT is still the owner's alone), and offers nothing to buy: two verbs, no third choice.
 *
 * ⛔ Public is NEVER final, so there is no "you won't be able to" body: going public frees a private slot, and a free slot
 * is all it takes to make the recipe private again.
 */
interface RecipeMakePublicDialogMessages {
    readonly title: string;
    /** A free cook's recipe going public: it frees one of their private slots. */
    readonly bodyFrees: string;
    readonly confirm: string;
    /** The safe action; focus opens on it. */
    readonly keep: string;
    /** Said politely while the recipe page's change is in flight. */
    readonly busy: string;
}

/**
 * Copy for the source-statement sheet (ADR-0095): "where is this recipe from?", asked before a pasted recipe goes public.
 *
 * Each statement key is the wording version the answer records (`STATEMENT_WORDINGS_BY_CHOICE`): the version is the client's
 * word that it showed THAT text, so a change to one of these strings is a new version in `recipe-core`, never an edit. A unit
 * test pins the key-to-text map so a copy change cannot keep an old version.
 */
export interface SourceStatementMessages {
    readonly title: string;
    /** The sheet's icon-only Close control. */
    readonly close: string;
    readonly body: string;
    /** What the answer will do, pinned in the footer so it is read before confirming. */
    readonly effect: string;
    /** The confirm, where the sheet publishes a recipe (the editor) and where it makes one public (the recipe page). */
    readonly confirmEditor: string;
    readonly confirmRecipePage: string;
    /** The dismiss: nothing is sent. */
    readonly dismissEditor: string;
    readonly dismissRecipePage: string;
    /** `statementAuthored.v1`. */
    readonly answerAuthored: string;
    readonly hintAuthored: string;
    /** `statementPublicWeb.v1`. */
    readonly answerWeb: string;
    /** The label of the link field "from a web page" reveals. */
    readonly webLinkLabel: string;
    /** The hint under "from a web page" and "from a cookbook or magazine": the recipe stays private. */
    readonly hintPrivate: string;
    /** `statementBook.v1`. */
    readonly answerBook: string;
    readonly bookTitleLabel: string;
    readonly bookTitleError: string;
    /** `statementPaidSite.v1`. */
    readonly answerPaidSite: string;
    /** What a paid website is, said under it. */
    readonly hintPaidSite: string;
    /** Says the answer is locked once confirmed, drawn after the hint under the answers that lock at that act. */
    readonly lockNote: string;
    /** The body of the downgrade sheet: a confirmed "I wrote this" moved to a cookbook or paid website. */
    readonly bodyDowngrade: string;
    /** The confirm of the downgrade. */
    readonly confirmDowngrade: string;
    /** The confirm in the editor's answer modes: first answer, change and downgrade. */
    readonly confirmAnswer: string;
    /** The dismiss in the editor's answer modes: first answer, change and downgrade. */
    readonly dismissAnswer: string;
    readonly paidSiteLabel: string;
    readonly paidSiteError: string;
    /** `statementFromPerson.v1`. */
    readonly answerPerson: string;
    /** What "from another person" means, said under it. */
    readonly hintPerson: string;
    /** The editor's own fifth answer: publish, and keep it private. */
    readonly answerPublishPrivately: string;
}

/** The passive line beside the Public choice (`publicConfirm.v1`): what the cook was shown when they chose Public. */
export interface PublicConfirmMessages {
    readonly line: string;
}

/** Copy for the public/private visibility toggle (T074). */
export interface RecipeVisibilityToggleMessages {
    /** Accessible group label for the toggle. */
    readonly groupLabel: string;
    /** Label for the public option. */
    readonly publicLabel: string;
    /** Label for the private option. */
    readonly privateLabel: string;
    /** Error shown when a visibility change fails and the toggle snaps back, so it never does so silently (B17). */
    readonly error: string;
    /**
     * In place of `error` when a Private is refused (`visibilityNoticeOf`): the server refused it as `INVALID_VISIBILITY`
     * (`useServerRefusedPrivate`), or the editor withheld it because the server would. Trying again cannot succeed, so it
     * is not offered. `premium` under the upsell; otherwise `final`.
     */
    /** `final` says the change could not be made, whatever the reason; `slots` states the SERVER's limit. */
    readonly privateRefused: Readonly<Record<'final' | 'slots', string>>;
    /** Why the owner's public recipe is Hidden, one line per reason that has one (`knownHiddenReasonOf`). */
    readonly hiddenReason: Readonly<Record<'heldSource' | 'sourceCorrected', string>>;
}

/**
 * One line per reason a recipe cannot be public (board P6, `publicRefusalOf`). One key per reason, named by the recipe state
 * model's refusal (the recipe state model under `docs/architecture`): the recipe page's slot and the editor's Public card say the
 * same line. A line states what is true and stops: no public path, no invitation to change the answer (brainstorm R5).
 */
export interface PublicRefusalMessages {
    /** "From another person" (`fromPerson`). */
    readonly fromPerson: string;
    /** A source or statement this app cannot word (`unrecognised`): a newer server, or an older app. */
    readonly unrecognised: string;
    /** A copy of a web page (`policy.webPage`). */
    readonly policyWebPage: string;
    /** A cookbook or magazine (`policy.book`). */
    readonly policyBook: string;
    /** A paid website (`policy.paidSite`). */
    readonly policyPaidSite: string;
    /** A source the server holds on record, though the draft may have taken it off (`sourceConflict`). */
    readonly sourceConflict: string;
    /** Commise corrected the source, so the recipe stays private (`sourceCorrected`, ADR-0100). */
    readonly sourceCorrected: string;
}

/** Copy for the "More actions" overflow (C4) that groups the detail header's secondary owner actions. */
export interface RecipeMoreMenuMessages {
    /**
     * The `⋯` trigger's accessible name, naming the recipe (contains `{title}`; spec key `detail.moreActions`). A bare
     * "More" repeated down a list is unusable by voice control and a screen-reader rotor.
     */
    readonly triggerFor: string;
    /** The open panel's heading, which names it. */
    readonly title: string;
    /** The open panel's Close control name (house form "Close {thing}"). */
    readonly close: string;
}

/** The shape of the recipe-action cluster's shared copy. */
export interface RecipeActionMessages {
    /** Copy for the delete-confirmation dialog. */
    readonly deleteDialog: RecipeDeleteDialogMessages;
    /** Copy for the make-public confirm. */
    readonly makePublicDialog: RecipeMakePublicDialogMessages;
    /** Copy for the source-statement sheet. */
    readonly sourceStatement: SourceStatementMessages;
    /** The passive line shown beside Public. */
    readonly publicConfirm: PublicConfirmMessages;
    /** Copy for the visibility toggle. */
    readonly visibility: RecipeVisibilityToggleMessages;
    /** Why a recipe stays private, one line per reason: the page's slot and the editor's Public card. */
    readonly publicRefusal: PublicRefusalMessages;
    /** Copy for the "More" overflow menu. */
    readonly moreMenu: RecipeMoreMenuMessages;
    /** Copy for saving a copy of another cook's recipe from a Discover card (build spec §4.1). */
    readonly saveCopy: RecipeSaveCopyMessages;
    /** Copy for the recipe page's action row and ⋯ menu (build spec §6.1, §6.4). */
    readonly detailActions: RecipeDetailActionMessages;
    /** Copy for the Premium sheet "Private" opens for a free-tier cook (build spec §6.4, §7.7). */
    readonly upsell: RecipeUpsellMessages;
}

/** One variant of the Premium sheet: its title and the plain fact under it. */
export interface RecipeUpsellVariantMessages {
    readonly title: string;
    readonly body: string;
}

/** The Premium sheet for "Private": the plain fact, then two equal choices (DSA Art. 25). */
export interface RecipeUpsellMessages {
    /** A full set of private slots (`{total}` is the server's limit): how to free one, and that Premium has no limit. */
    readonly noSlot: RecipeUpsellVariantMessages;
    readonly seePremium: string;
    readonly notNow: string;
    /** The sheet's Close control name. */
    readonly close: string;
}

/** Saving a copy from a card: the control's names, the snackbar that follows, and the failure (build spec §4.1). */
export interface RecipeSaveCopyMessages {
    /** The idle control's accessible name (contains `{title}`, so each card's control is uniquely named). */
    readonly button: string;
    /** The control's name while the copy is being made (contains `{title}`). */
    readonly saving: string;
    /** The control's name once the copy exists (contains `{title}`). */
    readonly done: string;
    /** The snackbar that follows a saved copy. */
    readonly snackbar: string;
    /** The snackbar's action: opens the copy in the editor. */
    readonly edit: string;
    /** The inline alert when saving a copy failed. */
    readonly failed: string;
}

/** The recipe page's action row and ⋯ menu (build spec §6.1, §6.4). */
export interface RecipeDetailActionMessages {
    /** The owner's primary. */
    readonly editRecipe: string;
    /** Another cook's primary ("Clone" is retired by the glossary). */
    readonly saveCopy: string;
    /** Said while the copy is being made. */
    readonly savingCopy: string;
    /**
     * Why Delete cannot be used while a write of the recipe is on the wire (owner ruling 2026-10-17, "Don't allow users to
     * delete while saving"). Said by the menu item and the open confirm.
     */
    readonly saving: string;
    readonly versionHistory: string;
    readonly makePrivate: string;
    readonly makePublic: string;
    /** Why Make public cannot be used while the device is offline: the write needs the server (ADR-0095). */
    readonly offline: string;
    /** Resets the cook's checks and current step; offered only while one is set. */
    readonly clearChecks: string;
    readonly deleteRecipe: string;
    /** The snackbar on the screen the cook lands on after a delete (owner 2026-10-13). */
    readonly recipeDeleted: string;
    /** The back link above the meta line. */
    readonly backToRecipes: string;
    /** The page's one filled action where the recipe can be cooked (`canStartCooking`). */
    readonly startCooking: string;
}

export const recipeActionMessages: LocalizedMessages<RecipeActionMessages> = {
    en: {
        deleteDialog: {
            title: 'Delete this recipe?',
            body: '“{title}” and its version history will be deleted. You can’t undo this.',
            confirm: 'Delete recipe',
            keep: 'Keep recipe',
            deletingLabel: 'Deleting…',
            error: 'We couldn’t delete this recipe. Try again.',
        },
        makePublicDialog: {
            title: 'Make this recipe public?',
            bodyFrees:
                'Anyone can see a public recipe and save a copy. It frees one of your private slots, and you can make it private again while you have a free slot.',
            confirm: 'Make public',
            keep: 'Keep private',
            busy: 'Making public…',
        },
        sourceStatement: {
            title: 'Where is this recipe from?',
            close: 'Close',
            body: 'Part of this recipe was pasted in. Before it goes public, tell us where it’s from.',
            effect: 'If your answer isn’t true, we can remove the recipe and limit your account.',
            confirmEditor: 'Publish',
            confirmRecipePage: 'Make public',
            dismissEditor: 'Keep as draft',
            dismissRecipePage: 'Cancel',
            answerAuthored: 'I wrote this',
            hintAuthored:
                'It’s my own recipe, in my own words, and any photos are mine. It isn’t copied from a website, book or another person. Goes public.',
            answerWeb: 'From a web page',
            webLinkLabel: 'Link to the page',
            hintPrivate: 'Stays private to you.',
            answerBook: 'From a cookbook or magazine',
            bookTitleLabel: 'Book or magazine title',
            bookTitleError: 'Add the book or magazine title.',
            answerPaidSite: 'From a paid website',
            hintPaidSite: 'A recipe from a website you pay for, like a subscription. Stays private to you.',
            lockNote: 'Once you confirm, this answer is locked.',
            bodyDowngrade:
                'If it came from a cookbook, magazine or paid website, say so here. It will be private to you, and you can’t change it back.',
            confirmDowngrade: 'Confirm',
            confirmAnswer: 'Confirm',
            dismissAnswer: 'Cancel',
            paidSiteLabel: 'Website name or address',
            paidSiteError: 'Add the website’s name or address.',
            answerPerson: 'From another person',
            hintPerson: 'A recipe someone gave you, like family or a friend. Stays private to you.',
            answerPublishPrivately: 'Publish privately',
        },
        publicConfirm: {
            line: 'By making this public, you confirm it’s your own recipe in your own words, or that you have the right to share it.',
        },
        visibility: {
            groupLabel: 'Recipe visibility',
            publicLabel: 'Public',
            privateLabel: 'Private',
            error: 'We couldn’t change who can see this recipe. Try again.',
            privateRefused: {
                final: 'This recipe is still public: it couldn’t be made private.',
                // `recipe.visibility.slotsFull`: the editor board's words, now the recipe page's too. `{total}` is the SERVER's
                // limit (`visibilityNoticeOf` fills it); this package states no number of its own.
                slots: 'Not available. All {total} of your private slots are in use.',
            },
            hiddenReason: {
                heldSource: 'Hidden because it was saved with a source. Only you can see it now.',
                sourceCorrected: 'Hidden because its source was corrected. Only you can see it now.',
            },
        },
        publicRefusal: {
            fromPerson: 'This recipe stays private because it’s from another person.',
            unrecognised: 'This recipe stays private because of its source.',
            policyWebPage: 'This recipe stays private because it’s from a web page.',
            policyBook: 'This recipe stays private because it’s from a cookbook or magazine.',
            policyPaidSite: 'This recipe stays private because it’s from a paid website.',
            sourceConflict: 'This recipe stays private because it was saved with a source.',
            sourceCorrected: 'This recipe stays private because its source was corrected.',
        },
        moreMenu: {
            triggerFor: 'More actions for {title}',
            title: 'More actions',
            close: 'Close more actions',
        },
        saveCopy: {
            button: 'Save a copy of {title}',
            saving: 'Saving a copy of {title}',
            done: 'Saved a copy of {title}',
            snackbar: 'Saved a copy to My recipes.',
            edit: 'Edit',
            failed: 'Couldn’t save a copy. Try again.',
        },
        detailActions: {
            editRecipe: 'Edit recipe',
            saveCopy: 'Save a copy',
            savingCopy: 'Saving a copy…',
            saving: 'Saving…',
            versionHistory: 'Version history',
            makePrivate: 'Make private',
            makePublic: 'Make public',
            offline: 'You’re offline. Try again when you’re back online.',
            clearChecks: 'Clear checks',
            deleteRecipe: 'Delete recipe',
            recipeDeleted: 'Recipe deleted',
            backToRecipes: 'My recipes',
            startCooking: 'Start cooking',
        },
        upsell: {
            noSlot: {
                title: 'Keep more recipes private',
                body: 'All {total} of your private slots are in use. Pro has no limit. To free a slot, make a private recipe public or delete one.',
            },
            seePremium: 'See Pro',
            notNow: 'Not now',
            close: 'Close',
        },
    },
};
