/**
 * @module @commise/features-account/danger/messages — shared, platform-neutral copy for the account
 * danger-zone (CR-002 / U4b). The whole point of this slice is to make CLOSURE and ERASURE read as two
 * DIFFERENT actions with different consequences: closure is recoverable (data retained), erasure is
 * irreversible (data destroyed). Both the web `.tsx` and native `.native.tsx` erasure leaves consume the
 * `erase` copy via `useMessages`; the app containers consume the `close` copy for the `@commise/ui`
 * `ConfirmDialog`. The `en` set is required; adding a locale is another key.
 */
import type { LocalizedMessages, PluralText } from '@commise/i18n';

import type { ErasureDeletedReason } from '../erasure.js';

/** Copy for account CLOSURE — the RECOVERABLE action (identity ban + tombstone; data retained). */
export interface AccountCloseMessages {
    /** Label of the danger-zone control that opens the close confirmation. */
    readonly trigger: string;
    /** The hint under the Profile row (`buildSpec.md` §9.1): what closing does, in one line. */
    readonly rowHint: string;
    /** Confirmation title / accessible name. */
    readonly title: string;
    /** Body copy — MUST convey that this is recoverable and NOT permanent deletion. */
    readonly description: string;
    /** Label of the confirm action. */
    readonly confirm: string;
    /** Label of the dismiss action. */
    readonly cancel: string;
    /** Busy indicator shown while closing is in flight. */
    readonly busyLabel: string;
    /** Error shown when closing fails, so it never silently stops (B17). */
    readonly error: string;
    /** The row's label once the account is closed but the sign-out failed (`buildSpec.md` §9.1). */
    readonly closedLabel: string;
    /** Alert under the group when the account IS closed and only the sign-out failed: never invites a second close. */
    readonly signOutFailed: string;
}

/** Copy for account ERASURE — the IRREVERSIBLE action (GDPR erasure + Clerk delete; data destroyed). */
export interface AccountEraseMessages {
    /** Label of the danger-zone control that opens the erasure dialog. */
    readonly trigger: string;
    /** The hint under the Profile row (`buildSpec.md` §9.1): what erasing does, in one line. */
    readonly rowHint: string;
    /** Dialog title / accessible name. */
    readonly title: string;
    /** The primary irreversibility warning. */
    readonly warning: string;
    /** The explicit contrast with closure, so the two actions can never be conflated. */
    readonly distinction: string;
    /** Heading of the donate-election section. */
    readonly donateHeading: string;
    /** Help text beside the election — the permanence of donating (mirrors the server's publish warning). */
    readonly donateHelp: string;
    /** Shown when the owner has no owner-only recipes to offer for donation. */
    readonly donateEmpty: string;
    /** Shown in that place when there are private recipes and none of them can be kept. */
    readonly donateNoneKeepable: string;
    /** Heading of the list of recipes the erasure deletes whatever is chosen. */
    readonly deletedHeading: string;
    /** How many recipes that list holds. */
    readonly deletedCount: PluralText;
    /** For each reason, the sentence over its group. */
    readonly deletedReason: Record<ErasureDeletedReason, PluralText>;
    /** How far a long read is (contains `{loaded}` and `{total}`). */
    readonly recipesLoadedCount: string;
    /** Why the confirm action waits while the phrase is already right. */
    readonly confirmWaits: string;
    /** Spoken only, when that wait ends with the recipes read. */
    readonly recipesReady: string;
    /** Accessible label for the "loading your recipes" status. */
    readonly recipesLoadingLabel: string;
    /** Shown when the recipe list failed to load — erasure still proceeds; nothing is published (B17). */
    readonly recipesError: string;
    /** Beside the confirm action while the phrase is right and the list failed: what a press deletes. */
    readonly confirmWithoutRecipes: string;
    /** Visible instruction above the phrase field (contains `{phrase}`). */
    readonly phrasePrompt: string;
    /** Accessible label of the confirmation-phrase input. */
    readonly phraseLabel: string;
    /** Label of the destructive confirm action. */
    readonly confirm: string;
    /** Label of the dismiss action. */
    readonly cancel: string;
    /** Busy indicator shown while the erasure request is in flight. */
    readonly busyLabel: string;
    /** Error shown when starting the erasure fails, so it never silently stops (B17). */
    readonly error: string;
    /** Error shown when a try fails after the recipe step was accepted. */
    readonly errorUnfinished: string;
    /** Why the choice of recipes can no longer be changed. */
    readonly donateLocked: string;
    /**
     * Alert under the row when the erasure WAS accepted (202) and only the sign-out failed (B17). It never invites a
     * retry of the erasure, which would be a lie: the only outstanding action is leaving the session. Both apps render
     * it beside their sign-out control; it used to be authored in each app's own dictionary.
     */
    readonly signOutFailed: string;
}

