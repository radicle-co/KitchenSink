/**
 * @module useTimerRematch — moves this recipe's timers and held Undos to where their steps now stand, once, when cooking
 * mode opens on steps that may have been edited since (R47, R56).
 *
 * @pattern Command — it sends the reducer's `rematch`, so the numbering rule keeps one writer
 */
import { matchStep, stepDigestsOf, type TimerMove } from '@kitchensink/cooking-core';
import { useEffect } from 'react';

import type { CookingRecipe } from '../cookingViewProps.js';
import { useTimerStore } from './useTimerStore.js';

/**
 * Send the moves once the session has answered.
 *
 * @param recipe - The recipe being cooked.
 * @param loading - Whether the kept session has not answered yet: until then the store may not hold the timers.
 * @sideEffect Reads the timer store and changes it once per opening. Not on every change: a tab on older steps would
 *     move a newer tab's timer back, for ever.
 */
export function useTimerRematch(recipe: Pick<CookingRecipe, 'id' | 'steps'>, loading: boolean): void {
    const store = useTimerStore();

    useEffect(() => {
        if (loading) {
            return;
        }

        const digests = stepDigestsOf(recipe.steps);
        const { timers, undo } = store.getSnapshot();
        const moves: TimerMove[] = [...timers, ...undo]
            .filter((timer) => timer.recipeId === recipe.id)
            .flatMap((timer) => {
                const at = matchStep({ index: timer.stepIndex, digest: timer.stepDigest }, digests);

                return at === undefined ? [] : [{ id: timer.id, stepIndex: at, stepDigest: digests[at] }];
            });

        if (moves.length > 0) {
            store.command({ kind: 'rematch', moves });
        }
    }, [store, recipe, loading]);
}
