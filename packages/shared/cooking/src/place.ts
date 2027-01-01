import { stepAt } from './cookingSteps.js';
import type { CookingStep } from './cookingSteps.js';

/** Where the cook is among a recipe's steps, numbered from 1 for display. */
export interface StepPlace {
    /** "Step {position} of {total}". */
    readonly position: number;
    readonly total: number;
    /** The step Back returns to, or `null` on the first step, where Back returns to the recipe. */
    readonly previous: number | null;
    /** The step Next opens, or `null` on the last step, where Next is Finish. */
    readonly next: number | null;
}

/**
 * The 1-based place of a step. The domain is 0-based; this is the one place that adds one.
 *
 * @param stepIndex - The 0-based step index.
 * @param steps - The recipe's cooking steps (`cookingStepsOf`); the count is read from them, never passed in.
 * @returns The displayed place, with the neighbours Back and Next lead to.
 * @throws {InvalidTotalStepsError} When the recipe has no steps.
 * @throws {InvalidStepIndexError} When `stepIndex` is not an index of the recipe.
 */
export function stepPlace(stepIndex: number, steps: readonly CookingStep[]): StepPlace {
    stepAt(steps, stepIndex);

    const totalSteps = steps.length;
    const position = stepIndex + 1;

    return {
        position,
        total: totalSteps,
        previous: position > 1 ? position - 1 : null,
        next: position < totalSteps ? position + 1 : null,
    };
}
