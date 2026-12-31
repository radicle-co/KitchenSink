/**
 * @module homeSessions — which open sessions Home's cards are for, and in what order. The order is taken on a visit
 * and held while Home is shown (R3): {@link reconcileOrder} only drops, appends and restores.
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

/** The ids as shown, and the index each removed id had, so Undo puts it back. */
export interface HomeOrder {
    readonly order: readonly string[];
    readonly removed: Readonly<Record<string, number>>;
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
 * The shown order after the set of open sessions changed between visits.
 *
 * @param shown - The order as shown.
 * @param liveIds - The ids open now.
 * @returns Ended ids leave and their index is kept; a returning id goes back to it; a new id goes last. Survivors never
 *   move. Pure.
 */
export function reconcileOrder(shown: HomeOrder, liveIds: readonly string[]): HomeOrder {
    const live = new Set(liveIds);
    const order = [...shown.order];
    const removed = new Map(Object.entries(shown.removed));

    for (const id of shown.order) {
        if (!live.has(id)) {
            const index = order.indexOf(id);

            order.splice(index, 1);
            removed.set(id, index);
        }
    }

    for (const id of liveIds) {
        if (!order.includes(id)) {
            order.splice(removed.get(id) ?? order.length, 0, id);
            removed.delete(id);
        }
    }

    return { order, removed: Object.fromEntries(removed) };
}
