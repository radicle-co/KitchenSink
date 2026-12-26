/**
 * @module alarmView — what the alarm says, worked out from the ringing timer, the open recipe and the clock.
 * Pure, so the web and the phone say the same words.
 *
 * @pattern Presentation Model — the leaves are props to JSX; every decision about what they say is made here.
 */
import { fillTemplate } from '@commise/i18n';
import { sourceLineOf, stepCueLine } from '@kitchensink/cooking-core';
import type { CatalogLanguage, RingingTimer } from '@kitchensink/cooking-core';

import type { CookingRecipe } from '../cookingViewProps.js';
import type { CookingMessages } from '../messages.js';
import {
    alarmBodyFallback,
    alarmHeadlineFallback,
    rangLine,
    rangPart,
    shownDuration,
    timerLabel,
    timerName,
} from '../timer/timerCopy.js';
import type { TimerStep } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';

/** What the alarm draws. */
export interface AlarmView {
    /** "{label} timer · rang {elapsed} ago": the whole line, and the words a screen reader hears. */
    readonly overline: string;
    /** "{label} timer", the first part of {@link overline}, drawn under the headline when the alarm is short. */
    readonly timerName: string;
    /** "rang {elapsed} ago", the second part of {@link overline}, drawn after the words when the alarm is short. */
    readonly rang: string;
    /** "{duration} timer done": the headline stays the length (D3); the check text goes in the body. */
    readonly headline: string;
    /**
     * The cook's own doneness sentence, quoted, else "Step {n}: {first line}"; `undefined` when the step is not the
     * open recipe's (the S18 case is out).
     */
    readonly body: string | undefined;
    /** "The recipe says {low} to {high}. Check it now.", only when the timer's own step line states a range. */
    readonly rangeNote: string | undefined;
    readonly notYet: string;
    readonly stopLabel: string;
    readonly add5Label: string;
    readonly add10Label: string;
}

/** What the view is made from. */
export interface AlarmViewInput {
    readonly timer: RingingTimer;
    /** The recipe now open, or `undefined` when none is. */
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'> | undefined;
    readonly nowMs: number;
    readonly copy: CookingMessages;
    /** The catalog language of that copy, or `undefined` when it is in none: then no step line is quoted. */
    readonly language: CatalogLanguage | undefined;
}

/**
 * The high and low of the range in the one step line the offered timer came from. A range for each repeat ("per side")
 * states no length for this ring.
 */
function rangeNoteOf({ timer, copy }: AlarmViewInput, { lines, timerSeconds }: TimerStep): string | undefined {
    if (timer.origin.kind !== 'offer') {
        return undefined;
    }

    const reading = sourceLineOf({ lines, timerSeconds, lineIndex: timer.origin.lineIndex })?.reading;

    return reading?.highSeconds === undefined || reading.perRepeat === true
        ? undefined
        : fillTemplate(copy.alarm.rangeNote, {
              low: shownDuration(reading.seconds * 1000, copy.duration),
              high: shownDuration(reading.highSeconds * 1000, copy.duration),
          });
}

/** The step line that says how to tell the food is done, quoted, when this is an offered timer and one is certain. */
function cueBodyOf({ timer, copy, language }: AlarmViewInput, { lines, timerSeconds }: TimerStep): string | undefined {
    if (timer.origin.kind !== 'offer' || language === undefined) {
        return undefined;
    }

    const line = stepCueLine({ lines, timerSeconds, lineIndex: timer.origin.lineIndex, language });

    return line === undefined ? undefined : fillTemplate(copy.alarm.cueFromStep, { line });
}

/**
 * The alarm for a ringing timer.
 *
 * @param input - The ringing timer, the open recipe, the clock and the copy.
 * @returns The words of the alarm. Pure.
 */
export function alarmView(input: AlarmViewInput): AlarmView {
    const { timer, recipe, nowMs, copy } = input;
    const step = timerStepOf(timer, recipe);
    const first = step.lines.at(0);
    const label = timerLabel(timer, step, copy.timer);
    const elapsedMs = nowMs - timer.endedAt;

    return {
        overline: rangLine(label, elapsedMs, copy),
        timerName: timerName(label, copy),
        rang: rangPart(elapsedMs, copy),
        headline: alarmHeadlineFallback(timer.durationMs, copy),
        body: cueBodyOf(input, step) ?? (first === undefined ? undefined : alarmBodyFallback(step.number, first, copy)),
        rangeNote: rangeNoteOf(input, step),
        notYet: copy.alarm.notYet,
        stopLabel: copy.alarm.stop,
        add5Label: copy.alarm.add5,
        add10Label: copy.alarm.add10,
    };
}

/** A sentence's own end mark, with only closing quote marks and spaces after it. */
const ENDS_A_SENTENCE = /[.!?][\s\p{Pf}"']*$/u;

/**
 * Words said one after another as one spoken line. A part that already ends a sentence, inside closing quote marks or
 * not, gets no second full stop; nothing is taken from inside a quote, so the cook's own words stay as they are.
 *
 * @param parts - The parts in the order they are said; `undefined` ones are left out.
 * @returns The parts in one line. Pure.
 */
export function spokenLine(parts: readonly (string | undefined)[]): string {
    return parts
        .filter((part): part is string => part !== undefined)
        .map((part, index, said) => (index === said.length - 1 || ENDS_A_SENTENCE.test(part) ? part : `${part}.`))
        .join(' ');
}
