/**
 * The check a run makes right after it holds the host lock (A1-8). Room is booked only now, so a run never holds room
 * while it waits in line. HEAD and the tree are read after the booking, because both waits, for the lock and for room,
 * give them time to move. A failed git read is a refusal, never a pass.
 *
 * @pattern Specification — `treeChange` decides what a tree read after the lock or the lanes means
 */
import type { RoomAnswer } from '@kitchensink/e2e-plan/hostRoom';

import type { AdmitAnswer } from './laneRun.js';
import type { TreeNow } from './readyFacts.js';
import { REFUSAL_NEXT, type RefusalId } from './readyGate.js';

/** How the tree differs from the one the run was admitted on, or `undefined` when it does not. Pure. */
export function treeChange(head: string, tree: TreeNow): 'unreadable' | 'moved' | 'dirty' | undefined {
    if (tree.kind === 'error') {
        return 'unreadable';
    }

    if (tree.head !== head) {
        return 'moved';
    }

    return tree.dirty ? 'dirty' : undefined;
}

/** Each tree refusal after the wait, under the gate's name for the same cause. */
const AFTER_WAIT = {
    unreadable: { id: 'gitUnreadable', cause: 'git could not be read after the lock wait' },
    moved: { id: 'headMoved', cause: 'HEAD moved while the run waited' },
    dirty: { id: 'dirtyWorkingCopy', cause: 'the working tree has uncommitted changes after the wait' },
} as const satisfies Record<NonNullable<ReturnType<typeof treeChange>>, { id: RefusalId; cause: string }>;

/** Why a run that just ended did not prove `head`, or `undefined` when it did. Pure. */
export function movedDuringRun(head: string, tree: TreeNow): string | undefined {
    const change = treeChange(head, tree);

    return change === undefined
        ? undefined
        : {
              unreadable: 'git could not be read after the lanes',
              moved: 'HEAD moved while the run ran',
              dirty: 'the working tree changed while the run ran',
          }[change];
}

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

    const change = treeChange(input.head, tree);

    if (change !== undefined) {
        const { id, cause } = AFTER_WAIT[change];

        return { kind: 'refused', cause: `${cause} (${id}). Next: ${REFUSAL_NEXT[id]}` };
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
