/**
 * @module exitMessage — what cooking mode says when the cook leaves with timers of this recipe still counting or
 * paused. A pure rule, so the web and the phone say the same thing for the same state.
 *
 * @pattern Specification — one pure predicate over the timer state decides whether, and what, to say
 */
import { fillTemplate, pluralOf } from '@commise/i18n';
import { timeLeftMs, timerOrder } from '@kitchensink/cooking-core';
import type { ActiveTimer, TimerState } from '@kitchensink/cooking-core';

import type { CookingRecipe } from '../cookingViewProps.js';
import type { CookingMessages } from '../messages.js';
import { timerLabel } from './timerCopy.js';
import { timerStepOf } from './timerStep.js';

/**
 * How long the exit message stays, in ms. Two sentences take about this long to read (designer); the house Undo
 * default (`DEFAULT_SNACKBAR_MS`) is shorter and is left alone.
 */
export const EXIT_MESSAGE_MS = 8000;

/** What {@link exitMessageOf} reads. */
export interface ExitMessageInput {
    readonly state: TimerState;
    /** The recipe id of the route: only this recipe's timers count, so it is known also while the recipe loads. */
    readonly recipeId: string;
    /** The recipe once it is read, to name an offered timer by its line; `undefined` while it loads. */
    readonly recipe: Pick<CookingRecipe, 'id' | 'steps'> | undefined;
    readonly copy: Pick<CookingMessages, 'exit' | 'timer'>;
    /** Chooses the plural form of the counts. */
    readonly locale: string;
    readonly nowMs: number;
}

/** The sentence for one timer, named. */
function oneTimer(timer: ActiveTimer, input: ExitMessageInput): string {
    const label = timerLabel(timer, timerStepOf(timer, input.recipe), input.copy.timer);

    return fillTemplate(timer.kind === 'running' ? input.copy.exit.timerRunning : input.copy.exit.timerPaused, {
        label,
    });
}

/**
 * The exit message, or nothing to say.
 *
 * @param input - The timer state, the route's recipe id, the recipe if read, the copy and now.
 * @returns For one timer, a sentence naming it by its typed label, else by its line, else by its step; for several,
 *   their counts; `undefined` when no timer of this recipe is running with time left or paused. A ringing or
 *   ended-away timer already has the cook's attention. Pure.
 */
export function exitMessageOf(input: ExitMessageInput): string | undefined {
    const ofThisRecipe = timerOrder(input.state).flatMap((entry) =>
        entry.kind === 'live' && entry.timer.recipeId === input.recipeId ? [entry.timer] : [],
    );
    const running = ofThisRecipe.filter((timer) => timer.kind === 'running' && timeLeftMs(timer, input.nowMs) > 0);
    const paused = ofThisRecipe.filter((timer) => timer.kind === 'paused');
    const live = [...running, ...paused];
    const first = live.at(0);

    if (first === undefined) {
        return undefined;
    }

    if (live.length === 1) {
        return oneTimer(first, input);
    }

    const { exit } = input.copy;

    if (running.length === 0) {
        return fillTemplate(exit.timersPaused, { count: String(paused.length) });
    }

    return fillTemplate(paused.length === 0 ? exit.onlyRunning : exit.runningAndPaused, {
        running: pluralOf(exit.runningCount, running.length, input.locale),
        paused: pluralOf(exit.pausedCount, paused.length, input.locale),
        rings: pluralOf(exit.rings, running.length, input.locale),
    });
}
