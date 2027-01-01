/**
 * @module alertSessionOf — the reconciler's view of one session: the timer store's ends, names and two commands, with
 * the recipe and the words it is given (S5.U1). It sends `alerted` in the turn it is asked, which is before the store
 * writes `ring`.
 *
 * @pattern Adapter from the timer store to the reconciler's `AlertSession` port
 */
import type { CookingMessages } from '../messages.js';
import type { TimerStore } from '../timer/timerStore.js';
import type { AlertSession } from './createTimerAlerts.js';

/**
 * @param store - The session's timer store.
 * @param recipeOf - The recipe as the app already holds it, or `undefined`. It reads nothing.
 * @param copy - The cooking copy in the app's language now.
 * @returns The session to connect the reconciler to.
 */
export function alertSessionOf(
    store: TimerStore,
    recipeOf: AlertSession['recipeOf'],
    copy: () => CookingMessages,
): AlertSession {
    return {
        onEnded: (listener) => store.onEnded(listener),
        labelOf: (id) => store.getSnapshot().timers.find((timer) => timer.id === id)?.label,
        recipeOf,
        copy,
        alerted: (id, run) => {
            store.command({ kind: 'alerted', id, run });
        },
        alertMissed: (id, run) => {
            store.command({ kind: 'alertMissed', id, run });
        },
    };
}
