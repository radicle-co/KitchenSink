/**
 * @module nextHomeBoundary — the one instant at which a Home card next changes (R5), so the section sets one timeout
 * and never ticks.
 *
 * @pattern Selector — a pure read of the open sessions
 */
import { sessionEndsAt } from '@commise/features-recipes/session';

import type { HomeSession } from './homeSessions.js';
import { MINUTE_MS } from './homeTimerLine.js';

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
        ...timers.flatMap((timer) => {
            const endsAt = timer.state === 'running' ? Date.parse(timer.endsAt) : undefined;

            // A timer at or past its end has nothing left to count down.
            if (endsAt === undefined || endsAt <= nowMs) {
                return [];
            }

            // The shown minutes are rounded up, so they next change when the time left reaches one minute less.
            const minutesAfter = Math.ceil((endsAt - nowMs) / MINUTE_MS) - 1;

            return [endsAt - minutesAfter * MINUTE_MS];
        }),
    ]);

    return boundaries.length === 0 ? undefined : Math.min(...boundaries);
}
