import { describe, expect, it } from 'vitest';

import { REFUSAL_NEXT } from '../readyGate.js';
import { admitAfterLock, movedDuringRun } from '../doorAdmit.js';
import type { TreeNow } from '../readyFacts.js';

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

/** The cause of a refusal; any other answer fails the test. */
const causeOf = async (answer: ReturnType<typeof admitAfterLock>): Promise<string> => {
    const got = await answer;

    if (got.kind !== 'refused') {
        throw new Error(`expected a refusal, got ${got.kind}`);
    }

    return got.cause;
};

describe('admitAfterLock (A1-8: after the lock, book room, then prove nothing moved while the run waited)', () => {
    it('says go when HEAD and the tree are as the run started and there is room', async () => {
        const run = admit({});

        await expect(run.answer).resolves.toEqual({ kind: 'go' });
        expect(run.calls).toEqual(['book', 'tree']);
    });

    it.each([
        ['headMoved', { kind: 'ok', head: 'b'.repeat(40), dirty: false }],
        ['dirtyWorkingCopy', { kind: 'ok', head: HEAD, dirty: true }],
        ['gitUnreadable', { kind: 'error', detail: 'fatal' }],
    ] as const)('names a tree refusal %s, with its next step', async (id, tree) => {
        await expect(causeOf(admit({ tree }).answer)).resolves.toContain(`(${id}). Next: ${REFUSAL_NEXT[id]}`);
    });

    it('refuses when HEAD moved while the run waited', async () => {
        const run = admit({ tree: { kind: 'ok', head: 'b'.repeat(40), dirty: false } });

        await expect(causeOf(run.answer)).resolves.toMatch(/HEAD moved/u);
        expect(run.calls).toEqual(['book', 'tree']);
    });

    it('refuses when the working tree has uncommitted changes now', async () => {
        const run = admit({ tree: { kind: 'ok', head: HEAD, dirty: true } });

        await expect(causeOf(run.answer)).resolves.toMatch(/uncommitted/u);
        expect(run.calls).toEqual(['book', 'tree']);
    });

    it('refuses when git cannot be read, never a pass', async () => {
        const run = admit({ tree: { kind: 'error', detail: 'rev-parse HEAD: fatal' } });

        await expect(causeOf(run.answer)).resolves.toMatch(/git/u);
    });

    it('refuses a HEAD that moved during the wait for room, not only during the wait for the lock', async () => {
        // mutant: the tree read before the room is booked
        let head = HEAD;
        const answer = admitAfterLock({
            head: HEAD,
            readTree: () => Promise.resolve({ kind: 'ok', head, dirty: false }),
            book: () => {
                head = 'b'.repeat(40);

                return Promise.resolve(ROOM);
            },
        });

        await expect(causeOf(answer)).resolves.toMatch(/HEAD moved/u);
    });

    it('refuses when no room came, and says how long it waited', async () => {
        const run = admit({ room: { kind: 'noRoom', waitedSeconds: 1800 } });

        await expect(causeOf(run.answer)).resolves.toMatch(/1800 s/u);
    });

    it('refuses when the machine cannot be read', async () => {
        const run = admit({ room: { kind: 'unreadable', waitedSeconds: 0, reason: 'no memory figure' } });

        await expect(causeOf(run.answer)).resolves.toMatch(/no memory figure/u);
    });
});

describe('movedDuringRun', () => {
    it.each([
        [{ kind: 'ok', head: HEAD, dirty: false }, undefined],
        [{ kind: 'ok', head: 'b'.repeat(40), dirty: false }, 'HEAD moved while the run ran'],
        [{ kind: 'ok', head: HEAD, dirty: true }, 'the working tree changed while the run ran'],
        [{ kind: 'error', detail: 'x' }, 'git could not be read after the lanes'],
    ] as const)('reads %o as %s', (tree, cause) => {
        expect(movedDuringRun(HEAD, tree)).toBe(cause);
    });
});
