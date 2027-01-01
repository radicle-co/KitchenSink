/**
 * @module The words of "End this session" and its Undo. German follows with the other locales.
 */
import type { LocalizedMessages, PluralText } from '@commise/i18n';

export interface EndSessionMessages {
    /** The End control while the recipe keeps no timer. */
    readonly end: string;
    /** The End control while it keeps timers, which End removes too (`{count}`). */
    readonly endWithTimers: PluralText;
    /** The words on a narrow End control. */
    readonly endShort: string;
    /** Only where `endShort` does not fit (D214). The spoken name stays that of `endShort`. */
    readonly endOnlyShort: string;
    /** Its spoken name while the recipe keeps timers, which holds the words it shows (`{count}`). */
    readonly endShortWithTimers: PluralText;
    /** The message that offers the Undo. */
    readonly ended: string;
    /**
     * An Undo the timer limit refused. It names one timer because `TIMER_LIMIT` is 1: the change that raises the limit
     * replaces it.
     */
    readonly limitUndoOne: string;
    /** An Undo over a newer session of the recipe. Only announced. */
    readonly restoreSkipped: string;
}

export const endSessionMessages: LocalizedMessages<EndSessionMessages> = {
    en: {
        end: 'End this session',
        endWithTimers: { one: 'End this session and its timer', other: 'End this session and its {count} timers' },
        endShort: 'End session',
        endOnlyShort: 'End',
        endShortWithTimers: { one: 'End session and its timer', other: 'End session and its {count} timers' },
        ended: 'Cooking session ended',
        limitUndoOne: 'Only one timer can run at a time. Stop it, then tap Undo.',
        restoreSkipped: 'You are already cooking this recipe, so nothing was undone.',
    },
};
