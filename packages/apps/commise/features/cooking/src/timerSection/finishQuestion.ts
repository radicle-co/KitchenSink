/**
 * @module finishQuestion — what Finish asks while timers of this recipe are not stopped (R31).
 *
 * @pattern Specification — one pure rule; `undefined` means Finish asks nothing
 */
import { pluralOf } from '@commise/i18n';
import type { Labels } from '@commise/ui/label-fit';
import { isWaitingForCook } from '@kitchensink/cooking-core';
import type { ActiveTimer } from '@kitchensink/cooking-core';

import type { TimerSectionMessages } from './timerSectionMessages.js';

/** The question in the dock, and the timers its answers act on. */
export interface FinishQuestionView {
    readonly words: string;
    readonly stop: Labels;
    readonly keep: Labels;
    readonly timers: readonly { readonly id: string; readonly run: number }[];
}

/** What a timer is, as the question names it. */
const stateOf = (timer: ActiveTimer): 'running' | 'paused' | 'done' => (isWaitingForCook(timer) ? 'done' : timer.kind);

/**
 * The Finish question.
 *
 * @param timers - Every live timer, of any recipe.
 * @param recipeId - The recipe the cook finishes: only its timers count.
 * @param copy - The section copy.
 * @param locale - The locale that picks the plural form.
 * @returns The question, or `undefined` when this recipe has no timer. Pure.
 */
export function finishQuestionOf(
    timers: readonly ActiveTimer[],
    recipeId: string,
    copy: TimerSectionMessages,
    locale: string,
): FinishQuestionView | undefined {
    const mine = timers.filter((timer) => timer.recipeId === recipeId);
    const states = [...new Set(mine.map(stateOf))];
    const first = states.at(0);

    if (first === undefined) {
        return undefined;
    }

    const text = states.length === 1 ? copy.finish[first] : copy.finish.notStopped;
    const one = mine.length === 1;

    return {
        words: pluralOf(text, mine.length, locale),
        stop: [one ? copy.finish.stopOne : copy.finish.stopAll],
        keep: [one ? copy.finish.keepOne : copy.finish.keepAll],
        timers: mine.map(({ id, run }) => ({ id, run })),
    };
}
