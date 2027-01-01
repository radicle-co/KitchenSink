'use client';

/**
 * @module useHoldingTimers — the timers that keep the screen on: those that count down or ring.
 */
import type { ActiveTimer } from '@kitchensink/cooking-core';

import { useCookingTimers } from './useCookingTimers.js';

/**
 * The timers that count down or ring, in list order. A paused timer, and one that ended while the cook was away, hold
 * nothing.
 *
 * @returns The timers; empty when none holds the screen.
 * @throws {Error} When no `TimerProvider` is above.
 */
export function useHoldingTimers(): readonly ActiveTimer[] {
    const { order } = useCookingTimers();

    return order.flatMap((entry) =>
        entry.kind === 'live' && (entry.timer.kind === 'running' || entry.timer.kind === 'ringing')
            ? [entry.timer]
            : [],
    );
}
