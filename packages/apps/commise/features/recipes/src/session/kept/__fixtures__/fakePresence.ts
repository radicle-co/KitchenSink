import type { KeptPresence } from '../keptPort.js';

/**
 * The open tabs of one browser: every join is one more holder of the name until it leaves.
 *
 * @returns The join of a port, and the live count and every leave handle for a test to close a tab with.
 */
export function makeFakePresence() {
    const holders = new Map<string, number>();
    const leaves: (() => void)[] = [];
    const count = (name: string): number => holders.get(name) ?? 0;

    const join = (name: string): Promise<KeptPresence> => {
        const heldElsewhere = count(name) > 0;
        let held = true;

        const leave = (): void => {
            if (held) {
                held = false;
                holders.set(name, count(name) - 1);
            }
        };

        holders.set(name, count(name) + 1);
        leaves.push(leave);

        return Promise.resolve({ heldElsewhere, leave });
    };

    return { join, count, leaves };
}
