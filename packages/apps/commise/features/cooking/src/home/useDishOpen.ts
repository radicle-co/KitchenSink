'use client';

/**
 * @module useDishOpen — whether Home's cards would show a dish, by the same rule as the cards.
 *
 * @pattern Selector — derived from the kept record
 */
import { useKeptSession } from '@commise/features-recipes/session';

import { homeSessionsOf } from './homeSessions.js';
import { useHomeClock } from './useHomeClock.js';

/**
 * Whether a dish is open. A record that is not read yet counts as open, so that a button does not show and then go.
 *
 * @returns The answer.
 */
export function useDishOpen(): boolean {
    const { doc } = useKeptSession();
    const clock = useHomeClock(doc, 0);

    return doc === undefined || homeSessionsOf(doc, new Date(clock.nowMs).toISOString()).length > 0;
}
