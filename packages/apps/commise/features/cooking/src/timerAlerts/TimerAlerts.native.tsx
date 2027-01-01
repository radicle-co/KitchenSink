/**
 * @module TimerAlerts — connects the process's one alert reconciler to this session's timer store, and gives it to the
 * screens (S5.U1). Mounted directly inside `TimerProvider`. Leaving the tree lets go of the session only: the
 * reconciler keeps hearing the record, so a sign-out still removes the phone's alerts.
 *
 * @pattern Composition root over the reconciler, which the Profile row and the tap read through context
 */
import { useMessages } from '@commise/i18n/react';
import { useEffect, type ReactElement, type ReactNode } from 'react';

import { cookingMessages } from '../messages.js';
import { useTimerStore } from '../timer/useTimerStore.js';
import { alertSessionOf } from './alertSessionOf.js';
import type { AlertSession, TimerAlerts as Reconciler } from './createTimerAlerts.js';
import { TimerAlertsContext } from './timerAlertsContext.js';

/** What the component is given. */
export interface TimerAlertsProps {
    /** The process's reconciler, built by the app root. */
    readonly alerts: Reconciler;
    /** The recipe as the app already holds it, with no read. A stable function. */
    readonly recipeOf: AlertSession['recipeOf'];
    readonly children: ReactNode;
}

/**
 * @param props - The reconciler, the recipe lookup and the subtree.
 * @returns The subtree under the reconciler's context.
 * @sideEffect Connects the session while mounted.
 * @componentKind orchestration
 */
export function TimerAlerts({ alerts, recipeOf, children }: TimerAlertsProps): ReactElement {
    const store = useTimerStore();
    const copy = useMessages(cookingMessages);

    useEffect(() => alerts.connect(alertSessionOf(store, recipeOf, () => copy)), [alerts, store, recipeOf, copy]);

    return <TimerAlertsContext value={alerts}>{children}</TimerAlertsContext>;
}
