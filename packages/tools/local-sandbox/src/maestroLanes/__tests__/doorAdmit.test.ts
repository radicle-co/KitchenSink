import { describe, expect, it } from 'vitest';

import { admitAfterLock, type TreeNow } from '../doorAdmit.js';

const HEAD = 'a'.repeat(40);
const ROOM = { kind: 'room', waitedSeconds: 0 } as const;

const admit = (over: { tree?: TreeNow; room?: Awaited<ReturnType<Parameters<typeof admitAfterLock>[0]['book']>> }) => {
    const calls: string[] = [];

    return {
        calls,
        answer: admitAfterLock({
            head: HEAD,
            readTree: () => {
                calls.push('tree');

                return Promise.resolve(over.tree ?? { kind: 'ok', head: HEAD, dirty: false });
            },
            book: () => {
                calls.push('book');

                return Promise.resolve(over.room ?? ROOM);
            },
        }),
    };
};

describe('admitAfterLock (A1-8: after a lock wait the run proves nothing moved, then books room)', () => {
    it('says go when HEAD and the tree are as the run started and there is room', async () => {
        const run = admit({});

        await expect(run.answer).resolves.toEqual({ kind: 'go' });
        expect(run.calls).toEqual(['tree', 'book']);
    });

    it('refuses when HEAD moved while the run waited, and books no room', async () => {
        const run = admit({ tree: { kind: 'ok', head: 'b'.repeat(40), dirty: false } });

        await expect(run.answer).resolves.toMatchObject({
            kind: 'refused',
            cause: expect.stringMatching(/HEAD moved/u),
        });
        expect(run.calls).toEqual(['tree']);
    });

    it('refuses when the working tree has uncommitted changes now', async () => {
        const run = admit({ tree: { kind: 'ok', head: HEAD, dirty: true } });

        await expect(run.answer).resolves.toMatchObject({
            kind: 'refused',
            cause: expect.stringMatching(/uncommitted/u),
        });
        expect(run.calls).toEqual(['tree']);
    });

    it('refuses when git cannot be read, never a pass', async () => {
        const run = admit({ tree: { kind: 'error' } });

        await expect(run.answer).resolves.toMatchObject({ kind: 'refused', cause: expect.stringMatching(/git/u) });
    });

    it('refuses when no room came, and says how long it waited', async () => {
        const run = admit({ room: { kind: 'noRoom', waitedSeconds: 1800 } });

        await expect(run.answer).resolves.toMatchObject({ kind: 'refused', cause: expect.stringMatching(/1800 s/u) });
    });

    it('refuses when the machine cannot be read', async () => {
        const run = admit({ room: { kind: 'unreadable', waitedSeconds: 0, reason: 'no memory figure' } });

        await expect(run.answer).resolves.toMatchObject({
            kind: 'refused',
            cause: expect.stringMatching(/no memory figure/u),
        });
    });
});
