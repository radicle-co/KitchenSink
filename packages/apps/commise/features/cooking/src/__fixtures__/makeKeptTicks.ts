import type { KeptSessionStore } from '@commise/features-recipes/session';
import { stepDigestsOf } from '@kitchensink/cooking-core';

import { makeKeptStore } from './makeKeptStore.js';

/**
 * A kept store whose storage already holds a session on step 1 with these lines ticked, and which has not read it yet:
 * `scope` it after the screen mounted, so the record arrives the way it does on a reload.
 *
 * @param steps - The recipe's steps.
 * @param lines - The ticked lines of step 1.
 * @returns The unscoped store.
 * @sideEffect Writes the session and its ticks to the store's storage.
 */
export async function makeKeptTicks(
    steps: Parameters<typeof stepDigestsOf>[0],
    lines: readonly number[],
): Promise<KeptSessionStore> {
    const first = makeKeptStore();
    await first.kept.scope('user_test');
    const [stepDigest] = stepDigestsOf(steps);
    await first.kept.dispatch({ type: 'startSession', recipeId: 'r1', step: { index: 0, digest: stepDigest } });

    for (const lineIndex of lines) {
        const line = { stepIndex: 0, stepDigest, lineIndex };
        await first.kept.dispatch({ type: 'tickLine', recipeId: 'r1', line, ticked: true });
    }

    return makeKeptStore(first.data).kept;
}
