import { act } from '@testing-library/react';

/**
 * Runs `event`, then lets the kept store answer: a write waits for the lock, a read and a write, each a microtask hop.
 * Microtasks only, so it also works under fake timers.
 *
 * @param event - The press or render to settle after, when there is one.
 * @sideEffect Runs `event` inside `act`.
 */
export async function settle(event?: () => unknown): Promise<void> {
    await act(async () => {
        event?.();

        for (let hop = 0; hop < 100; hop += 1) {
            await Promise.resolve();
        }
    });
}
