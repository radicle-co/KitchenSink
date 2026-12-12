import { afterEach, beforeEach, vi } from 'vitest';

/**
 * Drives the fake clock one millisecond at a time until `work` settles, so timer order is set by the test and not by
 * load. The caller has installed fake timers.
 *
 * @param work - The promise to settle.
 * @returns What `work` resolves to.
 * @throws When `work` rejects, or does not settle within 10000 fake milliseconds.
 * @sideEffect Advances the fake clock.
 */
export async function drive<T>(work: Promise<T>): Promise<T> {
    const state = { settled: false };
    const tracked = work.finally(() => {
        state.settled = true;
    });
    tracked.catch(() => undefined);

    for (let step = 0; step < 10_000 && !state.settled; step += 1) {
        await vi.advanceTimersByTimeAsync(1);
    }

    if (!state.settled) {
        throw new Error('drive: the work did not settle within 10000 fake ms');
    }

    return tracked;
}

/**
 * Installs fake timers before each test of the enclosing suite and the real ones after it.
 *
 * @sideEffect Registers `beforeEach` and `afterEach` hooks in the suite it is called in.
 */
export function installFakeClock(): void {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });
}
