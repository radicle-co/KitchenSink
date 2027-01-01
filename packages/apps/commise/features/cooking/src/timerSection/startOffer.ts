/**
 * @module startOffer — what stands where a step offers a timer: Start, the started line, the done line, or nothing
 * (R46, R47, R56). The line it stands under is derived from the stored time (KTD12).
 *
 * @pattern Specification — one pure rule over the step and the timer list
 */
import { fillTemplate } from '@commise/i18n';
import type { Labels } from '@commise/ui/label-fit';
import { isWaitingForCook, isValidTimerMs, sourceLineOf, TIMER_LIMIT } from '@kitchensink/cooking-core';
import type { ActiveTimer } from '@kitchensink/cooking-core';

import type { CookingDurationMessages } from '../messages.js';
import { shownDuration } from '../timer/timerCopy.js';
import type { TimerSectionMessages } from './timerSectionMessages.js';

/** What stands where the step offers a timer. `lineIndex` undefined: at the end of the step. */
export type StartOffer =
    | { readonly kind: 'none' }
    | {
          readonly kind: 'start';
          readonly lineIndex: number | undefined;
          readonly seconds: number;
          readonly labels: Labels;
          readonly refusal: string | undefined;
      }
    | {
          readonly kind: 'started';
          readonly lineIndex: number | undefined;
          readonly words: Labels;
          /** What the screen reader says of the line, which the focus reads. */
          readonly spoken: string;
      }
    | {
          readonly kind: 'done';
          readonly lineIndex: number | undefined;
          readonly words: Labels;
          readonly spoken: string;
      };

/** What the offer is made from. */
export interface StartOfferInput {
    readonly recipeId: string;
    /** The 0-based index among the steps with text. */
    readonly stepIndex: number;
    readonly lines: readonly string[];
    /** The step's stored timer, in seconds. */
    readonly timerSeconds: number | undefined;
    readonly timers: readonly ActiveTimer[];
    /** The last Start on this step was refused at the limit. */
    readonly refused: boolean;
    readonly copy: TimerSectionMessages;
    readonly duration: CookingDurationMessages;
}

/** "5 minute timer started". A length that is not whole minutes under an hour is said as it is shown. */
function startedSpoken(seconds: number, { copy, duration }: StartOfferInput): string {
    return seconds % 60 === 0 && seconds < 3600
        ? fillTemplate(copy.start.startedSpoken, { count: seconds / 60 })
        : fillTemplate(copy.start.started, { duration: shownDuration(seconds * 1000, duration) });
}

/**
 * The offer of a step.
 *
 * @param input - The step, the timer list and the copy.
 * @returns Nothing without a stored time; else Start, unless the step's own offered timer exists. Pure.
 */
export function startOffer(input: StartOfferInput): StartOffer {
    const { recipeId, stepIndex, lines, timerSeconds, timers, refused, copy } = input;

    if (timerSeconds === undefined || !isValidTimerMs(timerSeconds * 1000)) {
        return { kind: 'none' };
    }

    const lineIndex = sourceLineOf({ lines, timerSeconds, lineIndex: null })?.index;
    const duration = shownDuration(timerSeconds * 1000, input.duration);
    const own = timers.find(
        (timer) => timer.recipeId === recipeId && timer.stepIndex === stepIndex && timer.origin.kind === 'offer',
    );

    if (own === undefined) {
        return {
            kind: 'start',
            lineIndex,
            seconds: timerSeconds,
            labels: [fillTemplate(copy.start.start, { duration })],
            refusal:
                refused && timers.length >= TIMER_LIMIT
                    ? fillTemplate(copy.start.limit, { count: TIMER_LIMIT })
                    : undefined,
        };
    }

    const done = fillTemplate(copy.start.done, { duration });

    return isWaitingForCook(own)
        ? { kind: 'done', lineIndex, words: [done, copy.start.doneShort], spoken: done }
        : {
              kind: 'started',
              lineIndex,
              words: [fillTemplate(copy.start.started, { duration }), copy.start.startedShort],
              spoken: startedSpoken(timerSeconds, input),
          };
}
