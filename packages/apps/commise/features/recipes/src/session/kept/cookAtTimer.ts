/**
 * @module cookAtTimer — brings the kept record to a timer's step, so cooking mode opens there (plan 0004-r2 D4). It
 * silences only the timer it is given: another one that rings has not been heard.
 *
 * @pattern Command over the kept store — one way back to a timer, for each caller that has one
 */
import type { KeptSessionStore, KeptSnapshot } from './keptSessionStore.js';

/**
 * @param kept - The device's kept session store.
 * @returns The first snapshot that is not `loading`.
 * @sideEffect Subscribes until then.
 */
export function settledKeptSnapshot(kept: KeptSessionStore): Promise<Exclude<KeptSnapshot, { status: 'loading' }>> {
    return new Promise((resolve) => {
        const look = (): void => {
            const snapshot = kept.getSnapshot();

            if (snapshot.status !== 'loading') {
                stop();
                resolve(snapshot);
            }
        };

        // The store only adds the listener here, so `look` first runs after `stop` is set.
        const stop = kept.subscribe(look);
        look();
    });
}

/**
 * @param kept - The device's kept session store.
 * @param timerId - The timer the cook asked for.
 * @returns The recipe to open, or `undefined` when signed out or the record holds no such timer.
 * @sideEffect Prunes the record, may silence the timer, and moves the recipe's session to its step.
 */
export async function cookAtTimer(kept: KeptSessionStore, timerId: string): Promise<string | undefined> {
    if ((await settledKeptSnapshot(kept)).status !== 'ready') {
        return undefined;
    }

    await kept.dispatch({ type: 'prune' });

    const snapshot = kept.getSnapshot();
    const timer = snapshot.status === 'ready' ? snapshot.doc.timers.find((each) => each.id === timerId) : undefined;

    if (timer === undefined) {
        return undefined;
    }

    const { recipeId, run, state } = timer;

    if (state === 'ringing') {
        const command = { kind: 'silence', id: timerId, run, nowMs: Date.now() } as const;

        await kept.dispatch({ type: 'timer', command, undo: [] });
    }

    const step = { index: timer.stepIndex, digest: timer.stepDigest };

    await kept.dispatch({ type: 'startSession', recipeId, step });
    await kept.dispatch({ type: 'setStep', recipeId, step });

    return recipeId;
}
