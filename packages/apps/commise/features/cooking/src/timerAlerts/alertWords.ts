/**
 * @module alertWords — what an alert says: which food, and where (plan 0020, R11 and KTD8). The name comes from the
 * same rule as the timer's row. Pure.
 *
 * ⚠️ DELIBERATE — ADR-0117: these words go to the phone, and never to our record, a log or an error report.
 */
import { fillTemplate } from '@commise/i18n';
import type { ActiveTimer } from '@kitchensink/cooking-core';

import type { CookingRecipe } from '../cookingViewProps.js';
import type { CookingMessages } from '../messages.js';
import { timerNameOf } from '../timer/timerCopy.js';
import { timerStepOf } from '../timer/timerStep.js';

/** The parts of a recipe an alert needs, from what is at hand. */
export type AlertRecipe = Pick<CookingRecipe, 'title' | 'steps'>;

/**
 * The title and text of a timer's alert.
 *
 * @param timer - The timer, with the typed name when this process still has it.
 * @param recipe - The timer's recipe when it is at hand.
 * @param copy - The cooking copy, in the app's language.
 * @returns Both texts, never empty. Pure.
 */
export function alertWords(
    timer: ActiveTimer,
    recipe: AlertRecipe | undefined,
    copy: CookingMessages,
): { readonly title: string; readonly body: string } {
    const step = timerStepOf(timer, recipe && { id: timer.recipeId, steps: recipe.steps });
    const name = timerNameOf(timer, step, copy.timer);
    const n = step.number;
    const title = name.isFallback
        ? fillTemplate(copy.alerts.stepDone, { n })
        : fillTemplate(copy.alerts.done, { name: name.text });

    if (recipe === undefined) {
        return { title, body: fillTemplate(copy.timer.stepLabel, { n }) };
    }

    return {
        title,
        body: name.isFallback ? recipe.title : fillTemplate(copy.alerts.place, { recipe: recipe.title, n }),
    };
}
