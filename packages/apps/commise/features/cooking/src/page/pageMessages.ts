/**
 * @module page/pageMessages — the words the cooking page adds. Words it shares with today's screens stay in
 * `cookingMessages`, so each is written once.
 */
import type { LocalizedMessages } from '@commise/i18n';

export interface PageMessages {
    /** The place when "Step 2 of 6" does not fit (contains `{current}` and `{total}`). */
    readonly placeShort: string;
    /** Next step when its full label does not fit. */
    readonly nextShort: string;
    /** The first coming step (contains `{n}`). */
    readonly thenStep: string;
    /** The second coming step (contains `{n}`). */
    readonly afterThat: string;
    /** Each coming step after the second (contains `{n}`). */
    readonly laterStep: string;
    readonly lastStep: string;
}

export const pageMessages: LocalizedMessages<PageMessages> = {
    en: {
        placeShort: '{current} of {total}',
        nextShort: 'Next',
        thenStep: 'Then step\u00a0{n}',
        afterThat: 'After that, step\u00a0{n}',
        laterStep: 'Step\u00a0{n}',
        lastStep: 'This is the last step.',
    },
};
