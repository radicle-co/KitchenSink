/**
 * @module @commise/features-recipes/import/choiceMessages — the words of the public version: the choice between a
 * private copy and a public one, the writing, the reading before Publish, and every way it can stop.
 */
import { type LocalizedMessages, type PluralText } from '@commise/i18n';

import { recipeStateMessages } from '../recipeState/messages.js';

/** The words of the public version. `{token}` places are filled by `fillTemplate`, counts by `pluralOf`. */
export interface ChoiceMessages {
    readonly title: string;
    readonly explain: string;
    readonly explainImport: string;
    readonly creditNote: string;
    readonly creditLink: string;
    readonly pickOne: string;
    readonly private: {
        readonly label: string;
        readonly hint: PluralText;
        readonly hintPro: string;
    };
    readonly public: {
        readonly label: string;
        readonly hint: string;
    };
    readonly both: {
        readonly label: string;
        readonly hint: PluralText;
        readonly hintPro: string;
    };
    readonly button: {
        readonly private: string;
        readonly public: string;
        readonly both: string;
        readonly none: string;
    };
    readonly writing: {
        readonly title: string;
        readonly body: string;
        readonly bodyPublic: string;
        readonly bothSaved: string;
        readonly stop: string;
        readonly offline: string;
        readonly offlinePublic: string;
        readonly offlineStart: string;
    };
    readonly review: {
        readonly title: string;
        readonly body: string;
        readonly compare: string;
        readonly compareHide: string;
        readonly copyHint: string;
        readonly titleLabel: string;
        readonly titleNote: string;
        readonly photoNote: string;
        readonly oursHeading: string;
        readonly yourCopyHeading: string;
        readonly ingredientsHeading: string;
        readonly stepsHeading: string;
        readonly goToSteps: string;
        readonly lineNotLoaded: string;
        readonly linesNotLoaded: string;
        readonly linesChanged: string;
        readonly leftOut: PluralText;
        readonly copyChanged: string;
        readonly copyChangedFinal: string;
        readonly paused: string;
        readonly pausedBoth: string;
        readonly pausedFull: string;
        readonly publishNoAnswer: string;
        readonly licence: string;
        readonly readyUntil: string;
        readonly readySoon: string;
        readonly publish: string;
        readonly edit: string;
        readonly notNow: string;
        readonly notNowBoth: string;
        readonly discard: string;
    };
    readonly credit: {
        readonly written: string;
        readonly writtenNoCook: string;
        readonly basedOn: string;
    };
    readonly creditPreview: {
        readonly label: string;
    };
    readonly flag: {
        readonly title: PluralText;
        readonly step: string;
        readonly allergen: string;
        readonly fix: string;
        readonly added: string;
        readonly rewrite: string;
    };
    readonly blocked: {
        readonly title: string;
        readonly body: string;
        readonly bodyBoth: string;
        readonly bodyFull: string;
        readonly bodyFinal: string;
        readonly bodyFinalFull: string;
        readonly bodyFinalBoth: string;
    };
    readonly failed: {
        readonly title: string;
        readonly titleFinal: string;
        readonly body: string;
        readonly bodyBoth: string;
        readonly bodyFull: string;
        readonly bodyFinal: string;
        readonly bodyFinalFull: string;
        readonly bodyFinalBoth: string;
        readonly done: string;
    };
    readonly budget: {
        readonly title: string;
        readonly line: string;
        readonly body: string;
        readonly bodyFull: string;
        readonly bodyBoth: string;
    };
    readonly checkUnavailable: {
        readonly body: string;
        readonly bodyBoth: string;
        readonly bodyFull: string;
    };
    readonly full: {
        readonly line: string;
        readonly free: string;
    };
    readonly publicExists: {
        readonly published: string;
        readonly link: string;
        readonly writing: string;
        readonly inReview: string;
    };
    readonly privateOnly: {
        readonly line: string;
        readonly paidRecent: string;
        readonly noSteps: string;
        readonly noSource: string;
        readonly language: string;
        readonly languageUnsure: string;
    };
    readonly deadEnd: {
        readonly title: string;
        readonly body: string;
        readonly free: string;
        readonly close: string;
        readonly closeNote: string;
        readonly closed: string;
    };
    readonly unknown: {
        readonly title: string;
        readonly bodyWeb: string;
        readonly bodyApp: string;
        readonly goToMyRecipes: string;
    };
    readonly refusedWord: {
        readonly mixedScripts: string;
        readonly lookAlike: string;
        readonly direction: string;
        readonly hiddenInStep: string;
        readonly hiddenInName: string;
        readonly hiddenSomewhere: string;
        readonly bodyPublish: string;
        readonly bodyPublishName: string;
        readonly bodyHiddenPublish: string;
        readonly field: string;
        readonly goTo: string;
        readonly goToPlace: string;
    };
    readonly ageConfirm: {
        readonly title: string;
        readonly body: string;
        readonly yes: string;
        readonly notNow: string;
    };
    readonly later: {
        readonly action: string;
        readonly failed: string;
    };
    readonly offerChanged: {
        readonly line: string;
    };
    readonly notSent: {
        readonly line: string;
    };
    readonly itemNotReady: {
        readonly line: string;
    };
    readonly allowanceRefused: {
        readonly line: PluralText;
    };
    readonly discard: {
        readonly done: string;
    };
    readonly done: {
        readonly private: string;
        readonly public: string;
        readonly both: string;
        readonly linkPublic: string;
        readonly linkPrivate: string;
    };
    readonly yourImports: {
        readonly publicWriting: string;
        readonly publicReady: string;
    };
    readonly publicPage: {
        readonly hiddenOwner: string;
        readonly hiddenReader: string;
        readonly report: string;
        readonly reportSignIn: {
            readonly title: string;
            readonly body: string;
        };
    };
}

