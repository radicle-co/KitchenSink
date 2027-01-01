/**
 * @module navigation/useTimerAlertTap — a tap on a timer's alert (plan 0020, KTD7): the app hears the timer, and
 * cooking mode opens at its step. The tap that started the app arrives when this subscribes. It waits for the kept
 * record first: before that the timers do not know the timer it is about.
 *
 * @pattern Observer — the phone's taps, answered with the kept store's `cookAtTimer` and the stack rule
 */
import { TimerAlertsContext } from '@commise/features-cooking/mobile';
import { cookAtTimer, settledKeptSnapshot } from '@commise/features-recipes/session';
import { CommonActions } from '@react-navigation/native';
import { useContext, useEffect, type ContextType } from 'react';

import { nativeAlertPhone } from '../notifications/timerAlerts.js';
import { nativeKeptSessionStore } from '../storage/keptSessionStore.js';
import { routesForCooking } from './cookingStack.js';
import { navigationRef } from './navigationRef.js';

/** The process's reconciler, as the screens are given it. */
type Alerts = NonNullable<ContextType<typeof TimerAlertsContext>>;

/** @sideEffect Ends the timer in the record, moves its session and opens cooking mode. */
async function open(alerts: Alerts, timerId: string, run: number): Promise<void> {
    if ((await settledKeptSnapshot(nativeKeptSessionStore)).status !== 'ready') {
        return;
    }

    alerts.tapped(timerId, run);

    const recipeId = await cookAtTimer(nativeKeptSessionStore, timerId);

    if (recipeId === undefined || !navigationRef.isReady()) {
        return;
    }

    // Each kept route is the same object, with its key, so its screen stays mounted.
    navigationRef.dispatch((state) => {
        const routes = routesForCooking(state.routes, recipeId);

        return CommonActions.reset({ ...state, routes, index: routes.length - 1 });
    });
}

/**
 * @param ready - Whether the navigation container is ready to move.
 * @sideEffect Listens to the phone's taps while ready.
 */
export function useTimerAlertTap(ready: boolean): void {
    const alerts = useContext(TimerAlertsContext);

    useEffect(() => {
        if (!ready || alerts === null) {
            return undefined;
        }

        return nativeAlertPhone.onTap(({ id, run }) => void open(alerts, id, run));
    }, [ready, alerts]);
}
