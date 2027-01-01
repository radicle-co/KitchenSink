/**
 * @module resumeTimerView — the words and the line of a Home card's timer (plan 0006-r2, D2). The card draws what this
 * answers and decides nothing itself.
 *
 * @pattern Specification — one pure rule from the timer line to what the card shows and says
 */
import { fillTemplate, pluralOf } from '@commise/i18n';

import type { CookingDurationMessages } from '../messages.js';
import { spokenDuration } from '../timer/timerCopy.js';
import type { TimerLineFill } from '../timerSection/sectionProps.js';
import type { HomeTimerLine } from './homeTimerLine.js';
import type { HomeResumeMessages } from './messages.js';

const MINUTE_MS = 60_000;

export interface ResumeTimerView {
    /** The figure to see first: "43 min", "1 h 05" or "Done". */
    readonly time: string;
    /** The timer's name, or "left" for a running timer without one. */
    readonly name: string | undefined;
    /** "paused", after the name. */
    readonly note: string | undefined;
    /** "2 timers", when there are more. */
    readonly count: string | undefined;
    /** The name stands on its own line, so that the count stays beside the time (D222). */
    readonly nameBelow: boolean;
    /** The whole line as a screen reader says it. */
    readonly spoken: string;
    readonly paused: boolean;
    readonly fraction: number;
    readonly fill: TimerLineFill;
}

export interface ResumeTimerCopy {
    readonly home: HomeResumeMessages;
    readonly duration: CookingDurationMessages;
    readonly locale: string;
}

/** Whole minutes as shown. From an hour they read as in the timer section: "1 h 05". */
function shownTime(minutes: number, duration: CookingDurationMessages): string {
    return minutes < 60
        ? fillTemplate(duration.minutesOnly, { m: minutes })
        : fillTemplate(duration.hoursMinutes, {
              h: Math.floor(minutes / 60),
              m: String(minutes % 60).padStart(2, '0'),
          });
}

/** The spoken line of the first timer. */
function spokenLine(line: HomeTimerLine, { home, duration, locale }: ResumeTimerCopy): string {
    const { label } = line;

    if (line.form === 'done') {
        return label === undefined ? home.unnamedTimerDoneA11y : fillTemplate(home.timerDoneA11y, { label });
    }

    const time = spokenDuration(line.minutes * MINUTE_MS, duration, locale);
    const paused = line.form === 'paused';

    if (label === undefined) {
        return fillTemplate(paused ? home.unnamedTimerPausedA11y : home.unnamedTimerLeftA11y, { time });
    }

    return fillTemplate(paused ? home.timerPausedA11y : home.timerLeftA11y, { label, time });
}

/**
 * What a card shows and says for its timer.
 *
 * @param line - The card's timer line.
 * @param copy - The Home words, the duration words and the locale.
 * @returns The view. Pure.
 */
export function resumeTimerViewOf(line: HomeTimerLine, copy: ResumeTimerCopy): ResumeTimerView {
    const { home, duration, locale } = copy;
    const count = line.more === 0 ? undefined : pluralOf(home.timers, line.more + 1, locale);
    const nameBelow = count !== undefined && line.label !== undefined;
    const first = spokenLine(line, copy);
    const spoken = count === undefined ? first : fillTemplate(home.timerMoreA11y, { line: first, timers: count });

    if (line.form === 'done') {
        return {
            time: home.done,
            name: line.label,
            note: undefined,
            count,
            nameBelow,
            spoken,
            paused: false,
            fraction: 1,
            fill: 'ringing',
        };
    }

    const paused = line.form === 'paused';

    return {
        time: shownTime(line.minutes, duration),
        name: line.label ?? (paused ? undefined : home.left),
        note: paused ? home.paused : undefined,
        count,
        nameBelow,
        spoken,
        paused,
        fraction: line.fraction,
        fill: paused ? 'lineControl' : 'progressFill',
    };
}
