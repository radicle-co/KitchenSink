/**
 * @module homeTimerLine — the one timer line of a Home card (R2): the recipe's first timer in the cook's own order,
 * with its time left in whole minutes, rounded up, and how many others it has.
 *
 * @pattern Selector — a pure read of the kept timers through cooking-core's order
 */
import { activeTimerOf } from '@commise/features-recipes/session';
import type { KeptTimer } from '@commise/features-recipes/session';
import { isWaitingForCook, NO_TIMER, timeLeftFraction, timeLeftMs, timerOrder } from '@kitchensink/cooking-core';
import type { ActiveTimer } from '@kitchensink/cooking-core';

const MINUTE_MS = 60_000;

/**
 * The whole minutes a card shows for a time left, rounded up.
 *
 * @param msLeft - Time left, in ms.
 * @returns Minutes. Pure.
 */
export const shownMinutesOf = (msLeft: number): number => Math.ceil(msLeft / MINUTE_MS);

/**
 * The inverse of {@link shownMinutesOf}: how long until the shown number next changes.
 *
 * @param msLeft - Time left, in ms. More than 0.
 * @returns Ms until the time left shows one minute less. Pure.
 */
export const msUntilShownChange = (msLeft: number): number => msLeft - (shownMinutesOf(msLeft) - 1) * MINUTE_MS;

/** What the line says. `label` is `undefined` until the recipe is read. */
export type HomeTimerLine = { readonly more: number; readonly label: string | undefined } & (
    | {
          readonly form: 'left' | 'paused';
          readonly minutes: number;
          /** The share of the timer's length that is left, from 0 to 1. */
          readonly fraction: number;
      }
    | { readonly form: 'done' }
);

/**
 * Whether a timer reads "done": it waits for the cook, or its end has come and nothing has rung it yet.
 *
 * @param timer - A timer.
 * @param nowMs - The clock, in ms.
 * @returns `true` at or after its end. Pure.
 */
export function isDoneAt(timer: ActiveTimer, nowMs: number): boolean {
    return isWaitingForCook(timer) || (timer.kind === 'running' && timer.endsAt <= nowMs);
}

/**
 * The timer line of one recipe's card.
 *
 * @param timers - The kept timers, of any recipe.
 * @param recipeId - The card's recipe.
 * @param labelOf - Names a timer once the recipe is read.
 * @param nowMs - The clock, in ms.
 * @returns The line, or `undefined` when the recipe has no timer. Pure.
 */
export function homeTimerLineOf(
    timers: readonly KeptTimer[],
    recipeId: string,
    labelOf: ((timer: ActiveTimer) => string | undefined) | undefined,
    nowMs: number,
): HomeTimerLine | undefined {
    const active = timers.filter((timer) => timer.recipeId === recipeId).map(activeTimerOf);
    const first = timerOrder({ ...NO_TIMER, timers: active }).find((entry) => entry.kind === 'live');

    if (first === undefined) {
        return undefined;
    }

    const { timer } = first;
    const shared = { more: active.length - 1, label: labelOf?.(timer) };

    if (isDoneAt(timer, nowMs)) {
        return { ...shared, form: 'done' };
    }

    const minutes = shownMinutesOf(timeLeftMs(timer, nowMs));

    return {
        ...shared,
        form: timer.kind === 'paused' ? 'paused' : 'left',
        minutes,
        // A running timer's line is read at the instant its minutes last changed to, so line and number move together.
        // A paused timer's time stands still, and it has no end to count back from.
        fraction: timeLeftFraction(timer, timer.kind === 'running' ? timer.endsAt - minutes * MINUTE_MS : nowMs),
    };
}
