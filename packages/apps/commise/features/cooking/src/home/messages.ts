/**
 * @module home/messages — what the "Pick up where you left off" cards say, on both platforms (designer D35, D38, D2 of
 * plan 0006-r2).
 */
import type { LocalizedMessages, PluralText } from '@commise/i18n';

export interface HomeResumeMessages {
    /** The section's heading, and the spoken name of its list. */
    readonly title: string;
    /** Once for the section, while a card cannot read its recipe offline. */
    readonly offline: string;
    /** The name of a card whose recipe cannot be read. */
    readonly unnamed: string;
    /** The one line of a card whose recipe is gone or has no steps. */
    readonly unavailable: string;
    /** "Step 4 of 6" (contains `{n}` and `{m}`). */
    readonly step: string;
    /** "Step 4" (contains `{n}`). */
    readonly stepOnly: string;
    readonly continueCooking: string;
    /** Shown where {@link continueCooking} does not fit. */
    readonly continueShort: string;
    /** The spoken name of Continue (contains `{recipe}`). */
    readonly continueA11y: string;
    readonly continueA11yUnnamed: string;
    /** In the time's place once a timer has ended. */
    readonly done: string;
    /** In the name's place of a running timer with no name. */
    readonly left: string;
    /** After a paused timer's name, and alone for a paused timer with none. */
    readonly paused: string;
    readonly timers: PluralText;
    /** The spoken timer line: `{label}` and `{time}`, the time that is left. */
    readonly timerLeftA11y: string;
    readonly timerPausedA11y: string;
    readonly timerDoneA11y: string;
    readonly unnamedTimerLeftA11y: string;
    readonly unnamedTimerPausedA11y: string;
    readonly unnamedTimerDoneA11y: string;
    /** Added after the spoken line when there are more timers (contains `{line}` and `{timers}`). */
    readonly timerMoreA11y: string;
    /** The name of the menu sheet's Close control. */
    readonly close: string;
    readonly actionsA11y: string;
    readonly actionsA11yUnnamed: string;
    /** Said once when a card goes without a press on this screen (contains `{recipe}`). */
    readonly ended: string;
    readonly endedUnnamed: string;
    readonly showAll: string;
    readonly showAllA11y: string;
}

export const homeResumeMessages: LocalizedMessages<HomeResumeMessages> = {
    en: {
        title: 'Pick up where you left off',
        offline: 'You’re offline. Recipe names and photos load when you’re back online.',
        unnamed: 'A recipe you were cooking',
        unavailable: 'This recipe is no longer available.',
        step: 'Step {n} of {m}',
        stepOnly: 'Step {n}',
        continueCooking: 'Continue cooking',
        continueShort: 'Continue',
        continueA11y: 'Continue cooking {recipe}',
        continueA11yUnnamed: 'Continue cooking this recipe',
        done: 'Done',
        left: 'left',
        paused: 'paused',
        timers: { one: '{count} timer', other: '{count} timers' },
        timerLeftA11y: '{label}, {time} left',
        timerPausedA11y: '{label}, paused, {time} left',
        timerDoneA11y: '{label} is done',
        unnamedTimerLeftA11y: 'Timer, {time} left',
        unnamedTimerPausedA11y: 'Timer, paused, {time} left',
        unnamedTimerDoneA11y: 'Timer is done',
        timerMoreA11y: '{line}. {timers}',
        close: 'Close',
        actionsA11y: 'More actions for {recipe}',
        actionsA11yUnnamed: 'More actions for this cooking session',
        ended: 'Your {recipe} session ended.',
        endedUnnamed: 'A cooking session ended.',
        showAll: 'Show all {count}',
        showAllA11y: 'Show all {count} cooking sessions',
    },
};
