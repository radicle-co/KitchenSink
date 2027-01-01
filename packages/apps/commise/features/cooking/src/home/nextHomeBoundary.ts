/**
 * @module nextHomeBoundary — the one instant at which a Home card next changes (R5), so the section sets one timeout
 * and never ticks.
 *
 * @pattern Selector — a pure read of the open sessions
 */
import { activeTimerOf, sessionEndsAt } from '@commise/features-recipes/session';
import { timeLeftMs } from '@kitchensink/cooking-core';

import type { HomeSession } from './homeSessions.js';
import { isDoneAt, msUntilShownChange } from './homeTimerLine.js';

/**
 * The next change: a running timer's shown minutes, its end, or a session's 24-hour end.
 *
 * @param sessions - Every open session, drawn or not.
 * @param nowMs - The clock, in ms.
 * @returns Epoch ms after `nowMs`, or `undefined` with no session. Pure.
 */
export function nextHomeBoundary(sessions: readonly HomeSession[], nowMs: number): number | undefined {
    const boundaries = sessions.flatMap(({ entry, timers }) => [
        sessionEndsAt(entry, timers),
        ...timers
            .map(activeTimerOf)
            .flatMap((timer) =>
                timer.kind !== 'running' || isDoneAt(timer, nowMs)
                    ? []
                    : [nowMs + msUntilShownChange(timeLeftMs(timer, nowMs))],
            ),
    ]);

    return boundaries.length === 0 ? undefined : Math.min(...boundaries);
}
