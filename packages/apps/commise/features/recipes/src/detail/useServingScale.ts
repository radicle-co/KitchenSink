'use client';

/**
 * @module @commise/features-recipes — the serving count a cook views a recipe at, kept per recipe in the cook's kept
 * session (0003 KTD10), so cooking mode and a reload show the same count. An untouched recipe keeps nothing and shows
 * the count its author gave it.
 *
 * @pattern Adapter — the kept record's optional count, clamped to the recipe's range, for the render
 */
import { clampServings } from '@kitchensink/recipe-core/scaling';
import { useCallback, useState } from 'react';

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
    // The store answers after its write, so the count just asked for is shown until then: a second press counts from
    // it. Each press is its own object, so an earlier answer cannot clear a later one.
    const [asked, setAsked] = useState<{ readonly recipeId: string; readonly servings: number }>();
    // Clamped on the way out too: the recipe's own count, which bounds the range, can change under a kept one.
    const settled = chosen === undefined ? baseServings : clampServings(chosen, baseServings);

    return {
        servings: asked?.recipeId === recipeId ? asked.servings : settled,
        setServings: useCallback(
            (servings: number) => {
                const mine = { recipeId, servings: clampServings(servings, baseServings) };
                setAsked(mine);
                void kept
                    .dispatch({ type: 'setServings', ...mine })
                    // The store reports its own failures.
                    .catch(() => undefined)
                    .finally(() => {
                        setAsked((current) => (current === mine ? undefined : current));
                    });
            },
            [kept, recipeId, baseServings],
        ),
    };
}
