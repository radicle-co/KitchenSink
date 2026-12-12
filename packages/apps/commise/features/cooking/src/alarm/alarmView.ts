/**
 * @module alarmView — what the alarm dialog says, worked out from the ringing timer, the open recipe and the clock.
 * Pure, so the web and the phone say the same words.
 *
 * @pattern Presentation Model — the dialog's leaves are props to JSX; every decision about what they say is made here.
 */
import { fillTemplate } from '@commise/i18n';
import { hasStepText, stepWaitsOf } from '@kitchensink/cooking-core';
import type { RingingTimer } from '@kitchensink/cooking-core';

import type { CookingRecipe } from '../cookingViewProps.js';
import type { CookingMessages } from '../messages.js';
import { alarmBodyFallback, alarmHeadlineFallback, rangLine, shownDuration, timerLabel } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';

/** What the alarm dialog draws. */
export interface AlarmView {
    /** "{label} timer · rang {elapsed} ago". */
    readonly overline: string;
    /** "{duration} timer done": the fallback, because no check text is read yet. */
    readonly headline: string;
    /** "Step {n}: {first line}", or `undefined` when the step is not the open recipe's (the S18 case is out). */
    readonly body: string | undefined;
    /** "The recipe says {low} to {high}. Check it now.", only when the step states exactly one range. */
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
}

/**
 * The range a timer's step states, when it states exactly one wait and that wait is a range. Two waits are ambiguous
 * (the range may be the other one), so they state nothing.
 */
function rangeNoteOf(input: AlarmViewInput, lines: readonly string[], stepNumber: number): string | undefined {
    const { timer, recipe, copy } = input;

    if (timer.origin.kind !== 'offer' || lines.length === 0) {
        return undefined;
    }

    const stored = recipe?.steps.filter(({ instruction }) => hasStepText(instruction))[stepNumber - 1]?.timerSeconds;
    const waits = stepWaitsOf({ storedSeconds: stored, lines });
    const only = waits.kind === 'lines' && !waits.unread && waits.waits.length === 1 ? waits.waits[0] : undefined;

    return only?.highSeconds === undefined
        ? undefined
        : fillTemplate(copy.alarm.rangeNote, {
              low: shownDuration(only.seconds * 1000, copy.duration),
              high: shownDuration(only.highSeconds * 1000, copy.duration),
          });
}

/**
 * The alarm for a ringing timer.
 *
 * @param input - The ringing timer, the open recipe, the clock and the copy.
 * @returns The words of the dialog. Pure.
 */
export function alarmView(input: AlarmViewInput): AlarmView {
    const { timer, recipe, nowMs, copy } = input;
    const step = timerStepOf(timer, recipe);
    const first = step.lines[0];

    return {
        overline: rangLine(timerLabel(timer, step, copy.timer), nowMs - timer.endedAt, copy),
        headline: alarmHeadlineFallback(timer.durationMs, copy),
        body: first === undefined ? undefined : alarmBodyFallback(step.number, first, copy),
        rangeNote: rangeNoteOf(input, step.lines, step.number),
        notYet: copy.alarm.notYet,
        stopLabel: copy.alarm.stop,
        add5Label: copy.alarm.add5,
        add10Label: copy.alarm.add10,
    };
}
