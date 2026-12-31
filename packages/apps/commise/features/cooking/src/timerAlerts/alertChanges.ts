/**
 * @module alertChanges — the alerts that must exist, compared with the alerts the phone names (plan 0020, KTD1 to
 * KTD4). The comparison reads the run and the end, never the words.
 *
 * @pattern Reconciler — the pure comparison; `createTimerAlerts` does the effect
 */
import { isWaitingForCook, type ActiveTimer, type RunningTimer } from '@kitchensink/cooking-core';

import type { PhoneAlert } from './alertPhone.js';

/** One alert to set. `listed` is the phone's alert for the same run and end: its words are kept. */
export interface AlertToSet {
    readonly timer: RunningTimer;
    readonly listed?: PhoneAlert;
}

/** What to do with the phone. A set replaces the alert of the same id, so it never needs a cancel. */
export interface AlertChanges {
    readonly set: readonly AlertToSet[];
    readonly cancel: readonly string[];
}

/** Whether an alert is for this run and end of the timer. */
export const isAlertOf = (alert: PhoneAlert, timer: RunningTimer): boolean =>
    alert.id === timer.id && alert.run === timer.run && alert.endsAt === timer.endsAt;

/**
 * The difference between the timers and the phone's alerts.
 *
 * @param timers - The timers of the record.
 * @param listed - The phone's alerts still to come.
 * @param setHere - The alerts this process set, by id. Any other is set again, because Android can name an alert that
 *   no longer exists.
 * @param inFront - Whether the app is in front. While away, the alert of a timer that ended by itself is left alone.
 * @returns The alerts to set and the ids to cancel. Pure.
 */
export function alertChanges(
    timers: readonly ActiveTimer[],
    listed: readonly PhoneAlert[],
    setHere: ReadonlyMap<string, PhoneAlert>,
    inFront: boolean,
): AlertChanges {
    const set = timers.flatMap((timer): AlertToSet[] => {
        if (timer.kind !== 'running') {
            return [];
        }

        const same = listed.find((alert) => isAlertOf(alert, timer));

        if (same === undefined) {
            return [{ timer }];
        }

        const here = setHere.get(timer.id);

        return here !== undefined && isAlertOf(here, timer) ? [] : [{ timer, listed: same }];
    });
    const cancel = listed.flatMap((alert) => {
        const timer = timers.find(({ id }) => id === alert.id);
        const stays =
            timer !== undefined &&
            (timer.kind === 'running' || (!inFront && timer.run === alert.run && isWaitingForCook(timer)));

        return stays ? [] : [alert.id];
    });

    return { set, cancel };
}