const { labels } = recipeStateMessages.en;

/** The words of the public version, `en` only (the one shipped locale). */
export const choiceMessages: LocalizedMessages<ChoiceMessages> = {
    en: {
        title: 'Just for you, or for everyone?',
        explain:
            'Your copy stays just as you saved it, for you alone. To share it, we write the steps in our own words and publish that version.',
        explainImport: 'To share it, we write the steps in our own words and publish that version.',
        creditNote: 'Shared recipes carry your name and ours. Anyone can cook from them and pass them on.',
        creditLink: 'How sharing works',
        pickOne: 'Pick one to carry on.',
        private: {
            label: 'Just for me',
            hint: {
                one: 'Saved exactly as it is. Uses one of your {limit} private recipes, and you have {count} left.',
                other: 'Saved exactly as it is. Uses one of your {limit} private recipes, and you have {count} left.',
            },
            hintPro: 'Saved exactly as it is. Only you can see it.',
        },
        public: {
            label: 'For everyone',
            hint: 'We write the steps in our own words. Every amount, time and temperature stays as it was. You read it before anyone else does. Once it’s published, we don’t keep your pasted steps.',
        },
        both: {
            label: 'Both',
            hint: {
                one: 'Your copy stays just for you, and our version goes to everyone. Uses one of your {limit} private recipes, and you have {count} left.',
                other: 'Your copy stays just for you, and our version goes to everyone. Uses one of your {limit} private recipes, and you have {count} left.',
            },
            hintPro: 'Your copy stays just for you, and our version goes to everyone.',
        },
        button: {
            private: 'Save my copy',
            public: 'Write the public version',
            both: 'Save and write',
            none: 'Continue',
        },
        writing: {
            title: 'Writing your public version',
            body: 'This takes a moment. You can leave and come back to it on your saved recipe.',
            bodyPublic: 'This takes a moment. You can leave and finish it later from To review in My recipes.',
            bothSaved: 'Your copy is saved.',
            stop: 'Stop',
            offline: 'You’re offline. We’re still writing the public version. You’ll find it on your saved recipe.',
            offlinePublic:
                'You’re offline. We’re still writing the public version. You’ll find it in To review in My recipes.',
            offlineStart: 'You’re offline, so we haven’t started. Try again when you’re back online.',
        },
        review: {
            title: 'Here’s your public version',
            body: 'Have a read. The wording is new. Check every amount and any warning, like “do not eat raw”, then publish it once it looks right.',
            compare: 'Show my copy',
            compareHide: 'Hide my copy',
            copyHint: 'The words from your copy are in quotes.',
            titleLabel: 'Recipe name',
            titleNote: 'We gave it a new name. You can change it.',
            photoNote: 'Photos from the page don’t come along. You can add your own after you publish.',
            oursHeading: 'Public version',
            yourCopyHeading: 'Your copy',
            ingredientsHeading: 'Ingredients',
            stepsHeading: 'Steps',
            goToSteps: 'Go to steps',
            lineNotLoaded: 'Not loaded',
            linesNotLoaded: 'We can’t show every ingredient right now. Try again in a moment.',
            linesChanged: 'You changed this recipe somewhere else. This is the new list. Check it, then publish.',
            leftOut: {
                one: 'You left out {count} line.',
                other: 'You left out {count} lines.',
            },
            copyChanged:
                'You changed your copy after we wrote this. Let us write it again, or stop here. Your copy is saved.',
            copyChangedFinal:
                'You changed your copy after we wrote this, and we can’t write it again. Your copy is saved.',
            paused: 'We can’t publish new versions right now. You can keep it just for you.',
            pausedBoth: 'We can’t publish new versions right now. Your copy is saved.',
            pausedFull:
                'We can’t publish new versions right now. Your private recipes are full, so you can only discard this import. It won’t count as one of your imports.',
            publishNoAnswer: 'We don’t know yet if that went through. Try again to find out.',
            licence: 'It’s shared under {licenceName}, credited to Commise and contributors, and so are your edits.',
            readyUntil: 'Ready to read until {time}',
            readySoon: 'Ready to read for less than an hour',
            publish: 'Publish',
            edit: 'Edit steps',
            notNow: 'Keep it just for me',
            notNowBoth: 'Don’t publish',
            discard: 'Discard this import',
        },
        credit: {
            written: 'Steps written by Commise with AI, read and shared by {cook}.',
            writtenNoCook: 'Steps written by Commise with AI, read and shared by a cook.',
            basedOn: 'Based on a recipe at {site}. Not affiliated.',
        },
        creditPreview: {
            label: 'Your public version will say',
        },
        flag: {
            title: {
                one: 'One thing to look at',
                other: '{count} things to look at',
            },
            step: 'Your copy says “{line}”. Ours leaves it out.',
            allergen: 'Your copy uses {ingredient}. Our steps don’t mention it.',
            fix: 'Add it in Edit steps, or we can write it again.',
            added: 'Your steps say “{line}”, but your recipe doesn’t. Change it in Edit steps, or let us write it again.',
            rewrite: 'Write it again',
        },
        blocked: {
            title: 'We can’t publish this version',
            body: 'The words are still too close to the original page. Let us write it again, or keep it just for you.',
            bodyBoth:
                'The words are still too close to the original page. Let us write it again, or stop here. Your copy is saved.',
            bodyFull:
                'The words are still too close to the original page. Write it again, or discard this import. It won’t count as one of your imports.',
            bodyFinal:
                'The words are still too close to the original page. We can’t write it again. You can keep it just for you.',
            bodyFinalFull:
                'The words are still too close to the original page. We can’t write it again. Your private recipes are full, so you can only discard this import. It won’t count as one of your imports.',
            bodyFinalBoth:
                'The words are still too close to the original page. We can’t write it again. Your copy is saved.',
        },
        failed: {
            title: 'We couldn’t write the public version this time',
            titleFinal: 'We couldn’t write the public version',
            body: 'Try again, or keep it just for you. You can share it later from the recipe.',
            bodyBoth: 'Your copy is saved. Try again, or share it later from the recipe.',
            bodyFull:
                'We couldn’t write the public version. Try again, or discard this import. It won’t count as one of your imports.',
            bodyFinal: 'We can’t try again for this one. You can keep it just for you.',
            bodyFinalFull:
                'We can’t try again for this one. Your private recipes are full, so you can only discard this import. It won’t count as one of your imports.',
            bodyFinalBoth: 'We can’t try again for this one. Your copy is saved.',
            done: 'Done',
        },
        budget: {
            title: 'We can’t write public versions right now',
            line: 'We can’t write public versions right now. Save it just for you.',
            body: 'Keep it just for you.',
            bodyFull:
                'Your private recipes are full, so you can only discard this import. It won’t count as one of your imports.',
            bodyBoth: 'Your copy is saved. You can share it later from the recipe.',
        },
        checkUnavailable: {
            body: 'We can’t check this version right now. Try again in a moment, or keep it just for you.',
            bodyBoth:
                'We can’t check this version right now. Your copy is saved. Try again in a moment, or share it later from the recipe.',
            bodyFull:
                'We can’t check this version right now. Try again in a moment, or discard this import. It won’t count as one of your imports.',
        },
        full: {
            line: 'You can share this one with everyone. All {limit} of your private recipes are in use, so it can’t be kept just for you.',
            free: 'To make room, delete a private recipe or share one.',
        },
        publicExists: {
            published: 'There’s already a public version of this recipe.',
            link: 'See the public version',
            writing: 'A public version of this recipe is being written.',
            inReview: 'There’s already a public version of this recipe, but it can’t be opened right now.',
        },
        privateOnly: {
            line: 'This one stays just for you. We can’t write a public version of it.',
            paidRecent:
                'This page is still new, so the recipe stays just for you. You can share a public version after {date}.',
            noSteps:
                'There are no steps to write from yet. Save it, add steps in the editor, then share a public version.',
            noSource:
                'This one stays just for you. We can only share a public version of a recipe saved with the link to its page.',
            language: 'This one stays just for you. We can’t write public versions in its language.',
            languageUnsure:
                'This one stays just for you. We can’t tell which language it’s in, so we can’t write a public version of it.',
        },
        deadEnd: {
            title: 'Your private recipes are full',
            body: 'This one can’t be shared right now, and all {limit} of your private recipes are in use.',
            free: 'To make room, delete a private recipe or share one. Then import this one again.',
            close: 'Close',
            closeNote: 'This recipe isn’t saved.',
            closed: 'Import cancelled. Nothing was saved.',
        },
        unknown: {
            title: 'We can’t show this page',
            bodyWeb:
                'This page may be out of date. Load it again. If that doesn’t help, look for the recipe in My recipes.',
            bodyApp: 'Your app may be out of date. Update it, or look for the recipe in My recipes.',
            goToMyRecipes: 'Go to My recipes',
        },
        refusedWord: {
            mixedScripts: '“{word}” mixes letters from two alphabets',
            lookAlike: '“{word}” has a sign that doesn’t belong in a word',
            direction: '“{word}” has a hidden sign that changes its reading order',
            hiddenInStep: 'Step {count} has a hidden sign that changes its reading order',
            hiddenInName: 'The recipe name has a hidden sign that changes its reading order',
            hiddenSomewhere: 'The text has a hidden sign that changes its reading order',
            bodyPublish: 'Type the word again in Edit steps, then publish. Nothing is public yet.',
            bodyPublishName: 'Type the word again in Recipe name, then publish. Nothing is public yet.',
            bodyHiddenPublish: 'Clear it and type it again, then publish.',
            field: 'Type “{word}” again.',
            goTo: 'Go to the word',
            goToPlace: 'Go to the place',
        },
        ageConfirm: {
            title: 'Before you publish',
            body: 'Publishing on Commise is for people 16 or over.',
            yes: 'I’m 16 or over',
            notNow: 'Not now',
        },
        later: {
            action: 'Share a public version',
            failed: 'We couldn’t check this recipe right now. Try again in a moment.',
        },
        offerChanged: {
            line: 'Something changed since you chose. Have a look and pick again.',
        },
        notSent: {
            line: 'That didn’t go through. Try again.',
        },
        itemNotReady: {
            line: 'We’re still getting this recipe ready. Try again in a moment.',
        },
        allowanceRefused: {
            line: {
                one: 'You’ve used your import allowance of {count} recipe in 24 hours. You can import again from {time}. Nothing was saved. This recipe waits for you in To review in My recipes.',
                other: 'You’ve used your import allowance of {count} recipes in 24 hours. You can import again from {time}. Nothing was saved. This recipe waits for you in To review in My recipes.',
            },
        },
        discard: {
            done: 'Import discarded.',
        },
        done: {
            private: '{title} is saved, just for you.',
            public: '{title} is published. We’re checking it now.',
            both: '{title} is saved for you, and the public version is published. We’re checking it now.',
            linkPublic: 'See the public version',
            linkPrivate: 'See my copy',
        },
        yourImports: {
            publicWriting: 'Writing the public version',
            publicReady: 'Public version ready to read',
        },
        publicPage: {
            hiddenOwner: labels['VIEW_HIDDEN_AFTER_REPORT.owner'],
            hiddenReader: labels['VIEW_HIDDEN_AFTER_REPORT.reader'],
            report: labels.REPORT_ACTION,
            reportSignIn: {
                title: labels['REPORT_SIGN_IN.title'],
                body: labels['REPORT_SIGN_IN.body'],
            },
        },
    },
};
