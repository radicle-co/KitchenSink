/**
 * @module timerSectionMessages — the words of the timer section, the open section, Start and the Finish question, on
 * both platforms. A count is a `{ one, other }` pair with `{count}`.
 */
import type { LocalizedMessages, PluralText } from '@commise/i18n';

/** A sentence that differs for a finger and a mouse. */
interface PressWords {
    readonly tap: string;
    readonly click: string;
}

/** Every string the timer section says. */
export interface TimerSectionMessages {
    /** How long ago a timer ended. */
    readonly ago: {
        /** Contains `{m}`. */
        readonly minutes: string;
        /** Contains `{h}` and `{m}`, the minutes as two digits. */
        readonly hours: string;
    };
    /** The closed section. */
    readonly bar: {
        readonly count: PluralText;
        readonly paused: string;
        readonly done: string;
        readonly tapToSilence: PressWords;
        readonly silence: string;
        readonly tapToOpen: PressWords;
        readonly justNow: string;
        /** Spoken (contains `{name}`, `{remaining}`). */
        readonly counting: string;
        /** Spoken (contains `{name}`, `{remaining}`). */
        readonly countingPaused: string;
        /** Spoken (contains `{count}`). */
        readonly running: string;
        /** Spoken (contains `{names}`). */
        readonly ringing: string;
        /** Spoken (contains `{names}`, `{ago}`). */
        readonly ended: string;
        /** A running timer of another recipe (contains `{name}`, `{recipe}`). */
        readonly nameWithRecipe: string;
        /** Two sentences, one after the other (contains `{first}`, `{next}`). */
        readonly sentences: string;
        /** The end of the spoken words (contains `{words}`). */
        readonly lastSentence: string;
        /** Spoken, the first and the last words of the section's name. */
        readonly timers: string;
        readonly open: string;
        readonly silenceAndOpen: string;
    };
    /** The open section and its rows. */
    readonly tray: {
        readonly none: string;
        /** Contains `{n}`. */
        readonly step: string;
        /** Contains `{n}`. */
        readonly pausedStep: string;
        readonly paused: string;
        /** A paused row of another recipe (contains `{recipe}`). */
        readonly pausedRecipe: string;
        readonly cancelled: string;
        readonly anotherRecipe: string;
        /** A refused Undo (contains `{count}`, the limit). */
        readonly limitUndo: string;
        readonly doneJustNow: string;
        /** Contains `{ago}`. */
        readonly doneAgo: string;
        /** Spoken (contains `{name}`, `{remaining}`). */
        readonly running: string;
        /** Spoken (contains `{name}`, `{remaining}`). */
        readonly pausedRow: string;
        /** Spoken (contains `{name}`). */
        readonly doneRow: string;
        /** Spoken (contains `{name}`). */
        readonly cancelledRow: string;
        /** Spoken, the step of a row (contains `{n}`). */
        readonly spokenStep: string;
        /** The button that closes the open section. */
        readonly close: string;
        /** Contains `{label}`. */
        readonly undoA11y: string;
        readonly stop: string;
        /** The spoken "+ 5 min" (contains `{label}`). */
        readonly addA11y: string;
        /** Spoken, a row and then its step or recipe (contains `{words}`, `{place}`). */
        readonly spokenPlace: string;
    };
    /** The one hint of the first timer. */
    readonly hint: {
        readonly tap: string;
        readonly click: string;
    };
    /** Start and the line that takes its place. */
    readonly start: {
        /** Contains `{duration}`. */
        readonly start: string;
        /** Contains `{duration}`. */
        readonly started: string;
        /** What is said once after Start (contains `{count}`, whole minutes). */
        readonly startedSpoken: string;
        readonly startedShort: string;
        /** Contains `{duration}`. */
        readonly done: string;
        readonly doneShort: string;
        /** A refused Start (contains `{count}`, the limit). */
        readonly limit: string;
    };
    /** The question Finish asks while timers of this recipe are not stopped. */
    readonly finish: {
        readonly running: PluralText;
        readonly paused: PluralText;
        readonly done: PluralText;
        /** A mix of kinds. It is never asked for one timer. */
        readonly notStopped: PluralText;
        readonly stopOne: string;
        readonly stopAll: string;
        readonly keepOne: string;
        readonly keepAll: string;
    };
}

export const timerSectionMessages: LocalizedMessages<TimerSectionMessages> = {
    en: {
        ago: { minutes: '{m} min ago', hours: '{h} h {m} min ago' },
        bar: {
            count: { one: '{count} timer', other: '{count} timers' },
            paused: 'paused',
            done: 'done',
            tapToSilence: { tap: 'Tap to silence', click: 'Click to silence' },
            silence: 'Silence',
            tapToOpen: { tap: 'Tap to open', click: 'Click to open' },
            justNow: 'Just now',
            counting: '{name}, {remaining} left',
            countingPaused: '{name}, paused, {remaining} left',
            running: '{count} running',
            ringing: '{names} done',
            ended: '{names} done, {ago}',
            nameWithRecipe: '{name}, {recipe}',
            sentences: '{first}. {next}',
            lastSentence: '{words}.',
            timers: 'Timers',
            open: 'Open',
            silenceAndOpen: 'Silence and open',
        },
        tray: {
            none: 'No timers',
            step: 'Step\u00a0{n}',
            pausedStep: 'Paused, step\u00a0{n}',
            paused: 'Paused',
            pausedRecipe: 'Paused, {recipe}',
            cancelled: 'Timer cancelled',
            anotherRecipe: 'Another recipe',
            limitUndo: 'You can run {count} timers at once. Stop one, then press Undo.',
            doneJustNow: 'Done just now',
            doneAgo: 'Done {ago}',
            running: '{name}, {remaining} left',
            pausedRow: '{name}, paused, {remaining} left',
            doneRow: '{name} timer done',
            cancelledRow: '{name} timer cancelled',
            spokenStep: 'step\u00a0{n}',
            close: 'Close',
            undoA11y: 'Undo, {label} timer',
            stop: 'Stop',
            addA11y: '+ 5 min, {label} timer',
            spokenPlace: '{words}, {place}',
        },
        hint: {
            tap: 'Tap it below to pause or cancel.',
            click: 'Click it below to pause or cancel.',
        },
        start: {
            start: 'Start {duration}',
            started: '{duration} timer started',
            startedSpoken: '{count} minute timer started',
            startedShort: 'Timer started',
            done: '{duration} timer done',
            doneShort: 'Timer done',
            limit: 'You can run {count} timers at once. Stop one to add another.',
        },
        finish: {
            running: { one: '1 timer still running', other: '{count} timers still running' },
            paused: { one: '1 timer paused', other: '{count} timers paused' },
            done: { one: '1 timer done', other: '{count} timers done' },
            notStopped: { one: '1 timer not stopped', other: '{count} timers not stopped' },
            stopOne: 'Stop it',
            stopAll: 'Stop all',
            keepOne: 'Keep it',
            keepAll: 'Keep them',
        },
    },
};
