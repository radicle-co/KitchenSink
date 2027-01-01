/**
 * @module homeSessions — which open sessions Home's cards are for, and in what order. The order is taken on a visit
 * and held while Home is shown (R3): {@link reconcileOrder} only appends new ids and hides ended ones.
 *
 * @pattern Selector — pure reads of the kept record
 */
import { activeTimerOf, sessionClock } from '@commise/features-recipes/session';
import type { CookingEntry, KeptDocument, KeptTimer } from '@commise/features-recipes/session';

import { isDoneAt } from './homeTimerLine.js';

/** One open cooking session and its recipe's timers. */
export interface HomeSession {
    readonly recipeId: string;
    readonly entry: CookingEntry;
    readonly timers: readonly KeptTimer[];
}

/** Every id seen since the visit began, in card order, and the ones of those open now. */
export interface HomeOrder {
    readonly seen: readonly string[];
    readonly shown: readonly string[];
}

/**
 * The open sessions, in the order a visit shows them: a done timer first, then the latest touch, then the recipe id.
 *
 * @param doc - The kept record.
 * @param now - ISO instant.
 * @returns The `cooking` entries the clock has not ended. A ticks-only entry is not a session. Pure.
 */
export function homeSessionsOf(doc: KeptDocument, now: string): readonly HomeSession[] {
    const nowMs = Date.parse(now);

    return Object.entries(doc.entries)
        .flatMap(([recipeId, entry]) => {
            if (entry.kind !== 'cooking') {
                return [];
            }

            const timers = doc.timers.filter((timer) => timer.recipeId === recipeId);

            if (sessionClock(entry, timers, now) === 'ended') {
                return [];
            }

            const done = timers.some((timer) => isDoneAt(activeTimerOf(timer), nowMs));

            return [{ session: { recipeId, entry, timers }, done, touched: Date.parse(entry.lastTouch) }];
        })
        .sort(
            (a, b) =>
                Number(b.done) - Number(a.done) ||
                b.touched - a.touched ||
                a.session.recipeId.localeCompare(b.session.recipeId),
        )
        .map(({ session }) => session);
}

/**
 * The card order after the set of open sessions changed between visits.
 *
 * @param seen - The ids seen since the visit began.
 * @param liveIds - The ids open now.
 * @returns A new id goes last in `seen`, and `shown` is `seen` without the ended ones. An id never leaves `seen`, so
 *   Undo puts its card back in its place. Pure.
 */
export function reconcileOrder(seen: readonly string[], liveIds: readonly string[]): HomeOrder {
    const known = new Set(seen);
    const live = new Set(liveIds);
    const next = [...seen, ...liveIds.filter((id) => !known.has(id))];

    return { seen: next, shown: next.filter((id) => live.has(id)) };
}
