/**
 * @module page/pageView — what the cooking page draws for a session: the step's lines, the coming steps, the step before
 * and the last step's words. Loading and the notices are `cookingEntryView`'s.
 *
 * @pattern Presentation Model — the page's state derived once for both platforms
 */
import { readDuration, type CookingStep, type ReadingSpan } from '@kitchensink/cooking-core';

import type { CookingRecipe } from '../cookingViewProps.js';
import type { CookingDurationMessages } from '../messages.js';
import { shownDuration } from '../timer/timerCopy.js';
import type { UseCookingSessionResult } from '../useCookingSession.js';
import type { PageMessages } from './pageMessages.js';

/** One line of the current step. */
export interface NowLine {
    readonly text: string;
    readonly ticked: boolean;
    /** The line drawn large. */
    readonly current: boolean;
    /** Where the line's one time stands in `text`. */
    readonly time: ReadingSpan | undefined;
    /** The line a move to the step lands on: the first, so the step opens at its top (R42). */
    readonly focus: boolean;
}

export interface NowStepView {
    readonly number: number;
    readonly total: number;
    readonly lines: readonly NowLine[];
}

export interface ComingStepView {
    readonly number: number;
    readonly lines: readonly string[];
    /** The recipe's stored time, as shown. Never read from the words. */
    readonly time: string | undefined;
}

export interface ComingView {
    /** "Then step n", in full, on every width. */
    readonly next: ComingStepView | undefined;
    /** Every step after that, where the coming steps flow on. */
    readonly later: readonly ComingStepView[];
    /** "After that, step n" on a phone: its first line, once this step's timer was started. */
    readonly afterOnPhone: ComingStepView | undefined;
}

export type PageView =
    | {
          readonly kind: 'step';
          readonly now: NowStepView;
          readonly coming: ComingView;
          readonly previous: ComingStepView | undefined;
          readonly lastWords: string | undefined;
      }
    | { readonly kind: 'end' };

export interface PageViewInput {
    readonly session: Pick<UseCookingSessionResult, 'steps' | 'step' | 'place' | 'status' | 'focusLine' | 'isTicked'>;
    /** The recipe's steps, for their stored times. */
    readonly recipe: Pick<CookingRecipe, 'steps'>;
    /** Whether this step's offered timer is started or done. */
    readonly started: boolean;
    readonly copy: { readonly duration: CookingDurationMessages; readonly lastStep: PageMessages['lastStep'] };
}

const timeOf = (line: string): ReadingSpan | undefined => {
    const reading = readDuration(line);

    return reading.kind === 'one' ? reading.span : undefined;
};

/**
 * @param input - The session, the recipe, whether this step's timer started, and the words.
 * @returns The page's view. Pure.
 */
export function pageViewOf({ session, recipe, started, copy }: PageViewInput): PageView {
    const { steps, step, place, status, focusLine, isTicked } = session;

    if (status === 'complete') {
        return { kind: 'end' };
    }

    const comingOf = (at: CookingStep, index: number): ComingStepView => {
        const seconds = recipe.steps.find(({ stepNumber }) => stepNumber === at.stepNumber)?.timerSeconds;

        return {
            number: index + 1,
            lines: at.lines,
            time: seconds === undefined ? undefined : shownDuration(seconds * 1_000, copy.duration),
        };
    };

    // `position` is 1-based, so the steps after the current one start at that index.
    const after = steps.slice(place.position).map((at, offset) => comingOf(at, place.position + offset));
    const next = after.at(0);
    const later = after.slice(1);
    // Not `at`: the first step's -1 would give the last one.
    const before = place.position > 1 ? steps[place.position - 2] : undefined;
    const second = later.at(0);

    return {
        kind: 'step',
        now: {
            number: place.position,
            total: place.total,
            lines: step.lines.map((text, index) => ({
                text,
                ticked: isTicked(index),
                current: step.lines.length === 1 || index === focusLine,
                // With every line ticked none is current, and a move to the step still needs a place.
                focus: index === 0,
                time: timeOf(text),
            })),
        },
        coming: {
            next,
            later,
            afterOnPhone:
                started && second !== undefined
                    ? { number: second.number, lines: second.lines.slice(0, 1), time: undefined }
                    : undefined,
        },
        previous: before === undefined ? undefined : comingOf(before, place.position - 2),
        lastWords: next === undefined ? copy.lastStep : undefined,
    };
}
