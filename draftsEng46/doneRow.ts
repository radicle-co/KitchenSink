/**
 * @module doneRow — the cook's own words under a done timer (R25, R30): the doneness sentence when the step has one,
 * else whole step lines from the start until they fill two lines of the row, and the range note when those words do not
 * hold the range.
 *
 * @pattern Presentation Model — every decision about the words of a done row is made here
 */
import { fillTemplate } from '@commise/i18n';
import { labelWidth } from '@commise/ui/label-fit';
import { grownScale } from '@commise/ui/scaled-type';
import { typeRole } from '@commise/ui/tokens/typography';
import { sourceLineOf, stepCueLine } from '@kitchensink/cooking-core';
import type { ActiveTimer, CatalogLanguage } from '@kitchensink/cooking-core';

import type { CookingMessages } from '../messages.js';
import { shownDuration } from '../timer/timerCopy.js';
import type { TimerStep } from '../timer/timerCopy.js';

/** The words under a done timer. */
export interface DoneWords {
    /** Whole sentences of the step, never cut. Empty when the step cannot be read. */
    readonly lines: readonly string[];
    readonly range: string | undefined;
}

/** The lines of words a done row shows when the step has no doneness sentence. */
const WORD_LINES = 2;

/** The one step line an offered timer came from, with its place in the step. */
function offeredLineOf(timer: Pick<ActiveTimer, 'origin'>, { lines, timerSeconds }: TimerStep) {
    return timer.origin.kind === 'offer'
        ? sourceLineOf({ lines, timerSeconds, lineIndex: timer.origin.lineIndex })
        : undefined;
}

/**
 * "The recipe says {low} to {high}. Check it now.", only when the timer's own step line states a range. A range for
 * each repeat ("per side") states no length for this ring.
 *
 * @param timer - Where the timer came from.
 * @param step - The step it is matched to now.
 * @param copy - The range note and the duration words.
 * @returns The note, or `undefined`. Pure.
 */
export function rangeNoteOf(
    timer: Pick<ActiveTimer, 'origin'>,
    step: TimerStep,
    copy: Pick<CookingMessages, 'alarm' | 'duration'>,
): string | undefined {
    const reading = offeredLineOf(timer, step)?.reading;

    return reading?.highSeconds === undefined || reading.perRepeat === true
        ? undefined
        : fillTemplate(copy.alarm.rangeNote, {
              low: shownDuration(reading.seconds * 1000, copy.duration),
              high: shownDuration(reading.highSeconds * 1000, copy.duration),
          });
}

/**
 * The step line that says how to tell the food is done, when this is an offered timer and one is certain.
 *
 * @param timer - Where the timer came from.
 * @param step - The step it is matched to now.
 * @param language - The language of the words around the quote, or `undefined`: then nothing is quoted.
 * @returns The line itself, or `undefined`. Pure.
 */
export function cueLineOf(
    timer: Pick<ActiveTimer, 'origin'>,
    { lines, timerSeconds }: TimerStep,
    language: CatalogLanguage | undefined,
): string | undefined {
    return timer.origin.kind !== 'offer' || language === undefined
        ? undefined
        : stepCueLine({ lines, timerSeconds, lineIndex: timer.origin.lineIndex, language });
}

/** The step's lines from the start until they fill {@link WORD_LINES} lines at this width. */
function firstLines(lines: readonly string[], { width, scale }: DoneRowSpace): readonly string[] {
    const fontPx = typeRole.body.size * grownScale('body', scale);
    let filled = 0;

    // `ceil` of the width never counts more lines than word wrap draws, so the row never shows too few.
    return lines.filter((line) => {
        const before = filled;
        filled += Math.max(1, Math.ceil(labelWidth(line, 'interRegular', fontPx) / width));

        return before < WORD_LINES;
    });
}

/** The room of the words: the row's text column in px, and the cook's text size. */
export interface DoneRowSpace {
    readonly width: number;
    readonly scale: number;
}

/** What the words of a done row are made from. */
export interface DoneRowInput {
    readonly timer: Pick<ActiveTimer, 'origin'>;
    readonly step: TimerStep;
    readonly space: DoneRowSpace;
    readonly copy: Pick<CookingMessages, 'alarm' | 'duration'>;
    readonly language: CatalogLanguage | undefined;
}

/**
 * The words under a done timer.
 *
 * @param input - The timer, its step, the row's room, the copy and the quote language.
 * @returns The lines and the range note. Pure.
 */
export function doneRow({ timer, step, space, copy, language }: DoneRowInput): DoneWords {
    const cue = cueLineOf(timer, step, language);

    if (cue !== undefined) {
        // The cue is the timed line itself, so the quote already holds the range.
        return { lines: [cue], range: undefined };
    }

    const lines = firstLines(step.lines, space);
    const source = offeredLineOf(timer, step);
    const quoted = source !== undefined && source.index < lines.length;

    return { lines, range: quoted ? undefined : rangeNoteOf(timer, step, copy) };
}