/** The shape of the account danger-zone's shared copy. */
export interface AccountDangerMessages {
    /** Copy for the recoverable close action. */
    readonly close: AccountCloseMessages;
    /** Copy for the irreversible erase action. */
    readonly erase: AccountEraseMessages;
}

export const accountDangerMessages: LocalizedMessages<AccountDangerMessages> = {
    en: {
        close: {
            trigger: 'Close account',
            rowHint: 'Signs you out and deactivates your account. Support can restore it.',
            title: 'Close account?',
            description:
                'Closing signs you out and deactivates your account. Your recipes and data are kept, and you ' +
                'can restore your account by contacting support. This is not permanent deletion — to erase your ' +
                'data for good, use “Erase my data” instead.',
            confirm: 'Close account',
            cancel: 'Cancel',
            busyLabel: 'Closing…',
            error: 'We couldn’t close your account. Try again.',
            closedLabel: 'Account closed',
            signOutFailed:
                'Your account is closed, but we couldn’t sign you out. Sign out to finish leaving this account.',
        },
        erase: {
            trigger: 'Erase my data',
            rowHint: 'Permanently deletes your account and personal data.',
            title: 'Erase my data',
            warning:
                'This permanently deletes your account and erases your personal data everywhere we hold it — ' +
                'your sign-in, your profile and photo, and your private recipes, ratings and collections. ' +
                'You will be signed out and will not be able to sign in again. It cannot be undone.',
            distinction:
                'This is not the same as closing your account: closing is recoverable, but erasing destroys ' +
                'your data for good and cannot be reversed.',
            donateHeading: 'Choose recipes to keep public',
            donateHelp:
                'Recipes you choose here become public and are permanently unremovable by you once your ' +
                'account is erased. Everything you don’t choose is deleted.',
            donateEmpty: 'You have no private recipes to publish. Everything will be deleted.',
            donateNoneKeepable: 'None of your private recipes can be kept as they are.',
            deletedHeading: 'These will be deleted',
            deletedCount: {
                one: '{count} recipe can’t be kept as it is.',
                other: '{count} recipes can’t be kept as they are.',
            },
            deletedReason: {
                unsaidFixable: {
                    one:
                        'You haven’t said where it’s from. If you wrote it, you can keep it: before you erase your ' +
                        'data, open it and make it public.',
                    other:
                        'You haven’t said where these are from. If you wrote one, you can keep it: before you erase ' +
                        'your data, open it and make it public.',
                },
                unsaid: {
                    one: 'You haven’t said where it’s from, so it can’t be public.',
                    other: 'You haven’t said where these are from, so they can’t be public.',
                },
                source: {
                    one: 'It was saved with a source, such as a web page or a book, so it can’t be public.',
                    other: 'These were saved with a source, such as a web page or a book, so they can’t be public.',
                },
                fromPerson: {
                    one: 'You said that it’s from another person, so it can’t be public.',
                    other: 'You said that these are from another person, so they can’t be public.',
                },
                other: {
                    one: 'It can’t be public.',
                    other: 'These can’t be public.',
                },
                hidden: {
                    one: 'It’s hidden, so only you can see it. A hidden recipe can’t be kept.',
                    other: 'These are hidden, so only you can see them. A hidden recipe can’t be kept.',
                },
                privateFood: {
                    one: 'It uses foods only you can see, so it can’t be shared.',
                    other: 'They use foods only you can see, so they can’t be shared.',
                },
            },
            recipesLoadedCount: '{loaded} of {total}',
            confirmWaits: 'You can erase your data once your recipes have loaded.',
            recipesReady: 'Your recipes have loaded. You can erase your data now.',
            recipesLoadingLabel: 'Loading your recipes',
            recipesError:
                'We couldn’t load your recipes, so none are listed to keep. You can still erase your data — ' +
                'nothing will be published.',
            confirmWithoutRecipes: 'Your recipes didn’t load. If you erase now, all your private recipes are deleted.',
            phrasePrompt: 'To confirm, type {phrase} below.',
            phraseLabel: 'Confirmation phrase',
            confirm: 'Erase my data',
            cancel: 'Cancel',
            busyLabel: 'Erasing…',
            error: 'We couldn’t start erasing your data. Try again.',
            errorUnfinished: 'We couldn’t finish erasing your data. Try again.',
            donateLocked: 'This part of your request is already sent, so you can’t change it.',
            signOutFailed:
                'Your data is being erased, but we couldn’t sign you out. Sign out to finish leaving this account.',
        },
    },
};
