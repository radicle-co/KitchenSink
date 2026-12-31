/**
 * @module @commise/features-recipes/import/choiceMessages — the words of the public version: the choice between a
 * private copy and a public one, the writing, the reading before Publish, and every way it can stop. Web and phone
 * read them as `importMessages.choice`.
 */
import { type LocalizedMessages, type PluralText } from '@commise/i18n';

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
        readonly publicShort: string;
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
        readonly notNowShort: string;
        readonly notNowBoth: string;
        readonly discard: string;
        readonly discardShort: string;
    };
    readonly credit: {
        readonly basedOn: string;
    };
    readonly creditPreview: {
        readonly label: string;
    };
}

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
            publicShort: 'Write it',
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
            notNowShort: 'Just for me',
            notNowBoth: 'Don’t publish',
            discard: 'Discard this import',
            discardShort: 'Discard',
        },
        credit: {
            basedOn: 'Based on a recipe at {site}. Not affiliated.',
        },
        creditPreview: {
            label: 'Your public version will say',
        },
    },
};
