/**
 * The check a run makes right after it holds the host lock (A1-8). Room is booked only now, so a run never holds room
 * while it waits in line. HEAD and the tree are read after the booking, because both waits, for the lock and for room,
 * give them time to move. A failed git read is a refusal, never a pass.
 *
 * @pattern Specification — admission is a decision over two facts read after the lock: the tree and the room
 */
import type { RoomAnswer } from '@kitchensink/e2e-plan/hostRoom';

import type { AdmitAnswer } from './laneRun.js';

/** HEAD and the tree as git says now, or that git could not say. */
export type TreeNow =
    { readonly kind: 'ok'; readonly head: string; readonly dirty: boolean } | { readonly kind: 'error' };

/**
 * @sideEffect Calls `book` (waits for room, and may write a `loadWait` event), then `readTree` (git).
 * @param input - The head the run started with, and how to read the tree and book room.
 * @returns `go`, or a refusal that names the cause.
 */
export async function admitAfterLock(input: {
    readonly head: string;
    readTree(): Promise<TreeNow>;
    book(): Promise<RoomAnswer>;
}): Promise<AdmitAnswer> {
    const room = await input.book();
    const tree = await input.readTree();

    if (tree.kind === 'error') {
        return { kind: 'refused', cause: 'git could not be read after the lock wait' };
    }

    if (tree.head !== input.head) {
        return { kind: 'refused', cause: 'HEAD moved while the run waited' };
    }

    if (tree.dirty) {
        return { kind: 'refused', cause: 'the working tree has uncommitted changes after the wait' };
    }

    if (room.kind === 'room') {
        return { kind: 'go' };
    }

    return {
        kind: 'refused',
        cause:
            room.kind === 'unreadable'
                ? `the machine room could not be read (${room.reason})`
                : `no room for a lane after ${String(room.waitedSeconds)} s`,
    };
}
