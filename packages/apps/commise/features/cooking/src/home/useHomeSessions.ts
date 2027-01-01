'use client';

/**
 * @module useHomeSessions — the open dishes in the order Home draws them (D3 of plan 0006-r2): a list of the ids seen,
 * started again on each visit. A card never moves while the cook looks at it.
 *
 * @pattern Selector — the drawn list is derived from the kept record and the ids seen
 */
import { useKeptSession } from '@commise/features-recipes/session';
import { useState } from 'react';

import { homeSessionsOf, reconcileOrder, type HomeSession } from './homeSessions.js';
import { useHomeClock } from './useHomeClock.js';

export interface HomeSessionList {
    /** The open sessions, in the order they are drawn. Empty while the record is not read. */
    readonly sessions: readonly HomeSession[];
    readonly nowMs: number;
    /**
     * Changes only when a new visit has another order, so the strip starts at its first card again (designer2). An End,
     * an Undo and a card that goes away keep it.
     */
    readonly stripKey: number;
}

interface Order {
    readonly seen: readonly string[];
    readonly visit: number;
    readonly stripKey: number;
}

/**
 * The open sessions in drawn order.
 *
 * @param visit - Counts the visits of Home; the host counts them.
 * @returns The sessions, the clock and the strip's key.
 */
export function useHomeSessions(visit: number): HomeSessionList {
    const { doc } = useKeptSession();
    const clock = useHomeClock(doc, visit);
    const [order, setOrder] = useState<Order>(() => ({ seen: [], visit: clock.visit, stripKey: 0 }));
    const open = doc === undefined ? [] : homeSessionsOf(doc, new Date(clock.nowMs).toISOString());
    const ids = open.map(({ recipeId }) => recipeId);
    let next = order;

    if (clock.visit !== order.visit) {
        const before = reconcileOrder(order.seen, ids).shown;
        const moved = before.some((id, at) => id !== ids[at]);

        next = { seen: ids, visit: clock.visit, stripKey: order.stripKey + (moved ? 1 : 0) };
    } else {
        const { seen } = reconcileOrder(order.seen, ids);

        if (seen.length !== order.seen.length) {
            next = { ...order, seen };
        }
    }

    // State replaced during render, as React allows for state derived from a changed input; no effect, no ref.
    if (next !== order) {
        setOrder(next);
    }

    const byId = new Map(open.map((session) => [session.recipeId, session]));

    return {
        sessions: next.seen.flatMap((id) => byId.get(id) ?? []),
        nowMs: clock.nowMs,
        stripKey: next.stripKey,
    };
}
