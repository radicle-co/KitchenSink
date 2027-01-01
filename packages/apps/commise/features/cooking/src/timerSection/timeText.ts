/**
 * @module timeText — the one way the timer section, the open section and the step list write a time (R13). The time left
 * is rounded UP before its form is chosen, so a figure is never below the true time.
 *
 * @pattern Specification — one pure rule for every surface that shows a timer's time
 */
import { fillTemplate } from '@commise/i18n';
import { elapsedParts } from '@kitchensink/cooking-core';

import type { CookingDurationMessages } from '../messages.js';
import { countdownFigure, spokenDuration } from '../timer/timerCopy.js';
import type { TimerSectionMessages } from './timerSectionMessages.js';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** From this much time left the figure shows whole minutes. */
const MINUTES_FROM_MS = 10 * MINUTE;

/** The time left as it is shown: whole seconds under 10 minutes, else whole minutes, always rounded up. */
function shownMs(remainingMs: number): number {
    const seconds = Math.ceil(Math.max(0, remainingMs) / SECOND) * SECOND;

    return seconds < MINUTES_FROM_MS ? seconds : Math.ceil(seconds / MINUTE) * MINUTE;
}

/**
 * The time left as the screen writes it: "3:12", "19 min", "1 h 05".
 *
 * @param remainingMs - Time left in ms. Negative reads as zero.
 * @param copy - The duration copy.
 * @returns The figure. Pure.
 */
export function timeText(remainingMs: number, copy: CookingDurationMessages): string {
    const ms = shownMs(remainingMs);

    if (ms < MINUTES_FROM_MS) {
        return countdownFigure(ms);
    }

    return minutesText(ms / MINUTE, copy);
}

/**
 * Whole minutes as a timer's figure writes them: "19 min", "1 h 05".
 *
 * @param minutes - Whole minutes.
 * @param copy - The duration copy.
 * @returns The figure. Pure.
 */
export function minutesText(minutes: number, copy: CookingDurationMessages): string {
    return minutes < 60
        ? fillTemplate(copy.minutesOnly, { m: minutes })
        : fillTemplate(copy.hoursMinutes, {
              h: Math.floor(minutes / 60),
              m: String(minutes % 60).padStart(2, '0'),
          });
}

/**
 * The time left as a screen reader says it, for the same rounded value the figure shows.
 *
 * @param remainingMs - Time left in ms.
 * @param copy - The duration copy.
 * @param locale - The locale that picks the plural form.
 * @returns The words. Pure.
 */
export function spokenTimeLeft(remainingMs: number, copy: CookingDurationMessages, locale: string): string {
    return spokenDuration(shownMs(remainingMs), copy, locale);
}

/**
 * How long ago a timer ended: "2 min ago", "1 h 05 min ago".
 *
 * @param elapsedMs - Ms since the end.
 * @param copy - The "ago" copy.
 * @returns The words, or `undefined` in the first minute, which each surface words for itself. Pure.
 */
export function agoText(elapsedMs: number, copy: TimerSectionMessages['ago']): string | undefined {
    const ago = elapsedParts(elapsedMs);

    if (ago.kind === 'justNow') {
        return undefined;
    }

    return ago.kind === 'minutes'
        ? fillTemplate(copy.minutes, { m: ago.minutes })
        : fillTemplate(copy.hours, { h: ago.hours, m: String(ago.minutes).padStart(2, '0') });
}
