import { createKeptSessionStore, type KeptSessionPort, type KeptSessionStore } from '@commise/features-recipes/session';

/**
 * The real kept store over an in-memory port, for a test that mounts a cooking screen, hook or the timer provider.
 *
 * @param data - The storage to start from; pass an earlier store's map to stand in for a reload.
 * @param faults - `locks: false` stands in for a browser without Web Locks, `writes: false` for a full storage, `gate` for a
 * storage that answers late: each write waits for it.
 * @returns The store and the map its port writes to.
 */
export function makeKeptStore(
    data = new Map<string, string>(),
    {
        locks = true,
        writes = true,
        gate,
    }: { readonly locks?: boolean; readonly writes?: boolean; readonly gate?: () => Promise<void> } = {},
): {
    readonly kept: KeptSessionStore;
    readonly data: Map<string, string>;
} {
    const port: KeptSessionPort = {
        joinPresence: () => Promise.resolve({ heldElsewhere: false, leave: () => undefined }),
        read: (key) => Promise.resolve(data.get(key) ?? null),
        write: async (key, value) => {
            await gate?.();

            if (!writes) {
                return { ok: false, error: new Error('full') };
            }

            data.set(key, value);

            return { ok: true };
        },
        remove: (key) => {
            data.delete(key);

            return Promise.resolve();
        },
        keys: (prefix) => Promise.resolve([...data.keys()].filter((k) => k.startsWith(prefix))),
    };
    // One section at a time, in arrival order, as both apps' runners give.
    let turn: Promise<unknown> = Promise.resolve();
    const kept = createKeptSessionStore({
        port,
        exclusiveOf: () =>
            locks
                ? (_name, work) => {
                      const run = turn.then(work);
                      turn = run.catch(() => undefined);

                      return run;
                  }
                : undefined,
        now: () => new Date(Date.now()).toISOString(),
        report: () => undefined,
        warn: () => undefined,
    });

    return { kept, data };
}
