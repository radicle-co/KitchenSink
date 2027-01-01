/**
 * The web's place among the open tabs (KTD9): a shared Web Lock that every tab of the cook holds, asked about before
 * it is taken. jsdom has no Web Locks, so a stand-in grants and lists shared locks as a browser does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { webKeptPort } from '@/components/recipes/keptSessionStore';

function stubLocks() {
    const held: { name: string; mode: string }[] = [];

    vi.stubGlobal('navigator', {
        locks: {
            query: () => Promise.resolve({ held: [...held] }),
            request: async (name: string, options: { mode: string }, callback: () => Promise<void>) => {
                const lock = { name, mode: options.mode };

                await Promise.resolve();
                held.push(lock);
                await callback();
                held.splice(held.indexOf(lock), 1);
            },
        },
    });

    return held;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('webKeptPort.joinPresence', () => {
    it('tells a first tab it is alone and a second that it is not, with a shared lock held for each', async () => {
        const held = stubLocks();

        const first = await webKeptPort.joinPresence('cook.v2.alive.A');
        const second = await webKeptPort.joinPresence('cook.v2.alive.A');

        expect([first.heldElsewhere, second.heldElsewhere]).toEqual([false, true]);
        expect(held).toEqual([
            { name: 'cook.v2.alive.A', mode: 'shared' },
            { name: 'cook.v2.alive.A', mode: 'shared' },
        ]);
    });

    it("does not count another cook's tab, and leaving releases the lock", async () => {
        const held = stubLocks();
        const other = await webKeptPort.joinPresence('cook.v2.alive.B');

        const mine = await webKeptPort.joinPresence('cook.v2.alive.A');
        other.leave();
        mine.leave();
        await vi.waitFor(() => {
            expect(held).toEqual([]);
        });

        expect(mine.heldElsewhere).toBe(false);
    });
});
