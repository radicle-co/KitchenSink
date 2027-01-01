/**
 * @module page/pageMessages — the words the cooking page adds. Words it shares with today's screens stay in
 * `cookingMessages`, so each is written once.
 */
import type { LocalizedMessages } from '@commise/i18n';

export interface PageMessages {
    /** The place when "Step 2 of 6" does not fit (contains `{current}` and `{total}`). */
    readonly placeShort: string;
    /** The place where even that does not fit, from ten steps on (contains `{current}` and `{total}`). */
    readonly placeSlash: string;
    /** The steps button's name while it shows the full place: it starts with the words on screen (WCAG 2.5.3). */
    readonly placeName: string;
    /** The steps button's name while it shows the short place. */
    readonly placeShortName: string;
    /** The first coming step (contains `{n}`). */
    readonly thenStep: string;
    /** The second coming step (contains `{n}`). */
    readonly afterThat: string;
    /** Each coming step after the second (contains `{n}`). */
    readonly laterStep: string;
    readonly lastStep: string;
    /** The name of the column of coming steps beside the step. */
    readonly comingSteps: string;
}

export const pageMessages: LocalizedMessages<PageMessages> = {
    en: {
        placeShort: '{current} of {total}',
        placeSlash: '{current}/{total}',
        placeName: 'Step\u00a0{current} of {total}, all steps',
        placeShortName: '{current} of {total}, all steps',
        thenStep: 'Then step\u00a0{n}',
        afterThat: 'After that, step\u00a0{n}',
        laterStep: 'Step\u00a0{n}',
        lastStep: 'This is the last step.',
        comingSteps: 'Coming steps',
    },
};
