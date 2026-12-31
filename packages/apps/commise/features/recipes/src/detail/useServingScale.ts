'use client';

/**
 * @module @commise/features-recipes — the serving count a cook views a recipe at, kept per recipe in the cook's kept
 * session (0003 KTD10), so cooking mode and a reload show the same count. An untouched recipe keeps nothing and shows
 * the count its author gave it.
 *
 * @pattern Adapter — the kept record's optional count, clamped to the recipe's range, for the render
 */
import { clampServings } from '@kitchensink/recipe-core/scaling';
import { useCallback } from 'react';

import { useKeptSession } from '../session/kept/KeptSessionContext.js';

/** What {@link useServingScale} returns to the detail shell. */
export interface ServingScaleBinding {
    /** The serving count to render at — the recipe's own until the cook chooses another. */
    readonly servings: number;
    /** Choose a serving count (clamped to the recipe's supported range). */
    readonly setServings: (servings: number) => void;
}

/**
 * A recipe's chosen serving count.
 *
 * @param recipeId - The recipe.
 * @param baseServings - The recipe's authored serving count: the default, and what bounds the range.
 * @returns The chosen serving count and its setter.
 * @throws {Error} Outside a `RecipeServicesTree`.
 */
export function useServingScale(recipeId: string, baseServings: number): ServingScaleBinding {
    const { kept, doc } = useKeptSession();
    const chosen = doc?.entries[recipeId]?.servings;

    return {
        // Clamped on the way out too: the recipe's own count, which bounds the range, can change under a kept one.
        servings: chosen === undefined ? baseServings : clampServings(chosen, baseServings),
        setServings: useCallback(
            (servings: number) => {
                void kept
                    .dispatch({ type: 'setServings', recipeId, servings: clampServings(servings, baseServings) })
                    // The store reports its own failures.
                    .catch(() => undefined);
            },
            [kept, recipeId, baseServings],
        ),
    };
}
